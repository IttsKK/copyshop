import { describe, expect, it } from 'vitest'
import { lightRepeats } from './lighting'
import type { EffectParams, MaskShape } from './types'

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]
const mask = (id: string, outline: { x: number; y: number }[]) => ({ id, name: id, outline }) as unknown as MaskShape
const fx = {
  masks: [mask('tower', box(0.2, 0.3, 0.7, 1)), mask('top', box(0.3, 0.3, 0.6, 0.5)), mask('car', box(0.8, 0.8, 0.95, 0.95))],
  repeat: {
    items: [
      { id: 'r1', source: 'top', enabled: true },
      { id: 'r2', source: 'car', enabled: true },
    ],
  },
} as unknown as Pick<EffectParams, 'masks' | 'repeat'>

describe('lightRepeats', () => {
  it('joins, unchosen, the Repeats whose piece overlaps the subject, each its part', () => {
    expect(lightRepeats({ mask: 'tower' }, fx)).toEqual([{ id: 'r1', whole: false }])
  })
  it('joins those chosen whole, overlapping or not, and none when none are chosen', () => {
    expect(lightRepeats({ mask: 'tower', withRepeats: ['r2'] }, fx)).toEqual([{ id: 'r2', whole: true }])
    expect(lightRepeats({ mask: 'tower', withRepeats: [] }, fx)).toEqual([])
  })
  it("keeps a light behind a Repeat's piece with that Repeat's copies, chosen or not", () => {
    expect(lightRepeats({ mask: 'top' }, fx)).toEqual([{ id: 'r1', whole: true }])
    expect(lightRepeats({ mask: 'top', withRepeats: ['r2'] }, fx)).toEqual([
      { id: 'r1', whole: true },
      { id: 'r2', whole: true },
    ])
  })
  it('leaves out Repeats gone from the list', () => {
    expect(lightRepeats({ mask: 'tower', withRepeats: ['gone'] }, fx)).toEqual([])
  })
})
