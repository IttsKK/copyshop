import { describe, expect, it } from 'vitest'
import { heldOffByStreaks, outlineRuns, streakCleanMasks } from './maskShapes'
import { DEFAULT_MASK, type MaskShape, type StreakShape } from './types'

describe('an outline of several parts, drawn', () => {
  it('leaves out the bridges between its rings', () => {
    const a = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]
    const b = [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }]
    const c = [{ x: 9, y: 0 }, { x: 9, y: 1 }, { x: 8, y: 1 }]
    // As ml/trace.ts joins them: each ring closed on its start, then back along the bridges.
    const joined = [...a, a[0], ...b, b[0], ...c, c[0], b[0]]
    const { runs, closed } = outlineRuns(joined)
    expect(closed).toBe(false)
    expect(runs).toEqual([
      [...a, a[0]],
      [...b, b[0]],
      [...c, c[0]],
    ])
  })
  it('one ring is drawn as it was', () => {
    const a = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]
    expect(outlineRuns(a)).toEqual({ runs: [a], closed: true })
  })
})

describe("a streak's own masks with Clean edges", () => {
  const mask = (id: string, more: Partial<MaskShape> = {}): MaskShape => ({ ...DEFAULT_MASK, id, name: id, outline: [], key: 'darker', cleanEdges: 1, ...more })
  const streak = (maskIds: string[], more: Partial<StreakShape> = {}) => ({ mode: 'trail', maskMode: 'exclude', maskIds, ...more }) as StreakShape
  const masks = [mask('a'), mask('b'), mask('c', { key: 'off' }), mask('d', { cleanEdges: 0 })]

  it('clean where every streak keeps off the mask', () => {
    expect([...streakCleanMasks([streak(['a', 'b', 'c', 'd'])], masks)]).toEqual(['a', 'b'])
    expect([...streakCleanMasks([streak(['a']), streak(['a', 'b'])], masks)]).toEqual(['a'])
  })

  it('not where another streak runs over it, or the streak keeps only to it', () => {
    expect(heldOffByStreaks([streak(['a']), streak([])], 'a')).toBe(false)
    expect(heldOffByStreaks([streak(['a'], { maskMode: 'only' })], 'a')).toBe(false)
    // A streak only used as a mask draws nothing: it doesn't count.
    expect(heldOffByStreaks([streak(['a']), streak([], { mode: 'mask' })], 'a')).toBe(true)
  })
})
