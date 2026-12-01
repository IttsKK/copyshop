import { describe, expect, it } from 'vitest'
import { withGlassShapes } from './resolve'
import { DEFAULT_EFFECTS, DEFAULT_GLASS, DEFAULT_MASK, type EffectParams } from './types'

const mask = (id: string, owner?: 'glass') => ({ ...DEFAULT_MASK, id, name: id, outline: [], ...(owner ? { owner } : {}) })
const fx = (patch: Partial<EffectParams>): EffectParams => ({ ...DEFAULT_EFFECTS, ...patch })

describe('Glass’s own shapes', () => {
  it('a drawn area is where the glass is', () => {
    const out = withGlassShapes(fx({ masks: [mask('a', 'glass')], glass: { ...DEFAULT_GLASS, area: 'a' } }))
    expect(out.glass).toEqual({ ids: ['a'], mode: 'only' })
  })
  it('a subject in front is left out, with what the Mask row leaves out', () => {
    const out = withGlassShapes(fx({ masks: [mask('f', 'glass'), mask('m')], glass: { ...DEFAULT_GLASS, front: 'f' }, maskUse: { glass: { ids: ['m'], mode: 'exclude' } } }))
    expect(out.glass).toEqual({ ids: ['m', 'f'], mode: 'exclude' })
  })
  it('with no Mask row, the subject alone is left out', () => {
    const out = withGlassShapes(fx({ masks: [mask('f', 'glass')], glass: { ...DEFAULT_GLASS, front: 'f' } }))
    expect(out.glass).toEqual({ ids: ['f'], mode: 'exclude' })
  })
  it('a shape whose mask is gone changes nothing', () => {
    const use = { glass: { ids: ['m'], mode: 'only' as const } }
    expect(withGlassShapes(fx({ masks: [mask('m')], glass: { ...DEFAULT_GLASS, area: 'gone' }, maskUse: use }))).toBe(use)
  })
})
