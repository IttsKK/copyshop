/**
 * Filling a hole in a picture from the colours round it (push-pull): the
 * picture is halved again and again, each level averaging only the pixels
 * that are known, until the hole is gone; then, level by level back up, a
 * pixel in the hole takes the smoothed colour from the level above. A sky or
 * a plain wall comes out as it would have been; detail is not invented.
 *
 * `rgba` is the picture (its alpha ignored), `hole` how much of each pixel is
 * to be filled, 0..1. Returns the filled picture's colours, RGB, 0..255.
 */
export function pushPullFill(rgba: Uint8ClampedArray, hole: Float32Array, w: number, h: number): Float32Array {
  // Level 0: each pixel's colour times how sure it is (1 outside the hole).
  type Level = { w: number; h: number; c: Float32Array; k: Float32Array }
  const first: Level = { w, h, c: new Float32Array(w * h * 3), k: new Float32Array(w * h) }
  for (let i = 0; i < w * h; i++) {
    const known = 1 - Math.min(1, Math.max(0, hole[i]))
    first.k[i] = known
    first.c[i * 3] = rgba[i * 4] * known
    first.c[i * 3 + 1] = rgba[i * 4 + 1] * known
    first.c[i * 3 + 2] = rgba[i * 4 + 2] * known
  }
  const levels: Level[] = [first]
  // Down: sums of four, then sureness kept at most 1 (colour scaled with it).
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const f = levels[levels.length - 1]
    const lw = Math.max(1, Math.ceil(f.w / 2))
    const lh = Math.max(1, Math.ceil(f.h / 2))
    const c = new Float32Array(lw * lh * 3)
    const k = new Float32Array(lw * lh)
    for (let y = 0; y < lh; y++)
      for (let x = 0; x < lw; x++) {
        let r = 0
        let g = 0
        let b = 0
        let s = 0
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const fx = Math.min(f.w - 1, x * 2 + dx)
            const fy = Math.min(f.h - 1, y * 2 + dy)
            const j = fy * f.w + fx
            r += f.c[j * 3]
            g += f.c[j * 3 + 1]
            b += f.c[j * 3 + 2]
            s += f.k[j]
          }
        const i = y * lw + x
        const keep = s > 1 ? 1 / s : 1
        c[i * 3] = r * keep
        c[i * 3 + 1] = g * keep
        c[i * 3 + 2] = b * keep
        k[i] = Math.min(1, s)
      }
    levels.push({ w: lw, h: lh, c, k })
  }
  // The top level's colour, made whole (nothing at all known: grey).
  const top = levels[levels.length - 1]
  let above = new Float32Array(3)
  {
    const s = top.k[0]
    for (let ch = 0; ch < 3; ch++) above[ch] = s > 1e-6 ? top.c[ch] / s : 128
  }
  let aw = 1
  let ah = 1
  // Up: each level's pixels, filled where unsure from the level above (smoothly, between its pixels).
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l]
    const out = new Float32Array(L.w * L.h * 3)
    for (let y = 0; y < L.h; y++) {
      const sy = Math.min(ah - 1, Math.max(0, (y + 0.5) / 2 - 0.5))
      const y0 = Math.floor(sy)
      const y1 = Math.min(ah - 1, y0 + 1)
      const ty = sy - y0
      for (let x = 0; x < L.w; x++) {
        const sx = Math.min(aw - 1, Math.max(0, (x + 0.5) / 2 - 0.5))
        const x0 = Math.floor(sx)
        const x1 = Math.min(aw - 1, x0 + 1)
        const tx = sx - x0
        const i = y * L.w + x
        const s = L.k[i]
        for (let ch = 0; ch < 3; ch++) {
          const a = above[(y0 * aw + x0) * 3 + ch] * (1 - tx) + above[(y0 * aw + x1) * 3 + ch] * tx
          const b = above[(y1 * aw + x0) * 3 + ch] * (1 - tx) + above[(y1 * aw + x1) * 3 + ch] * tx
          const up = a * (1 - ty) + b * ty
          // Known colour as it is (c holds colour times sureness), the rest from above.
          out[i * 3 + ch] = L.c[i * 3 + ch] + (1 - s) * up
        }
      }
    }
    above = out
    aw = L.w
    ah = L.h
  }
  return above
}

/**
 * A hole grown by `cells` and softened: the fill reaches past a soft edge's
 * fringe (a building's own glow on the sky), so none of it is left behind.
 */
export function grownHole(cover: Float32Array, w: number, h: number, cells: number): Float32Array {
  let a = Float32Array.from(cover, (v) => (v > 0.02 ? 1 : 0))
  for (let n = 0; n < cells; n++) {
    const b = new Float32Array(a.length)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let m = a[y * w + x]
        if (x > 0) m = Math.max(m, a[y * w + x - 1])
        if (x < w - 1) m = Math.max(m, a[y * w + x + 1])
        if (y > 0) m = Math.max(m, a[(y - 1) * w + x])
        if (y < h - 1) m = Math.max(m, a[(y + 1) * w + x])
        b[y * w + x] = m
      }
    a = b
  }
  // One soft step at the edge, so the fill meets the photo without a seam.
  const soft = new Float32Array(a.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      let n = 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          s += a[yy * w + xx]
          n++
        }
      soft[y * w + x] = Math.max(cover[y * w + x], s / n)
    }
  return soft
}
