import { describe, expect, it } from 'vitest'
import { outlineWidths, pathFlow, samplePath, streakCoords, streakPos, STREAK_PATH_SAMPLES, SWEPT_PATH_SAMPLES } from './streaks'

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

describe('a swept path', () => {
  // A trail up a seawall on a portrait photo (Dec 13), short-side units: up
  // from the bottom edge, zigzagging at the top; its outline a strip at the bottom.
  const asp = 2560 / 1915
  const at = (x: number, y: number) => ({ x, y: y * asp })
  const path = [
    at(0.537, 1.028), at(0.596, 0.904), at(0.544, 0.688), at(0.629, 0.474), at(0.554, 0.398),
    at(0.451, 0.32), at(0.501, 0.244), at(0.429, 0.181), at(0.443, 0.12), at(0.383, 0.086),
  ]
  const outline = [at(0.443, 0.99), at(0.642, 0.993), at(0.633, 0.963), at(0.439, 0.967)]
  const turns = (row: { x: number; y: number }[]) =>
    row.slice(1, -1).map((p, i) => {
      const a = row[i]
      const b = row[i + 2]
      return Math.abs(Math.atan2((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x), (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)))
    })

  it('is followed in fine samples, so its tight bends have no corners', () => {
    const flow = pathFlow(path, outline)!
    expect(flow.sweep).not.toBeNull()
    expect(flow.rows[0][0].length).toBe(SWEPT_PATH_SAMPLES)
    // At 64 samples the tightest bend turned over 40° from one sample to the next.
    expect(Math.max(...turns(flow.rows[0][0])) * 180 / Math.PI).toBeLessThan(12)
    // Every sample still heads the sweep's way, as the shader's search needs.
    const d = flow.sweep!
    const row = flow.rows[0][0]
    expect(row.every((p, k) => k === 0 || (p.x - row[k - 1].x) * d.x + (p.y - row[k - 1].y) * d.y > 0)).toBe(true)
  })

  it('keeps the samples asked for, and a path that is not swept keeps its own', () => {
    expect(pathFlow(path, outline, 1, true, 32)!.rows[0][0].length).toBe(32)
    expect(pathFlow(path, outline, 1, false)!.rows[0][0].length).toBe(STREAK_PATH_SAMPLES)
  })
})

describe('outlineWidths (Narrow with the outline)', () => {
  // A road from the bottom up, 0.2 wide at the bottom and 0.05 at the top.
  const outline = [
    { x: 0.4, y: 1 },
    { x: 0.6, y: 1 },
    { x: 0.525, y: 0 },
    { x: 0.475, y: 0 },
  ]
  const path = Array.from({ length: 64 }, (_, k) => ({ x: 0.5, y: 0.98 - (0.96 * k) / 63 }))
  it('narrows as the outline does, a share of the start', () => {
    const w = outlineWidths(path, outline)!
    expect(w[0]).toBeCloseTo(1, 1)
    expect(w[63]).toBeLessThan(0.45)
    expect(w[63]).toBeGreaterThan(0.2)
    for (let k = 1; k < 64; k++) expect(w[k]).toBeLessThanOrEqual(w[k - 1] + 1e-9)
  })
  it('keeps a path’s lines found where drawn, narrowed', () => {
    const flow = pathFlow(path, outline, 1, true, undefined, true)!
    expect(flow.sweep).toBeNull()
    expect(flow.narrow).toBeTruthy()
    for (const [s, t] of [[0.1, 0.05], [0.6, -0.03]]) {
      const back = streakCoords(streakPos(s, t, { x: 1, y: 0 }, flow), { x: 1, y: 0 }, flow)
      expect(back.s).toBeCloseTo(s, 4)
      expect(back.t).toBeCloseTo(t, 4)
    }
  })
  it('is none when the outline is not round the path', () => {
    expect(outlineWidths(path, [{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 0.1, y: 0.1 }])).toBeNull()
  })
})
