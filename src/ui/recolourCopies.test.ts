import { describe, expect, it } from 'vitest'
import { gradedIdle, targetSummary, toggledTarget } from './modules/RecolourModule'
import { DEFAULT_BLEND_PARAMS, type BlendParams } from '../engine/types'

describe('Recolour: a part of a repeat’s copies, in its panel', () => {
  const of = { repeat: 'rep', original: false, copies: 'all' as const }

  it('takes a copy out of all of them, and back to all when every copy is in again', () => {
    const less = toggledTarget(of, 1, 4)
    expect(less.copies).toEqual([0, 2, 3])
    expect(toggledTarget(less, 1, 4).copies).toBe('all')
    expect(toggledTarget({ ...of, copies: [] }, 2, 4).copies).toEqual([2])
    expect(toggledTarget(of, 'original', 4)).toEqual({ ...of, original: true })
  })

  it('says which copies, short, numbered from 1 as on the photo', () => {
    expect(targetSummary(of, 4)).toBe('All copies')
    expect(targetSummary({ ...of, copies: [1, 3], original: true }, 4)).toBe('Copies 2, 4 · original')
    expect(targetSummary({ ...of, copies: [0] }, 4)).toBe('Copy 1')
    expect(targetSummary({ ...of, copies: [0, 1, 2, 3, 4, 5] }, 9)).toBe('Copies 1–6')
    expect(targetSummary({ ...of, copies: [0, 1, 3, 4, 5, 8] }, 9)).toBe('Copies 1, 2, 4–6, 9')
    expect(targetSummary({ ...of, copies: [0, 2, 4, 6, 8] }, 9)).toBe('5 copies')
    expect(targetSummary({ ...of, copies: [], original: true }, 4)).toBe('Original')
    expect(targetSummary({ ...of, copies: [7] }, 4)).toBe('Nothing chosen')
  })
})

describe('Recolour: Graded, in its panel', () => {
  // Nothing in the look's colour modules: none on, or on with nothing set.
  const bare: BlendParams = {
    ...DEFAULT_BLEND_PARAMS,
    modules: { ...DEFAULT_BLEND_PARAMS.modules, colour: false, stock: false, pop: false, split: false },
    effects: { ...DEFAULT_BLEND_PARAMS.effects, mono: { ...DEFAULT_BLEND_PARAMS.effects.mono, enabled: false } },
  }

  it('is idle while Colour, Film stock, Colour pop, Split tone and Black & white do nothing', () => {
    expect(gradedIdle(bare)).toBe('Colour is off')
    // Colour switched on with nothing in it is still nothing to grade with.
    const empty = { ...bare, modules: { ...bare.modules, colour: true }, effects: { ...bare.effects, grade: { ...bare.effects.grade, mapAmount: 0, vibrance: 0, warmth: 0, tint: 0, blobs: [], picks: [] } } }
    expect(gradedIdle(empty)).toBe('Colour is off')
    // A palette map on: something to grade with.
    expect(gradedIdle({ ...empty, effects: { ...empty.effects, grade: { ...empty.effects.grade, mapAmount: 0.9 } } })).toBe(false)
    // Black & white alone is enough.
    expect(gradedIdle({ ...bare, effects: { ...bare.effects, mono: { ...bare.effects.mono, enabled: true, amount: 1 } } })).toBe(false)
  })
})
