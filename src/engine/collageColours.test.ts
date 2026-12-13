import { describe, expect, it } from 'vitest'
import { pieceTint } from './collage'
import { DEFAULT_BLEND_PARAMS, DEFAULT_COLLAGE, DEFAULT_COLLAGE_PIECE, type CollagePiece } from './types'
import { DEFAULT_OUTPUT, PRESET_SCHEMA_VERSION, parsePreset, presetToJson } from '../storage/presets'

const piece = (patch: Partial<CollagePiece>): CollagePiece => ({ ...DEFAULT_COLLAGE_PIECE, id: 'p1', image: 'img_a', seeds: [{ x: 0.5, y: 0.2 }], x: 0.5, y: 0.5, scale: 1, ...patch })

const roundTrip = (p: CollagePiece) => {
  const doc = {
    schemaVersion: PRESET_SCHEMA_VERSION,
    name: 'c',
    grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
    blend: { ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, collage: { ...DEFAULT_COLLAGE, photo: 7, pieces: [p] } } },
    output: DEFAULT_OUTPUT,
  }
  return parsePreset(JSON.parse(presetToJson(doc as never))).blend.effects.collage.pieces[0]
}

describe("a collage piece's colours", () => {
  it("is evened by Fill gaps' tint unless set to the image's own", () => {
    expect(pieceTint(piece({ tint: [1.2, 1, 0.8] }))).toEqual([1.2, 1, 0.8])
    expect(pieceTint(piece({ tint: [1.2, 1, 0.8], tintOff: true }))).toEqual([1, 1, 1])
    expect(pieceTint(piece({}))).toEqual([1, 1, 1])
  })

  it("keeps the evened colour while the image's own is used, through saving", () => {
    const back = roundTrip(piece({ tint: [1.2, 1, 0.8], tintOff: true }))
    expect(back.tint).toEqual([1.2, 1, 0.8])
    expect(back.tintOff).toBe(true)
    expect(roundTrip(piece({ tint: [1.2, 1, 0.8] })).tintOff).toBeUndefined()
  })
})
