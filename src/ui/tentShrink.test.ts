import { describe, expect, it } from 'vitest'
import { tentShrink, tentTaps } from './tentShrink'

const grey = (w: number, h: number, at: (x: number, y: number) => number) => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = at(x, y)
      px.set([v, v, v, 255], (y * w + x) * 4)
    }
  return px
}

describe('the zoomed-out view shrink', () => {
  it('weights each output to 1', () => {
    const t = tentTaps(2049, 1293)
    for (let o = 0; o < 1293; o += 97) {
      let sum = 0
      for (let i = 0; i < t.count[o]; i++) sum += t.weight[t.at[o] + i]
      expect(sum).toBeCloseTo(1, 5)
    }
  })

  it('shows a one-pixel checker as an even grey at any size, not a grid', () => {
    // The palette's blend and ordered dither are patterns this fine; a border changes the shrink (2049 → 1293).
    for (const [w0, w] of [[2049, 1293], [1915, 1272], [301, 190], [300, 200]]) {
      const out = tentShrink(grey(w0, 40, (x, y) => ((x + y) % 2 ? 255 : 0)), w0, 40, w, 25)
      let lo = 255
      let hi = 0
      for (let y = 3; y < 22; y++)
        for (let x = 3; x < w - 3; x++) {
          const v = out[(y * w + x) * 4]
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
      expect(hi - lo).toBeLessThanOrEqual(24)
    }
  })

  it('keeps an edge where it was', () => {
    const out = tentShrink(grey(200, 4, (x) => (x < 100 ? 0 : 255)), 200, 4, 100, 2)
    expect(out[(1 * 100 + 40) * 4]).toBe(0)
    expect(out[(1 * 100 + 60) * 4]).toBe(255)
    expect(Math.abs(out[(1 * 100 + 49) * 4] + out[(1 * 100 + 50) * 4] - 255)).toBeLessThan(40)
  })
})
