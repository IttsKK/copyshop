/**
 * The zoomed-out view of a look with pixel-sized patterns, shrunk from its
 * full-size render with a tent filter in a worker (tentShrink.ts). The
 * bitmap given is handed over to the worker: don't use it after.
 */

let worker: Worker | null = null
let broken = false
let next = 1
const waiting = new Map<number, { resolve: (b: ImageBitmap) => void; reject: (e: Error) => void }>()

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./shrinkWorker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<{ id: number; bitmap?: ImageBitmap; error?: string }>) => {
    const job = waiting.get(e.data.id)
    if (!job) return
    waiting.delete(e.data.id)
    if (e.data.bitmap) job.resolve(e.data.bitmap)
    else job.reject(new Error(e.data.error ?? 'could not shrink the view'))
  }
  w.onerror = () => {
    broken = true
    for (const job of waiting.values()) job.reject(new Error('the shrinking worker stopped'))
    waiting.clear()
    worker = null
  }
  worker = w
  return w
}

/** `bitmap` shrunk to `width`×`height`; null where workers can't do it here (the caller shrinks it itself). */
export function shrinkView(bitmap: ImageBitmap, width: number, height: number): Promise<ImageBitmap> | null {
  if (broken || typeof OffscreenCanvas === 'undefined') return null
  const id = next++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    ensureWorker().postMessage({ id, bitmap, width, height }, [bitmap])
  })
}
