import { describe, expect, it } from 'vitest'
import { parseRepeatModule } from '../storage/presets'
import { bakeFree, repeatCopies } from './repeat'
import { DEFAULT_REPEAT, edgesNear, freeStack, fromStack, repeatKind, restack, snappedAt, withoutCopies, type RepeatParams } from './repeatParams'

const box = { x: 0.4, y: 0.6, width: 0.2, height: 0.4 }

describe('Repeat placed by hand (Free)', () => {
  it('keeps a snapped copy flush with the photo’s edge at any size', () => {
    const c = { x: 0.3, y: 0.2, scale: 0.5, turn: 0, snap: ['bottom' as const] }
    expect(snappedAt(c, box).y).toBeCloseTo(1 - 0.1)
    expect(snappedAt({ ...c, scale: 1 }, box).y).toBeCloseTo(1 - 0.2)
    expect(snappedAt(c, box).x).toBe(0.3)
  })

  it('snaps only near an edge', () => {
    expect(edgesNear({ x: 0.5, y: 0.79 }, 1, box)).toEqual(['bottom'])
    expect(edgesNear({ x: 0.5, y: 0.5 }, 1, box)).toEqual([])
    expect(edgesNear({ x: 0.1, y: 0.79 }, 1, box)).toEqual(['bottom', 'left'])
  })

  it('makes a line’s copies free where they are', () => {
    const line: RepeatParams = { ...DEFAULT_REPEAT, layout: 'grid', across: 3, up: 0, spacing: [1, 1], size: [1, 0.5], opacity: [1, 1] }
    expect(repeatKind(line)).toBe('line')
    const free = bakeFree(line, box, 1)
    expect(free).toHaveLength(3)
    const centre = { x: 0.5, y: 0.8 }
    const rule = repeatCopies(line, centre, { width: 0.2, height: 0.4 }, (p) => p)
    for (const c of rule) expect(free.some((f) => Math.abs(f.x - c.x) < 1e-6 && Math.abs(f.y - c.y) < 1e-6 && Math.abs(f.scale - c.scale) < 1e-3)).toBe(true)
    // The furthest first, under the rest.
    expect(free[0].x).toBeGreaterThan(free[2].x)
  })

  it('reads copies placed before Free as Free, sized as they were, the hidden original taken out', () => {
    const m = parseRepeatModule({
      enabled: true,
      items: [{ id: 'r', enabled: true, source: 'm', layout: 'placed', placed: [{ x: 0.2, y: 0.5 }, { x: 0.6, y: 0.5 }], size: [1, 0.5], turn: [0, 0], opacity: [1, 1], hideOriginal: true }],
    })
    const r = m.items[0]
    expect(r.layout).toBe('free')
    expect(r.free?.map((c) => c.scale)).toEqual([1, 0.5])
    expect(r.original).toBeNull()
  })

  it('tells a line from a grid', () => {
    expect(repeatKind({ ...DEFAULT_REPEAT, across: 0, up: 3 })).toBe('line')
    expect(repeatKind({ ...DEFAULT_REPEAT, across: 2, up: 3 })).toBe('grid')
    expect(repeatKind({ ...DEFAULT_REPEAT, layout: 'placed' })).toBe('free')
  })
})

describe('Free’s stack', () => {
  const base: RepeatParams = { ...DEFAULT_REPEAT, layout: 'free', behind: false, free: [{ x: 0.1, y: 0.5, scale: 1, turn: 0 }, { x: 0.3, y: 0.5, scale: 0.8, turn: 0 }, { x: 0.5, y: 0.5, scale: 0.6, turn: 0 }] }
  it('puts the original under its copies, or over them with behind, unless placed among them', () => {
    expect(freeStack(base)).toEqual([-1, 0, 1, 2])
    expect(freeStack({ ...base, behind: true })).toEqual([0, 1, 2, -1])
    expect(freeStack({ ...base, originalLayer: 2 })).toEqual([0, 1, -1, 2])
    expect(freeStack({ ...base, original: null })).toEqual([0, 1, 2])
  })
  it('moves the chosen forward, back, to the front and to the back', () => {
    const keys = [-1, 0, 1, 2]
    expect(restack(keys, [0], 1)).toEqual([-1, 1, 0, 2])
    expect(restack(keys, [0], -1)).toEqual([0, -1, 1, 2])
    expect(restack(keys, [-1, 1], 'front')).toEqual([0, 2, -1, 1])
    expect(restack(keys, [2], 'back')).toEqual([2, -1, 0, 1])
  })
  it('keeps the copies and the original’s place in a new order, and where each went', () => {
    const { patch, moved } = fromStack(base, [2, -1, 0, 1])
    expect(patch.free?.map((c) => c.scale)).toEqual([0.6, 1, 0.8])
    expect(patch.originalLayer).toBe(1)
    expect(moved.get(2)).toBe(0)
  })
  it('takes copies away with the original kept where it was among the rest', () => {
    const r = { ...base, originalLayer: 2 }
    const patch = withoutCopies(r, [0])
    expect(patch.free).toHaveLength(2)
    expect(freeStack({ ...r, ...patch })).toEqual([0, -1, 1])
  })
})
