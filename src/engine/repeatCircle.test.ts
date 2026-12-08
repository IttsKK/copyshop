import { describe, expect, it } from 'vitest'
import { repeatCopies } from './repeat'
import { DEFAULT_REPEAT, repeatActive, repeatCopyCount, type RepeatParams } from './repeatParams'
import { DEFAULT_KALEIDO } from './kaleido'
import { DEFAULT_EFFECTS, DEFAULT_MASK } from './types'
import { kaleidoPartToRepeat } from '../storage/presets'
import { REPEAT_STYLES, repeatStyleOf, withRepeatStyle } from '../ui/repeatStyles'

const toPx = (p: { x: number; y: number }) => ({ x: p.x * 1000, y: p.y * 1000 })
const circle = (r: Partial<RepeatParams> = {}): RepeatParams => ({ ...DEFAULT_REPEAT, enabled: true, source: 'p', layout: 'circle', count: 4, followPath: true, ...r })

describe('Repeat in a circle', () => {
  it('puts the copies round the centre, the piece among them', () => {
    const c = repeatCopies(circle({ centre: { x: 0.5, y: 0.5 } }), { x: 500, y: 300 }, { width: 50, height: 50 }, toPx)
    expect(c).toHaveLength(3)
    const at = c.map((k) => [Math.round(k.x), Math.round(k.y)])
    expect(at).toEqual([
      [700, 500],
      [500, 700],
      [300, 500],
    ])
    // Turning with the circle: a quarter turn each.
    expect(c[0].turn).toBeCloseTo(Math.PI / 2)
  })
  it('goes round the middle of the photo with no centre set', () => {
    const c = repeatCopies(circle({ count: 2 }), { x: 500, y: 300 }, { width: 50, height: 50 }, toPx, { x: 500, y: 500 })
    expect(Math.round(c[0].x)).toBe(500)
    expect(Math.round(c[0].y)).toBe(700)
  })
  it('flips every other copy when mirrored, and adds rings inside', () => {
    const c = repeatCopies(circle({ mirror: true, rings: 2, ringSize: 0.5, centre: { x: 0.5, y: 0.5 } }), { x: 500, y: 300 }, { width: 50, height: 50 }, toPx)
    expect(c.filter((k) => k.flipX).length).toBe(4)
    expect(c).toHaveLength(3 + 4)
    expect(repeatCopyCount(circle({ rings: 2 }))).toBe(7)
    expect(c.filter((k) => Math.abs(k.scale - 0.5) < 1e-6)).toHaveLength(4)
  })
  it('is copying with two or more round', () => {
    expect(repeatActive(circle(), ['p'])).toBe(true)
    expect(repeatActive(circle({ count: 1 }), ['p'])).toBe(false)
  })
})

describe('Repeat styles', () => {
  const box = { x: 0.1, y: 0.6, width: 0.1, height: 0.1 }
  it('each style, set on a repeat, is the one it matches', () => {
    for (const st of REPEAT_STYLES) expect(repeatStyleOf(withRepeatStyle(circle(), st.id, box))).toBe(st.id)
  })
  it('leaves nothing of the style before behind', () => {
    const r = withRepeatStyle({ ...circle({ mirror: true, rings: 3 }), layout: 'circle' }, 'stack', box)
    expect(r.mirror).toBeUndefined()
    expect(r.rings).toBeUndefined()
    expect(r.layout).toBe('grid')
    expect(r.fitPending).toBeUndefined()
  })
  it('keeps a path already drawn', () => {
    const path = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }]
    expect(withRepeatStyle({ ...circle(), layout: 'path', path }, 'trail', box).path).toEqual(path)
  })
})

describe('A Kaleidoscope part from before', () => {
  it('becomes a repeat in a circle of that part, the Kaleidoscope off', () => {
    const fx = {
      ...DEFAULT_EFFECTS,
      masks: [{ ...DEFAULT_MASK, id: 'part', name: 'Kaleidoscope part', outline: [], owner: 'kaleido' as const }],
      kaleido: { ...DEFAULT_KALEIDO, enabled: true, source: 'part', copies: 6, mirror: true, centre: { x: 0.4, y: 0.6 }, rings: 2 },
    }
    const out = kaleidoPartToRepeat(fx)
    expect(out.kaleido).toMatchObject({ enabled: false, source: null })
    expect(out.masks[0].owner).toBe('repeat')
    expect(out.repeat?.enabled).toBe(true)
    expect(out.repeat?.items[0]).toMatchObject({ layout: 'circle', source: 'part', count: 6, mirror: true, centre: { x: 0.4, y: 0.6 }, rings: 2, followPath: true, enabled: true })
  })
  it('leaves a Kaleidoscope folding the whole photo as it is', () => {
    const fx = { ...DEFAULT_EFFECTS, kaleido: { ...DEFAULT_KALEIDO, enabled: true } }
    expect(kaleidoPartToRepeat(fx)).toBe(fx)
  })
})

describe('Repeat with the selection hidden', () => {
  const at = (c: { x: number; y: number }[]) => c.map((k) => [Math.round(k.x), Math.round(k.y)]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  it('keeps the circle whole: a copy in the selection’s place', () => {
    const r = circle({ centre: { x: 0.5, y: 0.5 }, hideOriginal: true })
    const c = repeatCopies(r, { x: 500, y: 300 }, { width: 50, height: 50 }, toPx)
    expect(at(c)).toEqual([
      [300, 500],
      [500, 300],
      [500, 700],
      [700, 500],
    ])
    expect(repeatCopyCount(r)).toBe(4)
  })
  it('spreads first to last over every place round', () => {
    const c = repeatCopies(circle({ centre: { x: 0.5, y: 0.5 }, hideOriginal: true, size: [1, 0.4] }), { x: 500, y: 300 }, { width: 50, height: 50 }, toPx)
    expect(c.map((k) => Math.round(k.scale * 100))).toEqual([100, 80, 60, 40])
  })
  it('fills the grid’s middle, sized as the copies are', () => {
    const r: RepeatParams = { ...DEFAULT_REPEAT, enabled: true, source: 'p', layout: 'grid', across: 2, up: 0, size: [0.5, 0.5], hideOriginal: true }
    const c = repeatCopies(r, { x: 500, y: 500 }, { width: 50, height: 50 }, toPx)
    const mid = c.find((k) => Math.round(k.x) === 500 && Math.round(k.y) === 500)
    expect(mid?.scale).toBeCloseTo(0.5)
    expect(c).toHaveLength(3)
    expect(repeatCopyCount(r)).toBe(3)
  })
  it('leaves a path the selection is off as it was', () => {
    const r: RepeatParams = { ...DEFAULT_REPEAT, enabled: true, source: 'p', layout: 'path', path: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }], pieceOnPath: 'off', count: 3, hideOriginal: true }
    expect(repeatCopies(r, { x: 500, y: 500 }, { width: 50, height: 50 }, toPx)).toHaveLength(3)
  })
})
