import { describe, expect, it } from 'vitest'
import { repeatCopies } from './repeat'
import { DEFAULT_REPEAT, type RepeatParams } from './repeatParams'
import { parsePreset, presetToJson } from '../storage/presets'
import { STARTING_LOOK } from '../ui/looks'

const toPx = (p: { x: number; y: number }) => ({ x: p.x * 1000, y: p.y * 1000 })
const red: [number, number, number] = [0.9, 0.2, 0.1]
const copiesOf = (r: Partial<RepeatParams>) => repeatCopies({ ...DEFAULT_REPEAT, enabled: true, source: 'p', ...r }, { x: 500, y: 500 }, { width: 50, height: 50 }, toPx, { x: 500, y: 500 })

describe("Repeat's copies in a colour of their own", () => {
  it('leaves them as they are with none', () => {
    expect(copiesOf({ layout: 'grid', across: 3, up: 0 }).every((c) => !c.colour)).toBe(true)
  })

  it('colours every copy, all of it or some', () => {
    const all = copiesOf({ layout: 'grid', across: 3, up: 0, colour: red })
    expect(all).toHaveLength(3)
    expect(all.every((c) => c.colour === red && c.colourAmount === 1)).toBe(true)
    const some = copiesOf({ layout: 'grid', across: 3, up: 0, colour: red, colourAmount: [0.4, 0.4] })
    expect(some.map((c) => c.colourAmount)).toEqual([0.4, 0.4, 0.4])
  })

  it('goes first to last, as opacity does: the last copy with none of it has none', () => {
    const c = copiesOf({ layout: 'grid', across: 3, up: 0, colour: red, colourAmount: [1, 0] })
    const byStep = [...c].sort((a, b) => (a.n ?? 0) - (b.n ?? 0))
    expect(byStep[0].colourAmount).toBe(1)
    expect(byStep[1].colourAmount).toBeCloseTo(0.5)
    expect(byStep[2].colour).toBeUndefined()
  })

  it('colours a path’s and a circle’s copies too', () => {
    expect(copiesOf({ layout: 'path', path: [{ x: 0.5, y: 0.5 }, { x: 0.9, y: 0.5 }], count: 3, colour: red }).every((c) => c.colour === red)).toBe(true)
    expect(copiesOf({ layout: 'circle', count: 4, colour: red }).every((c) => c.colour === red)).toBe(true)
  })

  it('keeps the colour and its amounts through a save and open', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    const item = { ...DEFAULT_REPEAT, id: 'r1', enabled: true, source: 'm', layout: 'grid' as const, across: 3, up: 0, colour: red, colourAmount: [1, 0.2] as [number, number] }
    doc.blend.effects.repeat = { enabled: true, items: [item] }
    const back = parsePreset(JSON.parse(presetToJson(doc))).blend.effects.repeat!.items[0]
    expect(back).toMatchObject({ colour: red, colourAmount: [1, 0.2] })
    const plain = parsePreset(JSON.parse(presetToJson({ ...doc, blend: { ...doc.blend, effects: { ...doc.blend.effects, repeat: { enabled: true, items: [{ ...item, colour: undefined, colourAmount: undefined }] } } } }))).blend.effects.repeat!.items[0]
    expect(plain.colour).toBeUndefined()
    expect(plain.colourAmount).toBeUndefined()
  })
})
