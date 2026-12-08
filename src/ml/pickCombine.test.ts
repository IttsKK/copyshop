import { describe, expect, it } from 'vitest'
import { combineWithBase } from './pickCombine'
import type { Selection } from './segment'

const W = 20
const H = 10
/** A grid with the given rectangles set: [x0, y0, x1, y1), cells. */
function grid(...rects: [number, number, number, number][]): Uint8Array {
  const g = new Uint8Array(W * H)
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = 1
  return g
}
const sel = (...masks: Uint8Array[]): Selection => ({ width: W, height: H, masks, scores: masks.map(() => 1), best: 0 })
const count = (g: Uint8Array) => g.reduce((a, v) => a + v, 0)
const at = (x: number, y: number) => ({ x: (x + 0.5) / W, y: (y + 0.5) / H })

describe('combineWithBase', () => {
  // Showing: a body (cells 0-9) and a roof (cells 0-9, rows 0-1). The click adds a wheel at 12,8.
  const body = grid([0, 2, 10, 8], [0, 0, 10, 2])
  const base = { mask: body, width: W, height: H }

  it('adds the piece clicked, and keeps what the answer dropped elsewhere', () => {
    // The model's answer: body and wheel, but the roof gone.
    const answer = grid([0, 2, 10, 8], [10, 6, 14, 10])
    const out = combineWithBase(sel(answer), base, at(12, 8), true).masks[0]
    expect(out[0 * W + 5]).toBe(1) // roof kept
    expect(out[8 * W + 12]).toBe(1) // wheel added
    expect(count(out)).toBe(count(body) + 4 * 4) // the whole wheel, which the body doesn't reach
  })

  it('adds nothing far from the click, though the answer grew there', () => {
    // The answer also took a lamp post at 17,0-3.
    const answer = grid([0, 0, 10, 8], [10, 6, 14, 10], [17, 0, 19, 3])
    const out = combineWithBase(sel(answer), base, at(12, 8), true).masks[0]
    expect(out[1 * W + 18]).toBe(0)
    expect(out[8 * W + 12]).toBe(1)
  })

  it('takes away only the piece clicked, and keeps what the answer dropped elsewhere', () => {
    // A window at 3-5, 3-5 taken away; the answer also lost the roof.
    const answer = grid([0, 2, 10, 8])
    for (let y = 3; y < 5; y++) for (let x = 3; x < 5; x++) answer[y * W + x] = 0
    const out = combineWithBase(sel(answer), base, at(3, 3), false).masks[0]
    expect(out[3 * W + 3]).toBe(0) // window gone
    expect(out[0 * W + 5]).toBe(1) // roof kept
    expect(count(out)).toBe(count(body) - 4)
  })

  it('finds the piece a click just missed', () => {
    const answer = grid([0, 0, 10, 8], [10, 6, 14, 10])
    // Clicked one cell off the wheel (at 14,9: outside it, 1 cell away).
    const out = combineWithBase(sel(answer), base, at(14, 9), true).masks[0]
    expect(out[8 * W + 12]).toBe(1)
  })

  it('lays a coarser base onto a finer answer', () => {
    const half = { mask: new Uint8Array((W / 2) * (H / 2)).fill(1), width: W / 2, height: H / 2 }
    const out = combineWithBase(sel(new Uint8Array(W * H)), half, at(0, 0), true).masks[0]
    expect(count(out)).toBe(W * H)
  })

  it('does each reading', () => {
    const a = grid([0, 0, 10, 8], [10, 6, 14, 10])
    const b = grid([0, 0, 10, 8])
    const out = combineWithBase(sel(a, b), base, at(12, 8), true).masks
    expect(out[0][8 * W + 12]).toBe(1)
    expect(out[1][8 * W + 12]).toBe(0)
    expect(count(out[1])).toBe(count(body))
  })
})
