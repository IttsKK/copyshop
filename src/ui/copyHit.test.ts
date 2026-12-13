import { describe, expect, it } from 'vitest'
import { encodeRaster } from '../engine/maskRaster'
import { pieceBoxOf } from '../engine/repeat'
import { DEFAULT_REPEAT, newCopyItem, type RepeatParams } from '../engine/repeatParams'
import { DEFAULT_MASK, type MaskShape } from '../engine/types'
import { copyAt, copyMarks, inMask } from './copyHit'

const frame = { width: 1000, height: 1000 }
// An L: the box's top right corner is not in it.
const ell: MaskShape = { ...DEFAULT_MASK, id: 'ell', name: 'L', outline: [{ x: 0.1, y: 0.1 }, { x: 0.15, y: 0.1 }, { x: 0.15, y: 0.15 }, { x: 0.2, y: 0.15 }, { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.2 }] }
const line = (id: string, source: string, more: Partial<RepeatParams> = {}) => ({ ...DEFAULT_REPEAT, id, enabled: true, source, layout: 'grid' as const, across: 3, up: 0, spacing: [1, 1] as [number, number], opacity: [1, 1] as [number, number], behind: false, fitPending: undefined, ...more })
const item = (r: RepeatParams & { id: string }, mask: MaskShape) => ({ r, mask, box: pieceBoxOf(mask) })

describe('Recolour: clicking a Repeat’s or Copy’s copy', () => {
  it('finds the copy whose own shape is under the click, not just its box', () => {
    const r = line('rep', 'ell')
    const marks = copyMarks(r, pieceBoxOf(ell), frame)
    expect(marks.count).toBe(3)
    // Copy 2 (0-based 1): its middle is in the L's box; its lower left is in the L, its upper right is not.
    const c = marks.copies[1]
    expect(copyAt([item(r, ell)], frame, { x: c.x - 30, y: c.y + 30 })).toEqual({ repeat: 'rep', key: 1 })
    expect(copyAt([item(r, ell)], frame, { x: c.x + 30, y: c.y - 30 })).toBeNull()
    // The original where it is: the L itself.
    expect(copyAt([item(r, ell)], frame, { x: 120, y: 180 })).toEqual({ repeat: 'rep', key: 'original' })
    // Hidden: the copy standing in for it in the pattern is the original, not a fourth copy (Dec 13: it was "4").
    const hidden = line('rep', 'ell', { hideOriginal: true })
    expect(copyMarks(hidden, pieceBoxOf(ell), frame).count).toBe(3)
    expect(copyAt([item(hidden, ell)], frame, { x: 120, y: 180 })).toEqual({ repeat: 'rep', key: 'original' })
  })

  it('takes the front one where two repeats’ copies overlap, and a copy over another repeat’s original', () => {
    const a = line('a', 'ell')
    const b = line('b', 'ell')
    expect(copyAt([item(a, ell), item(b, ell)], frame, { x: 120, y: 180 })).toEqual({ repeat: 'a', key: 'original' })
    const c = copyMarks(a, pieceBoxOf(ell), frame).copies[0]
    expect(copyAt([item(b, ell), item(a, ell)], frame, { x: c.x - 30, y: c.y + 30 })).toEqual({ repeat: 'b', key: 0 })
    // B's first copy over A's original (the photo itself there): the copy is in front, whatever the list's order.
    const pieceAt = { ...ell, id: 'p2', outline: ell.outline.map((p) => ({ x: p.x + 0.1, y: p.y })) }
    expect(copyAt([item(a, pieceAt), item(b, ell)], frame, { x: c.x - 30, y: c.y + 30 })).toEqual({ repeat: 'b', key: 0 })
  })

  it('finds a Copy’s copies and its moved original, front to back as stacked', () => {
    const r = { ...newCopyItem('cp'), enabled: true, source: 'ell', free: [{ x: 0.5, y: 0.5, scale: 2, turn: 0 }, { x: 0.52, y: 0.52, scale: 1, turn: 0 }], original: { x: 0.8, y: 0.3, scale: 1, turn: 0 } } as RepeatParams & { id: string }
    // The last listed is on top where they overlap.
    expect(copyAt([item(r, ell)], frame, { x: 505, y: 535 })).toEqual({ repeat: 'cp', key: 1 })
    // Only the bigger first copy there.
    expect(copyAt([item(r, ell)], frame, { x: 420, y: 580 })).toEqual({ repeat: 'cp', key: 0 })
    // The original moved: found where it is now, not where it was.
    expect(copyAt([item(r, ell)], frame, { x: 780, y: 320 })).toEqual({ repeat: 'cp', key: 'original' })
    expect(copyAt([item(r, ell)], frame, { x: 120, y: 180 })).toBeNull()
  })

  it('reads a selection’s cells, painted in and out', () => {
    const grid = new Uint8Array(16)
    grid[5] = 1
    grid[6] = 1
    const m: MaskShape = { ...DEFAULT_MASK, id: 's', name: 's', outline: [], raster: { w: 4, h: 4, runs: encodeRaster(grid, 4, 4), x: 0, y: 0, width: 1, height: 1, paintOut: encodeRaster(new Uint8Array(16).map((_, i) => (i === 6 ? 1 : 0)), 4, 4) } }
    expect(inMask(m, { x: 0.3, y: 0.3 })).toBe(true)
    expect(inMask(m, { x: 0.6, y: 0.3 })).toBe(false)
    expect(inMask(m, { x: 0.1, y: 0.1 })).toBe(false)
  })
})
