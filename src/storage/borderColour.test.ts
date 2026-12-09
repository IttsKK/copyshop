import { describe, expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS, type BlendParams, type BorderParams, type Rgb } from '../engine/types'
import { STARTING_LOOK } from '../ui/looks'
import { applyPart } from './parts'

const OLIVE: Rgb = [0.2128, 0.2107, 0.1004]
const BLUE: Rgb = [0.1, 0.2, 0.5]
const withBorder = (patch: Partial<BorderParams>): BlendParams => ({ ...DEFAULT_BLEND_PARAMS, border: { ...DEFAULT_BLEND_PARAMS.border, ...patch } })
const saved = (patch: Partial<BorderParams>) => ({ blend: { border: { ...DEFAULT_BLEND_PARAMS.border, width: 0.035, texture: 0.5, ...patch }, modules: { border: true } } })
const put = (patch: Partial<BorderParams>, on: BlendParams) => applyPart(saved(patch) as never, on, STARTING_LOOK.doc.grainSource).blend.border

describe('a saved border put on another photo', () => {
  it("leaves the photo's colour when it was one flat colour picked for its photo", () => {
    const b = put({ colour: OLIVE }, withBorder({ colour: BLUE }))
    expect(b.colour).toEqual(BLUE)
    expect(b.width).toBe(0.035)
    expect(b.texture).toBe(0.5)
  })

  it('brings a standard paper colour, and a gradient its colours', () => {
    expect(put({ colour: [0.07, 0.07, 0.075] }, withBorder({ colour: BLUE })).colour).toEqual([0.07, 0.07, 0.075])
    const g = put({ fill: 'linear', colour: OLIVE, colour2: BLUE }, withBorder({ colour: [0.9, 0.9, 0.9] }))
    expect(g.colour).toEqual(OLIVE)
    expect(g.colour2).toEqual(BLUE)
  })
})
