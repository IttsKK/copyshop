import { describe, expect, it } from 'vitest'
import { colourOf, fillPieces, gapCount, regionOf, splitPiece, splitRegion } from './collageGaps'

describe('collage gap names', () => {
  it('counts gaps in words', () => {
    expect(gapCount(1)).toBe('1 gap')
    expect(gapCount(3)).toBe('3 gaps')
  })

  it('gives each number its own colour, wrapping round', () => {
    expect(colourOf(1)).not.toEqual(colourOf(2))
    expect(colourOf(9)).toEqual(colourOf(1))
  })

  it('numbers Fill gaps pieces as the pieces list will', () => {
    const cells = [
      { x: 0.1, y: 0.1, group: 1 },
      { x: 0.5, y: 0.5, group: 2 },
      { x: 0.9, y: 0.1, group: 1, image: 'img_a' },
    ]
    // A piece placed by hand first, then the two Fill gaps made (in their own order).
    const pieces = [{ seeds: [{ x: 0.3, y: 0.9 }] }, { seeds: [{ x: 0.5, y: 0.5 }] }, { seeds: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }] }]
    const out = fillPieces(cells, pieces)
    expect(out.map((p) => p.number)).toEqual([2, 3])
    expect(out[0]).toMatchObject({ region: 2, cells: [1], piece: 1, image: '' })
    expect(out[1]).toMatchObject({ region: 1, cells: [0, 2], piece: 2, image: 'img_a' })
  })

  it('numbers regions with no piece yet after all the pieces', () => {
    const cells = [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }]
    const out = fillPieces(cells, [{ seeds: [{ x: 0.9, y: 0.9 }] }])
    expect(out.map((p) => [p.region, p.number, p.piece])).toEqual([
      [regionOf(cells[0], 0), 2, -1],
      [regionOf(cells[1], 1), 3, -1],
    ])
  })

  it('splits a region into a piece for each gap, keeping its image', () => {
    const cells = [
      { x: 0.1, y: 0.1, group: 4, image: 'img_a' },
      { x: 0.5, y: 0.5, group: 2 },
      { x: 0.9, y: 0.1, group: 4, image: 'img_a' },
    ]
    const out = splitRegion(cells, 4)
    expect(out.map((c) => c.group)).toEqual([5, 2, 6])
    expect(out[0].image).toBe('img_a')
    expect(out[2].image).toBe('img_a')
    expect(fillPieces(out, []).length).toBe(3)
  })

  it('splits a piece into one per gap, the first keeping its id', () => {
    let n = 0
    const p = { id: 'piece_a', seeds: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }], warmth: 0.3 }
    const out = splitPiece(p, () => `new_${++n}`)
    expect(out.map((q) => q.id)).toEqual(['piece_a', 'new_1'])
    expect(out.map((q) => q.seeds.length)).toEqual([1, 1])
    expect(out[1].warmth).toBe(0.3)
  })
})
