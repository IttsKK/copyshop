/**
 * The look's and the streaks' programs, built once in a worker of their own
 * so the browser keeps them for next time (shaderWarmupWorker).
 *
 * The renders are drawn in a worker (renderWorker) whose builds go on in the
 * background, never waited for, and Chrome keeps none of those: on Windows,
 * where Direct3D's compiler takes the look 10-50 s and the streak programs a
 * minute or more between them, each launch built them all again. Built in a
 * worker that waits for each, they are kept, and the render worker's same
 * programs then come back from them at once (the shader bench: 107 s every
 * launch; 69 s once in a waiting worker, then 0.9 s in all).
 *
 * Waiting for a build holds the GPU's own process until it is done, and
 * everything else drawn with the GPU waits behind it, the window included: on
 * a slow Windows computer the first launch after an update froze for up to
 * 94 s at a time (Sentry, Dec 7), the window held while each program built.
 * So they are built one at a time, each only while the person is away from
 * the app (nothing pressed, moved or typed for a while, or the window hidden).
 * Once kept, each takes a moment.
 *
 * Started once the look has drawn (renderClient), on Windows only, once per
 * run of the app.
 */
let started = false

/** How long nothing has to happen before the next program is built. */
const IDLE_MS = 8000

export function warmShaderCache(): void {
  if (started || typeof Worker === 'undefined') return
  started = true
  let lastInput = performance.now()
  const touched = () => (lastInput = performance.now())
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) addEventListener(type, touched, { capture: true, passive: true })
  const away = () => document.visibilityState === 'hidden' || performance.now() - lastInput >= IDLE_MS
  let worker: Worker | null = null
  const finish = () => {
    worker?.terminate()
    worker = null
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) removeEventListener(type, touched, { capture: true })
  }
  const next = () => {
    if (!away()) return void setTimeout(next, 2000)
    if (!worker) {
      worker = new Worker(new URL('./shaderWarmupWorker.ts', import.meta.url), { type: 'module' })
      // Each answer: built (more to come) or all done (or failed: nothing kept this time).
      worker.onmessage = (e: MessageEvent<{ done: boolean }>) => (e.data.done ? finish() : void setTimeout(next, 500))
      worker.onerror = finish
    }
    worker.postMessage('next')
  }
  setTimeout(next, IDLE_MS)
}
