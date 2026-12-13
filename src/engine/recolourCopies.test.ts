import { describe, expect, it } from 'vitest'
import { newRecolourCopies, newRecolourItem, withAsShot, type RecolourItem } from './recolour'
import { RECOLOUR_COPIES_ID, partsOfRepeats, recolourCopyMasks, recolourPixels, recolourPlan } from './recolourCopies'
import { DEFAULT_REPEAT, newCopyItem, type RepeatParams } from './repeatParams'
import { DEFAULT_EFFECTS, DEFAULT_MASK, type EffectParams, type MaskShape } from './types'
import { parseRecolour } from '../storage/presets'

const part = (id: string, of: RecolourItem['of'], more: Partial<RecolourItem> = {}): RecolourItem => ({ ...newRecolourCopies(id, of!.repeat, 0), of, ...more })
const piece: MaskShape = { ...DEFAULT_MASK, id: 'piece', name: 'Piece', outline: [] }
const line: RepeatParams = { ...DEFAULT_REPEAT, id: 'rep', source: 'piece', layout: 'grid', across: 4, up: 0 }
const copy: RepeatParams = { ...newCopyItem('cp'), source: 'piece' }
const placement = (count: number, moved = false, hidden = false) => ({ copies: Array.from({ length: count + (moved ? 1 : 0) }, () => ({})), count, hidden })

describe('Recolour parts that are a repeat’s copies', () => {
  it('starts as all of its repeat’s copies, not the original, in the next colour, with no mask', () => {
    const it0 = newRecolourCopies('a', 'rep', 1)
    expect(it0.source).toBeNull()
    expect(it0.of).toEqual({ repeat: 'rep', original: false, copies: 'all' })
    expect(it0.colour).toEqual(newRecolourItem('b', 'm', 1).colour)
  })

  it('draws only the copies it takes in its colour, the first part in the list winning', () => {
    const a = part('a', { repeat: 'rep', original: false, copies: [1, 3] })
    const b = part('b', { repeat: 'rep', original: true, copies: 'all' })
    const other = part('c', { repeat: 'other', original: true, copies: 'all' })
    const parts = partsOfRepeats({ enabled: true, items: [a, b, other] })
    const plan = recolourPlan(parts, 'rep', 4)
    expect(plan.copies.map((it) => it?.id)).toEqual(['b', 'a', 'b', 'a'])
    expect(plan.original?.id).toBe('b')
    // In the other order, all are the first's.
    expect(recolourPlan(partsOfRepeats({ enabled: true, items: [b, a] }), 'rep', 4).copies.map((it) => it?.id)).toEqual(['b', 'b', 'b', 'b'])
    // Only the copies it names, past the last nothing.
    const only = recolourPlan(partsOfRepeats({ enabled: true, items: [a] }), 'rep', 3)
    expect(only.copies.map((it) => it?.id)).toEqual([undefined, 'a', undefined])
    expect(only.original).toBeUndefined()
  })

  it('does nothing with Recolour off, the part off, or for a repeat without an id', () => {
    const a = part('a', { repeat: 'rep', original: true, copies: 'all' })
    expect(partsOfRepeats({ enabled: false, items: [a] })).toEqual([])
    expect(partsOfRepeats({ enabled: true, items: [{ ...a, enabled: false }] })).toEqual([])
    expect(recolourPlan(partsOfRepeats({ enabled: true, items: [a] }), undefined, 2).copies).toEqual([undefined, undefined])
    // A part with a mask of its own is the photo's, drawn by composeRecolour.
    expect(partsOfRepeats({ enabled: true, items: [newRecolourItem('m', 'mask', 0)] })).toEqual([])
  })

  it('recolours a cut piece wholly inside its outline, its alpha left for the edge', () => {
    // Two grey pixels: one solid, one half see-through, and one outside the piece.
    const px = new Uint8ClampedArray([128, 128, 128, 255, 128, 128, 128, 128, 128, 128, 128, 0])
    const dst = new Uint8ClampedArray(px)
    const red: RecolourItem = { ...newRecolourItem('r', 'm', 0), colour: { source: 'manual', colour: [0.8, 0.1, 0.1] }, highlights: 0, variation: 0 }
    expect(recolourPixels(px, dst, null, red)).toBe(true)
    // Red, and the half see-through edge pixel as red as the rest.
    expect(dst[0]).toBeGreaterThan(dst[1] + 60)
    expect(Array.from(dst.slice(4, 7))).toEqual(Array.from(dst.slice(0, 3)))
    expect(Array.from(dst.slice(3, 4))).toEqual([255])
    expect(dst[7]).toBe(128)
    // Outside the piece: untouched.
    expect(Array.from(dst.slice(8))).toEqual([128, 128, 128, 0])
    // With a cover (a part of the photo), the edge takes the colour only as much as it is covered.
    const cover = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 128, 0, 0, 0, 0])
    const photo = new Uint8ClampedArray([128, 128, 128, 255, 128, 128, 128, 255, 128, 128, 128, 255])
    const out = new Uint8ClampedArray(photo)
    recolourPixels(photo, out, cover, red)
    expect(out[4] - out[5]).toBeLessThan(out[0] - out[1])
    expect(out[4] - out[5]).toBeGreaterThan(0)
    // Nothing covered: false, nothing changed.
    expect(recolourPixels(px.map((v, i) => (i % 4 === 3 ? 0 : v)), dst, null, red)).toBe(false)
  })

  it('keeps the copies it takes out of Colour and Black & white when shown as picked or kept as shot', () => {
    const a = part('a', { repeat: 'rep', original: false, copies: [0, 2] })
    const graded = part('g', { repeat: 'rep', original: false, copies: 'all' }, { keep: false })
    const kept = part('k', { repeat: 'rep', original: true, copies: 'all' }, { keep: false, mode: 'asShot' })
    const recolour = { enabled: true, items: [a, graded, kept] }
    const placed = new Map([['rep', placement(4)]])
    const masks = recolourCopyMasks(recolour, [line], [piece], placed)
    expect(masks.map((m) => m.mask.id)).toEqual([`${RECOLOUR_COPIES_ID}a`, `${RECOLOUR_COPIES_ID}k`])
    expect(masks[0]).toMatchObject({ repeat: 'rep', copies: [0, 2], skipSelf: true })
    // The original taken too: its own place as well as the copies.
    expect(masks[1]).toMatchObject({ copies: [0, 1, 2, 3], skipSelf: false })
    // Into the colour sections' masks kept off, after what they keep off already.
    const fx: EffectParams = { ...DEFAULT_EFFECTS, recolour }
    expect(withAsShot('colour', undefined, fx, masks.map((m) => m.mask.id))).toEqual({ ids: masks.map((m) => m.mask.id), mode: 'exclude' })
    expect(withAsShot('colour', { ids: ['x'], mode: 'exclude' }, fx, ['y'])).toEqual({ ids: ['x', 'y'], mode: 'exclude' })
    expect(withAsShot('streaks', undefined, fx, ['y'])).toBeUndefined()
  })

  it('finds a Copy’s moved original after its copies, and none when the original is out of the photo', () => {
    const a = part('a', { repeat: 'cp', original: true, copies: [] })
    const recolour = { enabled: true, items: [a] }
    // Moved: the entry after its copies, not its own place.
    expect(recolourCopyMasks(recolour, [copy], [piece], new Map([['cp', placement(2, true, true)]]))[0]).toMatchObject({ copies: [2], skipSelf: true })
    // In its place.
    expect(recolourCopyMasks(recolour, [copy], [piece], new Map([['cp', placement(2)]]))[0]).toMatchObject({ copies: [], skipSelf: false })
    // Taken out (or a Line's selection hidden): nothing to keep out.
    expect(recolourCopyMasks(recolour, [copy], [piece], new Map([['cp', placement(2, false, true)]]))).toEqual([])
    // Its repeat gone or not placed in this picture: nothing.
    expect(recolourCopyMasks(recolour, [], [piece], new Map([['cp', placement(2)]]))).toEqual([])
    expect(recolourCopyMasks(recolour, [copy], [piece], new Map())).toEqual([])
  })

  it('reads a part of a repeat’s copies back, and old parts as they were', () => {
    const a = part('a', { repeat: 'rep', original: true, copies: [3, 0] })
    const b = part('b', { repeat: 'cp', original: false, copies: 'all' })
    const back = parseRecolour(JSON.parse(JSON.stringify({ enabled: true, items: [a, b] })))
    expect(back.items[0].of).toEqual({ repeat: 'rep', original: true, copies: [0, 3] })
    expect(back.items[0].source).toBeNull()
    expect(back.items[1]).toEqual(b)
    // One with a mask: no `of`, as before.
    const old = newRecolourItem('o', 'mask', 0)
    const oldBack = parseRecolour({ enabled: true, items: [old] }).items[0]
    expect(oldBack).toEqual(old)
    expect('of' in oldBack).toBe(false)
    // Junk: no repeat, no target; bad copies dropped.
    expect(parseRecolour({ enabled: true, items: [{ source: 'm', of: { copies: 'all' } }] }).items[0].of).toBeUndefined()
    expect(parseRecolour({ enabled: true, items: [{ of: { repeat: 'r', copies: [1, -1, 1.5, 'x', 1, 2] } }] }).items[0].of).toEqual({ repeat: 'r', original: false, copies: [1, 2] })
  })

  it('shows the colour on a white part, its highlights not keeping it white (a lit sign, Dec 13)', () => {
    // A near-white piece, a few pixels a little brighter than the rest.
    const n = 16
    const px = new Uint8ClampedArray(n * 4)
    for (let i = 0; i < n; i++) px.set(i < 4 ? [255, 255, 255, 255] : [238, 240, 242, 255], i * 4)
    const dst = px.slice()
    const it: RecolourItem = { ...newRecolourItem('r', 'm', 0), colour: { source: 'manual', colour: [1, 0, 0.97] } }
    expect(recolourPixels(px, dst, null, it)).toBe(true)
    for (let i = 0; i < n; i++) {
      const [r, g, b] = [dst[i * 4], dst[i * 4 + 1], dst[i * 4 + 2]]
      // Clearly magenta: green well under red and blue.
      expect(Math.min(r, b) - g).toBeGreaterThan(60)
    }
    // Its light and shade kept: the brighter pixels still the brighter ones.
    const l = (i: number) => 0.3 * dst[i * 4] + 0.59 * dst[i * 4 + 1] + 0.11 * dst[i * 4 + 2]
    expect(l(0)).toBeGreaterThan(l(8))
  })

  it('leaves a mid-toned part at its own lightness with Brightness its own', () => {
    const px = new Uint8ClampedArray([110, 112, 115, 255, 120, 120, 120, 255])
    const dst = px.slice()
    const it: RecolourItem = { ...newRecolourItem('r', 'm', 0), colour: { source: 'manual', colour: [0.2, 0.4, 0.9] }, brightness: 0 }
    recolourPixels(px, dst, null, it)
    const l = (a: Uint8ClampedArray, i: number) => 0.3 * a[i * 4] + 0.59 * a[i * 4 + 1] + 0.11 * a[i * 4 + 2]
    expect(Math.abs(l(dst, 0) - l(px, 0))).toBeLessThan(3)
  })

  it('makes a white part a strong red, not pink (Dec 13)', () => {
    const px = new Uint8ClampedArray(Array.from({ length: 8 }, () => [240, 240, 240, 255]).flat())
    const dst = px.slice()
    const it: RecolourItem = { ...newRecolourItem('r', 'm', 0), colour: { source: 'manual', colour: [0.9, 0.05, 0.05] } }
    recolourPixels(px, dst, null, it)
    expect(dst[0]).toBeGreaterThan(200)
    expect(dst[0] - dst[1]).toBeGreaterThan(150)
  })
})
