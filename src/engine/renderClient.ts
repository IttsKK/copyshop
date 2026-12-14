import { GrainEngine, setEngineReporter, setEngineTiming, setBuildGate } from './GrainEngine'
import { track } from '../platform/usage'
import { surfaceImageFor } from '../sources/surfaceTextures'
import { collageImageNow } from '../storage/collageImages'
import type { RenderRequest, TextureSource } from './types'
import type { FromWorker, ToWorker } from './renderWorker'
import { reportIssue } from '../platform/telemetry'
import { warmShaderCache } from './shaderWarmup'

/**
 * Renders for the preview, in a worker (renderWorker.ts) so the page's main
 * thread never waits on one: sliders, handles and scrolling keep moving
 * while the GPU works, and each picture is drawn when it arrives.
 *
 * Requests go in lanes (the view, the loupe, the backdrop...). In each lane
 * only the newest waiting request is kept: while one renders, the next edit
 * replaces whatever was queued behind it, so a fast drag never builds up a
 * backlog — a replaced request resolves to null. Engines are named apart
 * from lanes: the view and the loupe share the main engine and its caches.
 *
 * Where a worker cannot render (no OffscreenCanvas WebGL2), the same calls
 * run here on the main thread, as before.
 */

export interface Rendered {
  bitmap: ImageBitmap
  /**
   * Its streaks left out, their programs still building: anything kept (an
   * export, a thumbnail) is drawn again once they're built (graphicsState).
   */
  streaksLeftOut?: boolean
  /** How long the render itself took, to the GPU's finish (not the wait for its turn). */
  ms: number
  /**
   * A stand-in while the look's shader builds: the photo as it is, on its
   * paper (GrainEngine.provisional). Not to be kept as the render: the
   * 'grain:graphics-ready' event says when to ask again.
   */
  provisional?: boolean
}

interface Job {
  engine: string
  req: RenderRequest
  provisional?: boolean
  resolve: (r: Rendered | null) => void
  reject: (err: Error) => void
}

interface Lane {
  busy: boolean
  queued: Job | null
}

/**
 * Whether the GPU is still building the shaders, for a note on the preview.
 * look: the first one (nothing can be drawn yet); streaks: the one with
 * streaks (the photo is drawn without them meanwhile), or 'failed' when this
 * GPU could not build it. On Windows these builds take from seconds to
 * minutes (see GrainEngine.background).
 */
export interface GraphicsState {
  look: 'ready' | 'preparing'
  streaks: 'ready' | 'preparing' | 'failed'
}
let graphics: GraphicsState = { look: 'ready', streaks: 'ready' }
const graphicsListeners = new Set<() => void>()
const setGraphics = (next: Partial<GraphicsState>) => {
  if (Object.entries(next).every(([k, v]) => graphics[k as keyof GraphicsState] === v)) return
  graphics = { ...graphics, ...next }
  graphicsListeners.forEach((l) => l())
}
export const graphicsState = {
  get: (): GraphicsState => graphics,
  subscribe(l: () => void): () => void {
    graphicsListeners.add(l)
    return () => graphicsListeners.delete(l)
  },
}

const isClosedBitmap = (s: TextureSource): boolean => typeof ImageBitmap !== 'undefined' && s instanceof ImageBitmap && s.width === 0 && s.height === 0

/**
 * The whole photo open in the editor, by its seed: what every worker finds
 * collage pieces on, whatever size of it a render draws (a thumbnail's, a
 * draft's). Each worker had found them on the picture it was sent, a small
 * one for the edit's thumbnail and the filmstrip, where railings and cables
 * blur away and a piece spread through them: gaps filled while editing were
 * empty again once the photo opened afresh (Dec 13).
 */
const collageSources = new Map<number, { bitmap: ImageBitmap; size: { width: number; height: number } }>()
export function setCollageSource(seed: number, bitmap: ImageBitmap, size: { width: number; height: number }): void {
  collageSources.delete(seed)
  collageSources.set(seed, { bitmap, size })
  // The photo open now and the one before: a closed one is passed over below.
  while (collageSources.size > 2) collageSources.delete(collageSources.keys().next().value!)
}

const canClone = (s: TextureSource): boolean =>
  (typeof ImageBitmap !== 'undefined' && s instanceof ImageBitmap) || (typeof ImageData !== 'undefined' && s instanceof ImageData)

// The page's own engines (exports, and renders where the worker can't).
setEngineReporter((level, message, extra) => reportIssue(`${message} (on the page)`, level, extra, ['engine', message]))
/** How long the look's shader took to build and on which GPU, from every engine: Windows' first-open wait, measured on real machines. */
const countTiming = (what: string, gpu: string, ms: number) => track('perf', what, gpu.slice(0, 60), Math.round(ms))
setEngineTiming(countTiming)

class RenderClient {
  private worker: Worker | null = null
  private failedWorker = false
  private local = new Map<string, GrainEngine>()
  private lanes = new Map<string, Lane>()
  private n = 0
  private waiting = new Map<number, { resolve: (r: Rendered | null) => void; reject: (err: Error) => void; started: number; engine: string; streaks: boolean; again: () => void }>()
  /** Engines whose last render left streaks out while their shader builds. */
  private streaksWaiting = new Set<string>()
  /** Engines that drew a stand-in (Rendered.provisional): asked until their look's shader is built. */
  private lookWaiting = new Set<string>()
  private readyTimer: ReturnType<typeof setTimeout> | null = null
  private ids = new WeakMap<object, number>()
  private nextId = 1
  /** Sources being copied for the worker (a canvas becomes an ImageBitmap first). */
  private sending = new WeakMap<object, Promise<number>>()
  private collageSent = new WeakSet<object>()
  private released = typeof FinalizationRegistry !== 'undefined'
    ? new FinalizationRegistry<number>((id) => this.post({ type: 'drop', id }))
    : null

  /** Whether renders go to the worker (it has started and not been given up on). */
  hasWorker(): boolean {
    return !!this.worker
  }

  private ensureWorker(): Worker | null {
    if (this.worker || this.failedWorker) return this.worker
    try {
      if (typeof OffscreenCanvas === 'undefined' || !('transferToImageBitmap' in OffscreenCanvas.prototype)) throw new Error('no OffscreenCanvas')
      this.worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' })
      const born = performance.now()
      let heard = 0
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
        heard++
        this.receive(e.data)
      }
      this.worker.onerror = (e) => {
        // Handled here: not passed on to the page as an error no one caught.
        e.preventDefault()
        // Without a message (a plain Event, not an ErrorEvent): the worker's script did not load or run, or the
        // browser ended it. What it had done says which (Dec 1: "at undefined:undefined", nothing else).
        const said = typeof e.message === 'string' && e.message !== ''
        reportIssue(
          said ? 'Render worker crashed; rendering on the page from now on' : 'Render worker stopped without an error; rendering on the page from now on',
          'error',
          { ...(said ? { error: e.message, at: `${e.filename ?? ''}:${e.lineno}:${e.colno}` } : { event: e.type }), messagesHeard: heard, secondsRunning: Math.round((performance.now() - born) / 100) / 10, waiting: this.waiting.size },
          ['render-worker', said ? 'crashed' : 'stopped'],
        )
        this.abandonWorker()
      }
      this.worker.onmessageerror = () => {
        reportIssue('Render worker sent a message that could not be read', 'error', undefined, ['render-worker', 'messageerror'])
        this.abandonWorker()
      }
    } catch {
      this.failedWorker = true
      this.worker = null
    }
    return this.worker
  }

  /** The worker failed to start or crashed: every waiting render and every later one runs here. */
  private abandonWorker(): void {
    this.worker?.terminate()
    this.worker = null
    this.failedWorker = true
    for (const w of this.waiting.values()) w.reject(new Error('The render worker stopped.'))
    this.waiting.clear()
  }

  private post(m: ToWorker, transfer: Transferable[] = []): void {
    this.worker?.postMessage(m, transfer)
  }

  private receive(m: FromWorker): void {
    if (m.type === 'notice') {
      reportIssue(m.message, m.level, m.extra, ['render-worker', m.message])
      return
    }
    if (m.type === 'timing') {
      countTiming(m.what, m.gpu, m.ms)
      return
    }
    // A render this slow is what a slow open or a stuck slider is made of.
    if (m.type === 'done' && m.ms > 4000) reportIssue('Slow render', m.ms > 15_000 ? 'error' : m.ms > 8000 ? 'warning' : 'info', { seconds: Math.round(m.ms / 100) / 10 }, ['slow-render'])
    if (m.type === 'failed') reportIssue(`Render failed: ${m.error}`, 'error', undefined, ['render-failed', m.error.replace(/\d+/g, '#').slice(0, 100)])
    if (m.type === 'ready') {
      const lookWas = this.lookWaiting.size
      const streaksWas = this.streaksWaiting.size
      if (m.look) this.lookWaiting.delete(m.engine)
      if (m.streaks) this.streaksWaiting.delete(m.engine)
      let again = false
      if (lookWas && !this.lookWaiting.size) {
        setGraphics({ look: 'ready' })
        again = true
      }
      if (streaksWas && !this.streaksWaiting.size) {
        setGraphics({ streaks: 'ready' })
        again = true
      }
      if (this.lookWaiting.size || this.streaksWaiting.size) this.askReady()
      // The stand-ins, and the pictures drawn without streaks, are drawn again.
      if (again) window.dispatchEvent(new Event('grain:graphics-ready'))
      return
    }
    const w = this.waiting.get(m.n)
    if (!w) return
    if (m.type === 'pending') {
      // Nothing drawn yet: the same render again shortly, the caller still waiting.
      setGraphics({ look: 'preparing' })
      setTimeout(w.again, 250)
      return
    }
    this.waiting.delete(m.n)
    if (m.type === 'done' && m.provisional) {
      // The photo as a stand-in: the look's shader is still building.
      setGraphics({ look: 'preparing' })
      this.lookWaiting.add(w.engine)
      this.askReady()
      w.resolve({ bitmap: m.bitmap, ms: m.ms, provisional: true })
      return
    }
    if (m.type === 'done') {
      setGraphics({ look: 'ready' })
      // The look has drawn: its programs and the streaks' are built again in
      // a worker of their own (shaderWarmup), so Windows keeps them for next launch.
      if (/Windows/.test(navigator.userAgent)) warmShaderCache()
      if (m.streaksFailed) setGraphics({ streaks: 'failed' })
      // Only a render with streaks says they're built: one without (the phone's recipe tiles) said so too,
      // and what was waiting for them was kept without (COPYSHOP-9C).
      else if (!m.streaksLeftOut && w.streaks) {
        const was = this.streaksWaiting.delete(w.engine)
        if (!this.streaksWaiting.size) {
          setGraphics({ streaks: 'ready' })
          // Another render on this engine drew them first (the phone's recipe tiles, say), before the
          // ready check: what was drawn without them is drawn again, or it stayed without (COPYSHOP-9A).
          if (was) window.dispatchEvent(new Event('grain:graphics-ready'))
        }
      } else if (m.streaksLeftOut) {
        setGraphics({ streaks: 'preparing' })
        this.streaksWaiting.add(w.engine)
        this.askReady()
      }
      w.resolve({ bitmap: m.bitmap, ms: m.ms, streaksLeftOut: m.streaksLeftOut })
    } else w.reject(new Error(m.error))
  }

  /** Asks, in a moment, whether the waiting engines' streak shaders are built. */
  private askReady(): void {
    if (this.readyTimer) return
    this.readyTimer = setTimeout(() => {
      this.readyTimer = null
      for (const engine of new Set([...this.streaksWaiting, ...this.lookWaiting])) this.post({ type: 'ready', engine })
    }, 1000)
  }

  /** The worker's id for a texture source, sending it the first time. */
  private textureId(source: TextureSource): Promise<number> {
    const known = this.ids.get(source)
    if (known) return Promise.resolve(known)
    let sending = this.sending.get(source)
    if (!sending) {
      sending = (async () => {
        const id = this.nextId++
        // A closed ImageBitmap (0 × 0) can't be sent: posting it threw
        // "An ImageBitmap is detached" (Chromebook, Nov 25). Said plainly,
        // for whoever let it go to be found.
        if (isClosedBitmap(source)) throw new Error('A picture to draw from was let go before it was sent (closed ImageBitmap).')
        // An ImageBitmap or ImageData is copied as it is; a canvas or an
        // image becomes an ImageBitmap of its pixels, unconverted.
        const copy = canClone(source)
          ? source
          : await createImageBitmap(source as ImageBitmapSource, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
        this.post({ type: 'texture', id, source: copy })
        this.ids.set(source, id)
        this.released?.register(source, id, source)
        return id
      })()
      this.sending.set(source, sending)
      // A send that failed is tried again next time, not failed forever.
      sending.catch(() => this.sending.delete(source))
    }
    return sending
  }

  /** The collage's photo and images, which the worker cannot load itself. */
  private async sendCollage(req: RenderRequest, base: number): Promise<void> {
    const collage = req.params.effects.collage
    if (!collage?.enabled || !collage.pieces.length || req.imageSeed === undefined) return
    // Every time: the worker keeps a few photos' analyses and may have let
    // this one go; for one it has, it costs nothing. The whole photo where the
    // editor has it (setCollageSource), not this render's own size of it.
    let texture = base
    let size = req.baseSize
    const whole = collageSources.get(req.imageSeed)
    if (whole && !isClosedBitmap(whole.bitmap) && whole.bitmap !== req.base) {
      try {
        texture = await this.textureId(whole.bitmap)
        size = whole.size
      } catch {
        texture = base
        size = req.baseSize
      }
    }
    this.post({ type: 'collagePhoto', seed: req.imageSeed, texture, size })
    for (const piece of collage.pieces) {
      const img = collageImageNow(piece.image)
      if (img && !this.collageSent.has(img)) {
        this.collageSent.add(img)
        this.post({ type: 'collageImage', image: img })
      }
    }
  }

  private async run(job: Job): Promise<Rendered | null> {
    // A source already let go (closed) belongs to a render that's been replaced.
    if (isClosedBitmap(job.req.base) || isClosedBitmap(job.req.grain)) return null
    const worker = this.ensureWorker()
    if (!worker) {
      let engine = this.local.get(job.engine)
      if (!engine) {
        engine = new GrainEngine()
        this.local.set(job.engine, engine)
      }
      // Its shaders built without holding the page (render waits for them).
      await engine.whenBuilt(job.req.params)
      const started = performance.now()
      const out = engine.render(job.req)
      return { bitmap: await createImageBitmap(out as ImageBitmapSource), ms: performance.now() - started, streaksLeftOut: engine.streaksLeftOut }
    }
    const started = performance.now()
    // Surface's own image, read from storage here and sent as the photo and grain are.
    const surfaceImage = job.req.surfaceImage ?? (await surfaceImageFor(job.req.params))
    const [base, grain, surface] = await Promise.all([this.textureId(job.req.base), this.textureId(job.req.grain), surfaceImage ? this.textureId(surfaceImage) : undefined])
    await this.sendCollage(job.req, base)
    if (!this.worker) return this.run(job)
    // Let go (release) while it was being sent, the cache that held it cleared:
    // a picture no one is waiting for. Asked for anyway, the worker had
    // already dropped it ("The render lost its photo or grain").
    if (this.ids.get(job.req.base) !== base || this.ids.get(job.req.grain) !== grain) return null
    const n = ++this.n
    const { base: _b, grain: _g, surfaceImage: _s, ...rest } = job.req
    try {
      return await new Promise<Rendered | null>((resolve, reject) => {
        const message: ToWorker = { type: 'render', n, engine: job.engine, req: { ...rest, base, grain, ...(surface !== undefined ? { surfaceImage: surface } : {}) }, ...(job.provisional ? { provisional: true } : {}) }
        this.waiting.set(n, { resolve, reject, started, engine: job.engine, streaks: wantsStreaks(job.req.params), again: () => this.post(message) })
        this.post(message)
      })
    } catch (err) {
      // No WebGL2 in workers here, or the worker stopped: render on this thread.
      if (this.worker && !/WebGL2 is not available/.test((err as Error).message)) throw err
      if (this.worker) this.abandonWorker()
      return this.run(job)
    }
  }

  private pump(name: string, lane: Lane): void {
    const job = lane.queued
    if (lane.busy || !job) return
    lane.queued = null
    lane.busy = true
    this.run(job)
      .then(job.resolve, job.reject)
      .finally(() => {
        lane.busy = false
        this.pump(name, lane)
      })
  }

  /**
   * Render req on the named engine, in a lane: resolves to the picture, or to
   * null if a newer request in the same lane replaced it before it started.
   */
  render(lane: string, engine: string, req: RenderRequest, opts: { provisional?: boolean } = {}): Promise<Rendered | null> {
    let l = this.lanes.get(lane)
    if (!l) {
      l = { busy: false, queued: null }
      this.lanes.set(lane, l)
    }
    l.queued?.resolve(null)
    const queued: Job = { engine, req, provisional: opts.provisional, resolve: () => undefined, reject: () => undefined }
    const done = new Promise<Rendered | null>((resolve, reject) => {
      queued.resolve = resolve
      queued.reject = reject
    })
    l.queued = queued
    this.pump(lane, l)
    return done
  }

  /** Done with a source sent to the worker: its copy there goes too. */
  release(source: TextureSource): void {
    const id = this.ids.get(source)
    if (!id) return
    this.ids.delete(source)
    this.sending.delete(source)
    this.released?.unregister(source)
    this.post({ type: 'drop', id })
  }

  /** Whether a lane has a render running or waiting. */
  busy(lane: string): boolean {
    const l = this.lanes.get(lane)
    return !!l && (l.busy || !!l.queued)
  }
}

/** The one client: one worker, its engines and the textures sent to it. */
export const renderClient = new RenderClient()

/** Till the streaks' programs are built (graphicsState), or half a second where nothing says, at most `ms`. */
export function streaksSettled(ms: number): Promise<void> {
  if (graphicsState.get().streaks !== 'preparing') return new Promise((resolve) => setTimeout(resolve, Math.min(500, Math.max(0, ms))))
  return new Promise((resolve) => {
    const done = () => {
      off()
      clearTimeout(t)
      resolve()
    }
    const off = graphicsState.subscribe(() => graphicsState.get().streaks !== 'preparing' && done())
    const t = setTimeout(done, Math.max(0, ms))
  })
}

/**
 * A render that is kept (a thumbnail, an export): drawn again till it has
 * its streaks, their programs built, for at most `ms`. The preview draws at
 * once instead, and again on 'grain:graphics-ready'.
 */
export async function renderKept(lane: string, engine: string, req: RenderRequest, ms = 90_000): Promise<Rendered | null> {
  let got = await renderClient.render(lane, engine, req)
  const until = performance.now() + ms
  while (got?.streaksLeftOut && performance.now() < until) {
    await streaksSettled(until - performance.now())
    const again = await renderClient.render(lane, engine, req)
    if (!again) break
    got.bitmap.close()
    got = again
  }
  return got
}
// The page's engines start their builds once the worker has built the look (or the worker is gone).
setBuildGate(() => !(renderClient.hasWorker() && graphics.look === 'preparing'))

// Windows: the look's and the streaks' programs built for keeping (shaderWarmup) from when the app opens, not
// only after the first photo is drawn, whenever the person is away from it (each build holds the window).
// Kept from before, each takes a moment.
if (typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent)) warmShaderCache()

/** Whether a render with these settings draws streaks (as GrainEngine.render decides). */
function wantsStreaks(params: RenderRequest['params']): boolean {
  const s = params.effects.streaks
  return s.amount > 0 && s.shapes.some((sh) => sh.enabled !== false)
}
