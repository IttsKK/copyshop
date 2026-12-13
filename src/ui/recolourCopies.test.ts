import { describe, expect, it } from 'vitest'
import { targetSummary, toggledTarget } from './modules/RecolourModule'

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
