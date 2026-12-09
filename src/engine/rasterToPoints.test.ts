import { describe, expect, it } from 'vitest'
import { encodeRaster, rasterToPoints } from './maskRaster'

const raster = (w: number, h: number, on: (x: number, y: number) => boolean, extra: object = {}) => {
  const g = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = on(x, y) ? 1 : 0
  return { w, h, runs: encodeRaster(g, w, h), x: 0, y: 0, width: 1, height: 1, ...extra }
}
/** Whether a point is inside a polygon (even-odd). */
const inPoly = (p: { x: number; y: number }, poly: { x: number; y: number }[]) => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (poly[i].y > p.y !== poly[j].y > p.y && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c
  return c
}

describe('a selection made into points', () => {
  it('a square becomes its four corners', () => {
    const got = rasterToPoints(raster(100, 100, (x, y) => x >= 20 && x < 60 && y >= 30 && y < 80))!
    expect(got.points.length).toBe(4)
    const xs = got.points.map((p) => p.x).sort()
    const ys = got.points.map((p) => p.y).sort()
    expect(xs[0]).toBeCloseTo(0.2)
    expect(xs[3]).toBeCloseTo(0.6)
    expect(ys[0]).toBeCloseTo(0.3)
    expect(ys[3]).toBeCloseTo(0.8)
    expect(got.pieces).toBe(0)
    expect(got.holes).toBe(false)
  })
  it('a disc keeps its shape in few enough points to move by hand', () => {
    const got = rasterToPoints(raster(400, 400, (x, y) => (x - 200) ** 2 + (y - 180) ** 2 < 120 ** 2), 80)!
    expect(got.points.length).toBeLessThanOrEqual(80)
    expect(got.points.length).toBeGreaterThan(12)
    expect(inPoly({ x: 0.5, y: 0.45 }, got.points)).toBe(true)
    expect(inPoly({ x: 0.5 + 0.28, y: 0.45 }, got.points)).toBe(true)
    expect(inPoly({ x: 0.5 + 0.32, y: 0.45 }, got.points)).toBe(false)
    for (const p of got.points) expect(Math.abs(Math.hypot(p.x - 0.5, p.y - 0.45) - 0.3)).toBeLessThan(0.01)
  })
  it('keeps the largest piece, and says how many others and whether there were holes', () => {
    const got = rasterToPoints(raster(100, 100, (x, y) => (x >= 10 && x < 70 && y >= 10 && y < 70 && !(x >= 30 && x < 40 && y >= 30 && y < 40)) || (x >= 80 && x < 95 && y >= 80 && y < 95)))!
    expect(got.pieces).toBe(1)
    expect(got.holes).toBe(true)
    expect(inPoly({ x: 0.2, y: 0.2 }, got.points)).toBe(true)
    expect(inPoly({ x: 0.87, y: 0.87 }, got.points)).toBe(false)
  })
  it('in the frame the selection sits in, with what was painted counted', () => {
    const w = 50
    const out = new Uint8Array(w * w)
    for (let y = 0; y < w; y++) for (let x = 25; x < w; x++) out[y * w + x] = 1
    const got = rasterToPoints(raster(w, w, (x, y) => x >= 5 && x < 45 && y >= 5 && y < 45, { x: 0.5, y: 0.25, width: 0.5, height: 0.5, paintOut: encodeRaster(out, w, w) }))!
    const xs = got.points.map((p) => p.x)
    expect(Math.min(...xs)).toBeCloseTo(0.5 + 0.05)
    expect(Math.max(...xs)).toBeCloseTo(0.5 + 0.25)
  })
  it('a smooth curve takes few points and stays within a cell of the edge', () => {
    const got = rasterToPoints(raster(400, 400, (x, y) => (x - 200) ** 2 + (y - 180) ** 2 < 120 ** 2))!
    expect(got.points.length).toBeLessThan(60)
    // Each point, and each edge's middle, within a cell (1/400) of the circle's edge.
    const pts = got.points
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      // (The disc is of whole cells, so its centre is half a cell on from 200, 180.)
      for (const p of [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]) expect(Math.abs(Math.hypot(p.x * 400 - 200.5, p.y * 400 - 180.5) - 120)).toBeLessThan(1)
    }
  })
  it('keeps a thin pole a cell or two across, and its tip', () => {
    // A disc with a pole two cells wide sticking out of it, 80 cells long (a ski pole, a ski).
    const got = rasterToPoints(raster(300, 300, (x, y) => (x - 100) ** 2 + (y - 150) ** 2 < 40 ** 2 || (x >= 130 && x < 220 && y >= 149 && y < 151)))!
    const at = (x: number, y: number) => inPoly({ x: (x + 0.5) / 300, y: (y + 0.5) / 300 }, got.points)
    for (const x of [150, 180, 210, 219]) expect(at(x, 149) && at(x, 150)).toBe(true)
    expect(at(222, 150)).toBe(false)
    expect(at(180, 147)).toBe(false)
  })
  it("keeps a letter's square corners as single points", () => {
    // An L: its six corners, exactly, and no more points.
    const got = rasterToPoints(raster(100, 100, (x, y) => x >= 20 && x < 70 && y >= 20 && y < 80 && !(x >= 35 && y < 65)))!
    expect(got.points.length).toBe(6)
    const has = (x: number, y: number) => got.points.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)
    for (const [x, y] of [[0.2, 0.2], [0.35, 0.2], [0.35, 0.65], [0.7, 0.65], [0.7, 0.8], [0.2, 0.8]]) expect(has(x, y)).toBe(true)
  })
  it('a detailed edge (a tree) is held to the most points it may have, the tolerance let out to fit', () => {
    const got = rasterToPoints(raster(400, 400, (x, y) => (x - 200) ** 2 + (y - 200) ** 2 < (100 + 8 * Math.sin(Math.atan2(y - 200, x - 200) * 90)) ** 2), 50)!
    expect(got.points.length).toBeLessThanOrEqual(50)
    expect(inPoly({ x: 0.5, y: 0.5 }, got.points)).toBe(true)
  })
  it('nothing selected: nothing', () => {
    expect(rasterToPoints(raster(10, 10, () => false))).toBeNull()
  })
})
