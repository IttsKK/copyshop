/// <reference lib="webworker" />
import { tentShrink } from './tentShrink'

/** Shrinks a rendered view off the page's thread (shrinkView.ts): about 0.1 s for a 5 MP print. */
self.onmessage = (e: MessageEvent<{ id: number; bitmap: ImageBitmap; width: number; height: number }>) => {
  const { id, bitmap, width, height } = e.data
  try {
    const c = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = c.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const src = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    const px = tentShrink(src, bitmap.width, bitmap.height, width, height)
    bitmap.close()
    const out = new OffscreenCanvas(width, height)
    out.getContext('2d')!.putImageData(new ImageData(px, width, height), 0, 0)
    const result = out.transferToImageBitmap()
    ;(self as unknown as Worker).postMessage({ id, bitmap: result }, [result])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) })
  }
}
