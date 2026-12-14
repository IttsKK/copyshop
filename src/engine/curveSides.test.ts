import { describe, expect, it } from 'vitest'
import { findSides, SIDE_SAMPLES } from './curveSides'
import { followSides } from './curveStreak'
import { STREAK_DEFAULTS, type StreakShape } from './types'

/** Grass with a grey road down it, narrowing from 60 px wide at the bottom to 20 at the top, a white line down its middle. */
function road(w = 200, h = 300) {
  const rgb = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) {
    const half = 10 + (20 * y) / (h - 1)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      const on = Math.abs(x - 100) <= half
      const line = Math.abs(x - 100) <= 1
      const c = line ? [0.95, 0.95, 0.95] : on ? [0.35, 0.35, 0.36] : [0.2, 0.45, 0.15]
      rgb.set(c, i)
    }
  }
  return { rgb, width: w, height: h }
}

describe('findSides', () => {
  it('finds a road’s edges either side of a curve down it, past the line painted on it', () => {
    const got = findSides(road(), [{ x: 104, y: 295 }, { x: 98, y: 150 }, { x: 101, y: 5 }], 60)!
    expect(got).not.toBeNull()
    expect(got.left.length).toBe(SIDE_SAMPLES)
    for (const k of [10, 48, 85]) {
      const { p, t } = got.points[k]
      const half = 10 + (20 * p.y) / 299
      const rx = p.x - t.y * got.right[k]
      const lx = p.x + t.y * got.left[k]
      expect(Math.abs(Math.max(rx, lx) - (100 + half))).toBeLessThan(4)
      expect(Math.abs(Math.min(rx, lx) - (100 - half))).toBeLessThan(4)
    }
  })
  it('finds nothing where nothing is', () => {
    const w = 100
    const h = 100
    const flat = { rgb: new Float32Array(w * h * 3).fill(0.5), width: w, height: h }
    expect(findSides(flat, [{ x: 50, y: 90 }, { x: 50, y: 10 }], 30)).toBeNull()
  })
})

describe('followSides', () => {
  const id = (p: { x: number; y: number }) => p
  const sides = {
    left: Array.from({ length: 10 }, (_, k) => ({ x: 0.4 + k * 0.01, y: 1 - k * 0.1 })),
    right: Array.from({ length: 10 }, (_, k) => ({ x: 0.6 - k * 0.01, y: 1 - k * 0.1 })),
    drawn: [{ x: 0.5, y: 1 }, { x: 0.5, y: 0.1 }],
  }
  const base: StreakShape = { ...STREAK_DEFAULTS, curveOnly: true, band: 0.01, outline: [], path: sides.drawn, sides } as unknown as StreakShape
  it('runs down the middle, as wide as the thing, narrowing as it does', () => {
    const got = followSides(base, id, id)
    expect(got.path![0].x).toBeCloseTo(0.5, 5)
    expect(got.pathWidth).toBeGreaterThan(0.05)
    expect(got.pathWidths![0]).toBeGreaterThan(0.9)
    expect(got.pathWidths![got.pathWidths!.length - 1] / got.pathWidths![0]).toBeCloseTo(0.02 / 0.2, 2)
  })
  it('always has a bar, however thin the thing is where it starts', () => {
    const thin = { ...sides, right: sides.left.map((p, k) => ({ x: p.x + (k === 0 ? 0.001 : 0.004), y: p.y })) }
    const got = followSides({ ...base, sides: thin, band: 0.0135 }, id, id)
    expect(got.pathWidth).toBeGreaterThanOrEqual(0.0135 / 2)
  })
  it('moved a width to the side, keeps the thing’s narrowing there', () => {
    const got = followSides({ ...base, across: 1 }, id, id)
    expect(got.path![0].x).toBeCloseTo(0.7, 5)
    expect(got.path![got.path!.length - 1].x).toBeCloseTo(0.49 + 1.5 * 0.02, 5)
  })
})
