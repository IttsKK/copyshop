/**
 * Shrinking a picture with a pattern a pixel or two across (dither, palette
 * blends, pixel art) for the zoomed-out view: each pixel of the result is a
 * tent-weighted average of the picture under it, one result pixel wide on
 * each side. The canvas's own high-quality step (and halving before it)
 * reads a 1-pixel pattern unevenly at most sizes, and showed it as a
 * checker grid whose size changed with the shrink: a border, making the
 * print bigger, changed it (Dec 8).
 */

interface Taps {
  /** First input index of each output index's taps, and how many. */
  start: Int32Array
  count: Int32Array
  weight: Float32Array
  /** Where each output index's weights begin in `weight`. */
  at: Int32Array
}

/** For each of `m` outputs over `n` inputs: the inputs a tent of `radius` input pixels round its centre covers, weighted. */
export function tentTaps(n: number, m: number): Taps {
  const k = n / m
  const radius = Math.max(1, k)
  const start = new Int32Array(m)
  const count = new Int32Array(m)
  const at = new Int32Array(m)
  const weights: number[] = []
  for (let o = 0; o < m; o++) {
    const c = (o + 0.5) * k - 0.5
    const lo = Math.max(0, Math.ceil(c - radius))
    const hi = Math.min(n - 1, Math.floor(c + radius))
    let sum = 0
    const w: number[] = []
    for (let i = lo; i <= hi; i++) {
      const v = Math.max(0, 1 - Math.abs(i - c) / radius)
      w.push(v)
      sum += v
    }
    start[o] = lo
    count[o] = w.length
    at[o] = weights.length
    for (const v of w) weights.push(sum > 0 ? v / sum : 1 / w.length)
  }
  return { start, count, at, weight: Float32Array.from(weights) }
}

/** RGBA pixels `w0`×`h0` shrunk to `w`×`h` with the tent filter (separable: across, then down). */
export function tentShrink(src: Uint8ClampedArray, w0: number, h0: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const tx = tentTaps(w0, w)
  const ty = tentTaps(h0, h)
  const mid = new Float32Array(w * h0 * 4)
  for (let y = 0; y < h0; y++) {
    const row = y * w0
    for (let o = 0; o < w; o++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      const s = tx.start[o]
      const at = tx.at[o]
      for (let t = 0; t < tx.count[o]; t++) {
        const q = (row + s + t) * 4
        const v = tx.weight[at + t]
        r += src[q] * v
        g += src[q + 1] * v
        b += src[q + 2] * v
        a += src[q + 3] * v
      }
      const m = (y * w + o) * 4
      mid[m] = r
      mid[m + 1] = g
      mid[m + 2] = b
      mid[m + 3] = a
    }
  }
  const out = new Uint8ClampedArray(w * h * 4)
  for (let o = 0; o < h; o++) {
    const s = ty.start[o]
    const at = ty.at[o]
    const n = ty.count[o]
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let t = 0; t < n; t++) {
        const m = ((s + t) * w + x) * 4
        const v = ty.weight[at + t]
        r += mid[m] * v
        g += mid[m + 1] * v
        b += mid[m + 2] * v
        a += mid[m + 3] * v
      }
      const q = (o * w + x) * 4
      out[q] = r
      out[q + 1] = g
      out[q + 2] = b
      out[q + 3] = a
    }
  }
  return out
}
