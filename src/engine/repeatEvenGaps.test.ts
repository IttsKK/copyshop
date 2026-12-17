import { describe, expect, it } from 'vitest'
import { repeatCopies } from './repeat'
import { DEFAULT_REPEAT, fitRepeat, type RepeatParams } from './repeatParams'

// A line of copies to the right, each smaller: 100 px pieces.
const line = (more: Partial<RepeatParams> = {}): RepeatParams => ({ ...DEFAULT_REPEAT, layout: 'grid', across: 4, up: 0, spacing: [1.2, 1.2], size: [0.8, 0.4], ...more })
const piece = { width: 100, height: 100 }
const toPx = (p: { x: number; y: number }) => p

/** The gaps between edges, selection then copies in order along the line. */
function gaps(r: RepeatParams): number[] {
  const copies = repeatCopies(r, { x: 0, y: 0 }, piece, toPx).filter((c) => (c.n ?? 1) > 0).sort((a, b) => a.x - b.x)
  const all = [{ x: 0, scale: 1 }, ...copies]
  return all.slice(1).map((c, i) => c.x - (c.scale * 100) / 2 - (all[i].x + (all[i].scale * 100) / 2))
}

describe('Repeat: keep gaps as copies resize', () => {
  it('keeps the full-size gap between copies that shrink', () => {
    for (const g of gaps(line({ evenGaps: true }))) expect(g).toBeCloseTo(20, 6)
  })

  it('without it the middles stay the same distance apart, so the gaps grow', () => {
    const g = gaps(line())
    expect(g[g.length - 1]).toBeGreaterThan(g[0] + 10)
  })

  it('Fit to the photo brings the last copy to the edge with even gaps too', () => {
    const r = line({ evenGaps: true, across: 3, spacing: [1, 1] })
    const box = { x: 0.1, y: 0.4, width: 0.1, height: 0.1 }
    const fit = fitRepeat(r, box, true)
    const fitted = { ...r, ...fit } as RepeatParams
    // In fractions of the photo: the last copy's right edge at 1.
    const copies = repeatCopies(fitted, { x: 0.15, y: 0.45 }, { width: 0.1, height: 0.1 }, toPx)
    const last = copies.reduce((a, c) => (c.x > a.x ? c : a))
    expect(last.x + (last.scale * 0.1) / 2).toBeCloseTo(1, 1)
    const g = gaps({ ...fitted })
    expect(Math.max(...g) - Math.min(...g)).toBeLessThan(1e-6)
  })
})
