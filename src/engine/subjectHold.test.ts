import { describe, expect, it } from 'vitest'
import { subjectFadeIn, subjectUnder } from './GrainEngine'
import { DEFAULT_MASK, type MaskShape } from './types'

const subject: MaskShape = { ...DEFAULT_MASK, id: 's', name: 'Subject', outline: [], owner: 'streak' }
const trail = { subject: { mask: 's', inset: 0.008 }, mode: 'trail' as const, maskIds: ['s'], maskMode: 'exclude' as const }

describe("a trail's subject held in front", () => {
  it('held hard: the trail starts a hair under it, as before', () => {
    expect(subjectUnder(trail, [subject])).toBe(0.004)
    expect(subjectFadeIn(trail, [subject])).toBeNull()
  })

  it('feathered across or inside its edge: the trail runs on under it as far as the feather shows it', () => {
    expect(subjectUnder(trail, [{ ...subject, feather: 0.2, featherAt: 'centre' }])).toBeCloseTo(0.004 + 0.008 + 0.1)
    expect(subjectUnder(trail, [{ ...subject, feather: 0.2, featherAt: 'inside' }])).toBeCloseTo(0.004 + 0.008 + 0.2)
    // Keyed all through: anywhere in it.
    expect(subjectUnder(trail, [{ ...subject, key: 'darker', keyAt: 'all' }])).toBeGreaterThan(1)
  })

  it('feathered Outside: held hard, its bars eased in over the Reach by the Fade', () => {
    const out = { ...subject, feather: 0.2, featherAt: 'outside' as const }
    expect(subjectUnder(trail, [out])).toBe(0.004)
    expect(subjectFadeIn(trail, [out])).toEqual({ mask: 's', reach: 0.2, amount: 1 })
    expect(subjectFadeIn(trail, [{ ...out, fade: 0.3 }])).toEqual({ mask: 's', reach: 0.2, amount: 0.3 })
    // Not held off by it, or not a trail: nothing.
    expect(subjectFadeIn({ ...trail, maskIds: [] }, [out])).toBeNull()
    expect(subjectFadeIn({ ...trail, mode: 'fill' }, [out])).toBeNull()
  })
})
