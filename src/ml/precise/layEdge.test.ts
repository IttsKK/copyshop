import { describe, expect, it } from 'vitest'
import { layEdge } from './layEdge'

const W = 100
const H = 100
const grid = (inside: (x: number, y: number) => boolean) => {
  const g = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = inside(x, y) ? 1 : 0
  return g
}
const logits = (inside: (x: number, y: number) => boolean) => Float32Array.from(grid(inside), (v) => (v ? 5 : -5))
const count = (g: Uint8Array) => g.reduce((n, v) => n + v, 0)

describe('layEdge', () => {
  it("takes BiRefNet's edge where it sees the same subject", () => {
    // The selection a little loose round a square; BiRefNet's a little tighter.
    const mask = grid((x, y) => x >= 18 && x < 82 && y >= 18 && y < 82)
    const out = layEdge(mask, logits((x, y) => x >= 20 && x < 80 && y >= 20 && y < 80), W, H)
    expect(count(out)).toBe(60 * 60)
  })
  it('gives the selection back as it was where BiRefNet sees another thing (a cliff behind a lighthouse)', () => {
    // A big selection with a small hole; BiRefNet only sees a small thing at its foot.
    const mask = grid((x, y) => x < 70 && !(x >= 30 && x < 33 && y >= 40 && y < 43))
    const out = layEdge(mask, logits((x, y) => x >= 50 && x < 70 && y >= 80), W, H)
    expect(out).toEqual(mask)
  })
})
