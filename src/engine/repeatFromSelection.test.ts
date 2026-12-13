import { describe, expect, it } from 'vitest'
import { repeatCopies } from './repeat'
import { DEFAULT_REPEAT, copyLook, type RepeatParams } from './repeatParams'
import { parsePreset, presetToJson } from '../storage/presets'
import { STARTING_LOOK } from '../ui/looks'

const toPx = (p: { x: number; y: number }) => ({ x: p.x * 1000, y: p.y * 1000 })
const line = (more: Partial<RepeatParams> = {}): RepeatParams => ({ ...DEFAULT_REPEAT, enabled: true, source: 'p', layout: 'grid', across: 4, up: 0, size: [1, 0.5], opacity: [1, 1], turn: [0, 0], ...more })
const sizes = (r: RepeatParams) => repeatCopies(r, { x: 300, y: 500 }, { width: 50, height: 50 }, toPx).map((c) => Math.round(c.scale * 1000) / 1000)

describe('Repeat first to last starting at the selection', () => {
  it('has the selection as the first: 100% to 50% over four copies goes 87.5, 75, 62.5, 50', () => {
    expect(sizes(line())).toEqual([0.875, 0.75, 0.625, 0.5])
  })

  it('starts at the first copy when asked, as before', () => {
    expect(sizes(line({ fromSelection: false }))).toEqual([1, 0.833, 0.667, 0.5])
  })

  it('gives the copy standing in for a hidden selection the first size', () => {
    const s = sizes(line({ hideOriginal: true }))
    expect(s[s.length - 1]).toBe(1)
  })

  it('keeps starting at the first copy where the selection is not in the pattern (a path apart from it)', () => {
    const r = line({ layout: 'path', pieceOnPath: 'off', path: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }], count: 3 })
    expect(copyLook(r, 1, 3).scale).toBe(1)
  })

  it('keeps the choice through a save and open', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    doc.blend.effects.repeat = { enabled: true, items: [{ ...line({ fromSelection: false }), id: 'r1' }, { ...line(), id: 'r2' }] }
    const back = parsePreset(JSON.parse(presetToJson(doc))).blend.effects.repeat!.items
    expect(back[0].fromSelection).toBe(false)
    expect(back[1].fromSelection).toBeUndefined()
  })
})
