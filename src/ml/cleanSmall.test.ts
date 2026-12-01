import { describe, expect, it } from 'vitest'
import { cleanSelection } from './trace'

const count = (g: Uint8Array) => g.reduce((n, v) => n + v, 0)
const rect = (m: Uint8Array, W: number, x0: number, y0: number, w: number, h: number) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) m[y * W + x] = 1
}

describe('cleanSelection', () => {
  it('keeps a small subject whole: a sign far off at precise selection’s size', () => {
    const W = 2400
    const H = 1795
    const m = new Uint8Array(W * H)
    rect(m, W, 400, 500, 15, 30)
    expect(count(cleanSelection(m, W, H, false, false))).toBe(450)
  })
  it('still drops a big subject’s strays', () => {
    const W = 1024
    const H = 766
    const m = new Uint8Array(W * H)
    rect(m, W, 100, 100, 400, 400)
    rect(m, W, 800, 600, 3, 3)
    expect(count(cleanSelection(m, W, H, false, false))).toBe(400 * 400)
  })
})
