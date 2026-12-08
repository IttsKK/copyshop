import { describe, expect, it } from 'vitest'
import { samplePath } from './streaks'

/** The turn per unit length at each inner sample. */
function bends(c: { x: number; y: number }[]): number[] {
  const out: number[] = []
  for (let i = 1; i < c.length - 1; i++) {
    const h1 = Math.atan2(c[i].y - c[i - 1].y, c[i].x - c[i - 1].x)
    const h2 = Math.atan2(c[i + 1].y - c[i].y, c[i + 1].x - c[i].x)
    const d = ((h2 - h1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    out.push(d / Math.hypot(c[i + 1].x - c[i - 1].x, c[i + 1].y - c[i - 1].y) * 2)
  }
  return out
}

describe('samplePath', () => {
  // A streak's path on a portrait photo (Dec 8): up from lower left, over to the right, back left.
  const pts = [
    { x: 0.92, y: 3.186 },
    { x: 1.506, y: 2.154 },
    { x: 1.272, y: 1.378 },
  ]
  // As many samples as a streak follows (STREAK_PATH_SAMPLES).
  const c = samplePath(pts, 64)
  const k = bends(c)

  it('passes through every point, evenly spaced', () => {
    expect(c[0]).toEqual(pts[0])
    expect(Math.hypot(c[63].x - pts[2].x, c[63].y - pts[2].y)).toBeLessThan(1e-9)
    const steps = c.slice(1).map((p, i) => Math.hypot(p.x - c[i].x, p.y - c[i].y))
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.02)
    expect(c.some((p) => Math.hypot(p.x - pts[1].x, p.y - pts[1].y) < 0.02)).toBe(true)
  })

  it('bends one way only, with no turn back before an end', () => {
    expect(k.every((v) => v <= 1e-6)).toBe(true)
  })

  it('bends smoothly, with no burst at a point', () => {
    for (let i = 1; i < k.length; i++) expect(Math.abs(k[i] - k[i - 1])).toBeLessThan(0.12)
  })

  it('draws two points as a straight line', () => {
    const line = samplePath([{ x: 0, y: 0 }, { x: 2, y: 1 }], 5)
    expect(line.every((p) => Math.abs(p.y - p.x / 2) < 1e-9)).toBe(true)
  })

  it('keeps a doubled point from breaking the curve', () => {
    const out = samplePath([pts[0], pts[1], pts[1], pts[2]], 50)
    expect(out.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  })
})
