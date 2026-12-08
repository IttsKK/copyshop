import { describe, expect, it } from 'vitest'
import { insetSelection } from './trace'

const W = 120
const H = 80
/** A body (40 cells square) with a ski off it: 3 cells thick, 60 long. */
function subject(): Uint8Array {
  const g = new Uint8Array(W * H)
  for (let y = 10; y < 50; y++) for (let x = 10; x < 50; x++) g[y * W + x] = 1
  for (let y = 40; y < 43; y++) for (let x = 50; x < 110; x++) g[y * W + x] = 1
  return g
}

describe('insetSelection', () => {
  it('takes a thick part in by the inset', () => {
    const g = insetSelection(subject(), W, H, 5)
    expect(g[12 * W + 30]).toBe(0) // near the body's edge: taken in
    expect(g[30 * W + 30]).toBe(1)
  })
  it('keeps a part thinner than the inset whole, where it was thinned away', () => {
    const g = insetSelection(subject(), W, H, 5)
    let ski = 0
    for (let x = 60; x < 110; x++) for (let y = 40; y < 43; y++) ski += g[y * W + x]
    expect(ski).toBeGreaterThan(50 * 3 * 0.9)
  })
  it('grows it out the same as before', () => {
    const g = insetSelection(subject(), W, H, -3)
    expect(g[8 * W + 30]).toBe(1)
  })
})
