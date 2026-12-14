import { describe, expect, it } from 'vitest'
import { parsePreset, presetToJson } from './presets'
import { DEFAULT_COLLAGE_PIECE } from '../engine/types'
import { STARTING_LOOK } from '../ui/looks'

describe("A collage piece's gaps", () => {
  it('keeps every gap through a save and open, past 16 (a piece filled by hand lost the rest on reload)', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    const seeds = Array.from({ length: 31 }, (_, k) => ({ x: 0.1 + k * 0.02, y: 0.5 }))
    doc.blend.effects.collage = { ...doc.blend.effects.collage, photo: 7, pieces: [{ ...DEFAULT_COLLAGE_PIECE, id: 'piece_a', image: 'img_a', seeds, x: 0.5, y: 0.5, scale: 1 }] }
    const back = parsePreset(JSON.parse(presetToJson(doc))).blend.effects.collage.pieces[0]
    expect(back.seeds).toHaveLength(31)
    expect(back.seeds[30]).toEqual(seeds[30])
  })
})
