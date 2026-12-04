import { describe, expect, it } from 'vitest'
import { grownHole, pushPullFill } from './holeFill'

const picture = (w: number, h: number, at: (x: number, y: number) => [number, number, number]) => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = at(x, y)
      px.set([r, g, b, 255], (y * w + x) * 4)
    }
  return px
}

describe('filling a hole from round it', () => {
  it('fills a plain colour with that colour, and leaves the rest as it is', () => {
    const w = 40
    const h = 30
    const px = picture(w, h, () => [60, 90, 200])
    const hole = new Float32Array(w * h)
    for (let y = 10; y < 30; y++) for (let x = 20; x < 40; x++) hole[y * w + x] = 1
    // Even a hole against the frame's corner, with nothing known on two sides.
    const out = pushPullFill(px, hole, w, h)
    for (let i = 0; i < w * h; i++) {
      expect(out[i * 3]).toBeCloseTo(60, 0)
      expect(out[i * 3 + 2]).toBeCloseTo(200, 0)
    }
  })

  it('carries a sky’s gradient through the hole, without a jump', () => {
    const w = 64
    const h = 64
    const px = picture(w, h, (_x, y) => [y * 3, y * 3, 255])
    const hole = new Float32Array(w * h)
    for (let y = 20; y < 44; y++) for (let x = 20; x < 44; x++) hole[y * w + x] = 1
    const out = pushPullFill(px, hole, w, h)
    const at = (x: number, y: number) => out[(y * w + x) * 3]
    // Darker at the top of the hole than at its foot, as round it.
    expect(at(32, 22)).toBeLessThan(at(32, 41))
    expect(Math.abs(at(32, 20) - 60)).toBeLessThan(25)
    expect(Math.abs(at(32, 43) - 129)).toBeLessThan(25)
  })

  it('grows the hole past a soft edge', () => {
    const w = 9
    const cover = new Float32Array(w * w)
    cover[4 * w + 4] = 1
    const g = grownHole(cover, w, w, 2)
    expect(g[4 * w + 5]).toBeGreaterThan(0.7)
    expect(g[4 * w + 6]).toBeGreaterThan(0.3)
    expect(g[0]).toBe(0)
  })
})
