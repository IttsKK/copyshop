import { describe, expect, it } from 'vitest'
import { carryColourLine, CURVE_POINTS_MAX, CURVE_WIDTH_MIN, curveHalf, curveOutlineStale, curveStrip, LANE_GAP, LANE_GAP_MAX, LANES_MAX, lanesPacked, thinCurve, withCurveOutline } from './curveStreak'
import { pathFlow, streakCoords, streakPos } from './streaks'
import { defaultColourLine, streakCoordsOf } from './colourLine'
import { STREAK_DEFAULTS, type StreakShape } from './types'
import { PRESET_SCHEMA_VERSION, parsePreset } from '../storage/presets'

const bow = [
  { x: 0.2, y: 0.8 },
  { x: 0.4, y: 0.5 },
  { x: 0.7, y: 0.4 },
  { x: 0.9, y: 0.1 },
]

describe('curveStrip', () => {
  const half = 0.05
  const strip = curveStrip(bow, half)!

  it('is a closed strip along the curve, half either side', () => {
    expect(strip.length).toBeGreaterThan(60)
    // Read as the engine reads it, with the strip as the outline: every point is half off the curve.
    const flow = pathFlow(bow, strip, 1, false)!
    expect(flow.sweep).toBeNull()
    for (const p of strip) expect(Math.abs(Math.abs(streakCoords(p, { x: 1, y: 0 }, flow).t) - half)).toBeLessThan(0.004)
    // And it runs the curve's whole length.
    const s = strip.map((p) => streakCoords(p, { x: 1, y: 0 }, flow).s)
    const length = (flow.rows[0][0].length - 1) * flow.ds
    expect(Math.min(...s)).toBeLessThan(0.002)
    expect(Math.max(...s)).toBeGreaterThan(length - 0.002)
  })

  it('starts straight across the curve at its first point', () => {
    const first = strip[0]
    const last = strip[strip.length - 1]
    const mid = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }
    expect(Math.hypot(mid.x - bow[0].x, mid.y - bow[0].y)).toBeLessThan(0.003)
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeCloseTo(2 * half, 3)
  })

  it('has none for a curve too short or no width', () => {
    expect(curveStrip([bow[0]], half)).toBeNull()
    expect(curveStrip(bow, 0)).toBeNull()
  })
})

describe('a streak drawn from its curve alone', () => {
  const id = (p: { x: number; y: number }) => p
  const shape: StreakShape = { ...STREAK_DEFAULTS, mode: 'fill', seed: 1, outline: [], path: bow, pathWidth: 0.03, curveOnly: true }

  it('gets its outline from its curve, a bar wider than Width either side', () => {
    expect(curveHalf(shape)).toBeCloseTo(0.03 + shape.band, 9)
    expect(curveHalf({ pathWidth: 0, band: 0.01 })).toBeCloseTo(CURVE_WIDTH_MIN + 0.01, 9)
    const made = withCurveOutline(shape, id, id)
    expect(made.outline).toEqual(curveStrip(bow, curveHalf(shape)))
  })

  it('leaves every other streak as it was', () => {
    const drawn: StreakShape = { ...shape, curveOnly: undefined, outline: bow.slice(0, 3) }
    expect(withCurveOutline(drawn, id, id)).toBe(drawn)
  })

  it('makes its strip again only when its curve, Width, bars or easing change', () => {
    const made = withCurveOutline(shape, id, id)
    expect(curveOutlineStale(made, { ...made, opacity: 0.5 })).toBe(false)
    expect(curveOutlineStale(made, { ...made, pathWidth: 0.04 })).toBe(true)
    expect(curveOutlineStale(made, { ...made, band: 0.02 })).toBe(true)
    expect(curveOutlineStale(made, { ...made, path: bow.slice(1) })).toBe(true)
    expect(curveOutlineStale(undefined, made)).toBe(true)
    expect(curveOutlineStale(made, { ...made, curveOnly: undefined })).toBe(false)
  })

  it('carries its sample line along as Width changes and the curve moves', () => {
    const made = withCurveOutline(shape, id, id)
    const line = defaultColourLine(made.outline, streakCoordsOf(made, id), false)
    const withLine = { ...made, colourLine: line }
    const across = (sh: StreakShape) => sh.colourLine!.map((p) => streakCoordsOf(sh, id)(p).t)
    // Twice the strip: the line twice as far across, still at the start.
    const wide = carryColourLine(withLine, withCurveOutline({ ...withLine, pathWidth: 0.03 * 2 + shape.band }, id, id), id, id)
    across(withLine).forEach((t, k) => expect(across(wide)[k]).toBeCloseTo(t * 2, 3))
    wide.colourLine!.forEach((p) => expect(Math.abs(streakCoordsOf(wide, id)(p).s)).toBeLessThan(0.01))
    // The first point moved: the line goes with the curve's start.
    const moved = [{ x: 0.25, y: 0.85 }, ...bow.slice(1)]
    const bent = carryColourLine(withLine, withCurveOutline({ ...withLine, path: moved }, id, id), id, id)
    const mid = bent.colourLine!.reduce((m, p, _, a) => ({ x: m.x + p.x / a.length, y: m.y + p.y / a.length }), { x: 0, y: 0 })
    expect(Math.hypot(mid.x - 0.25, mid.y - 0.85)).toBeLessThan(0.01)
    // No line: none made.
    expect(carryColourLine(made, withCurveOutline({ ...made, pathWidth: 0.05 }, id, id), id, id).colourLine).toBeFalsy()
  })

  it('keeps a long freehand curve whole, thinned', () => {
    const long = Array.from({ length: 200 }, (_, k) => ({ x: k / 199, y: 0.5 }))
    const thin = thinCurve(long)
    expect(thin.length).toBe(CURVE_POINTS_MAX)
    expect(thin[0]).toBe(long[0])
    expect(thin[thin.length - 1]).toBe(long[199])
    expect(thinCurve(bow)).toBe(bow)
  })
})

describe('reading a streak drawn from its curve alone', () => {
  const read = (shape: Record<string, unknown>) =>
    parsePreset({
      schemaVersion: PRESET_SCHEMA_VERSION,
      name: 'x',
      grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
      blend: { effects: { masks: [], streaks: { enabled: true, shapes: [{ mode: 'fill', outline: bow.slice(0, 3), ...shape }] } } },
      output: {},
    }).blend.effects.streaks.shapes[0]
  const long = Array.from({ length: 40 }, (_, k) => ({ x: k / 39, y: 0.5 }))

  it('keeps it, with up to its own number of points', () => {
    const sh = read({ path: long, curveOnly: true })
    expect(sh.curveOnly).toBe(true)
    expect(sh.path).toHaveLength(40)
  })

  it('reads edits from before as they were: no curve alone, paths cut to 16', () => {
    const sh = read({ path: long })
    expect('curveOnly' in sh).toBe(false)
    expect(sh.path).toHaveLength(16)
    expect('curveOnly' in read({})).toBe(false)
  })

  it('drops it without a curve', () => {
    expect('curveOnly' in read({ curveOnly: true })).toBe(false)
    expect('curveOnly' in read({ curveOnly: 'yes', path: long })).toBe(false)
  })
})

describe('a curve narrowing toward its end (pathEnd)', () => {
  const path = [
    { x: 0.5, y: 1 },
    { x: 0.45, y: 0.7 },
    { x: 0.55, y: 0.4 },
    { x: 0.5, y: 0.1 },
  ]
  it('its strip is end as wide at the far end as at the start', () => {
    const strip = curveStrip(path, 0.05, 1, 0.25)!
    const n = strip.length / 2
    const across = (k: number) => Math.hypot(strip[k].x - strip[2 * n - 1 - k].x, strip[k].y - strip[2 * n - 1 - k].y)
    expect(across(0)).toBeCloseTo(0.1, 3)
    expect(across(n - 1)).toBeCloseTo(0.025, 3)
  })
  it('its lines are found again where they are drawn', () => {
    const flow = pathFlow(path, curveStrip(path, 0.05)!, 1, false, undefined, 0.3)!
    for (const [s, t] of [[0.1, 0.03], [0.5, -0.04], [0.85, 0.02]]) {
      const p = streakPos(s, t, { x: 1, y: 0 }, flow)
      const back = streakCoords(p, { x: 1, y: 0 }, flow)
      expect(back.s).toBeCloseTo(s, 4)
      expect(back.t).toBeCloseTo(t, 4)
    }
  })
})

describe('lanesPacked', () => {
  it('is 0 unsplit, else strips plus their gap, held to the limits', () => {
    expect(lanesPacked({ curveOnly: true })).toBe(0)
    expect(lanesPacked({ curveOnly: true, lanes: 1 })).toBe(0)
    expect(lanesPacked({ lanes: 3 })).toBe(0)
    expect(lanesPacked({ curveOnly: true, lanes: 3 })).toBeCloseTo(3 + LANE_GAP)
    expect(lanesPacked({ curveOnly: true, lanes: 20, laneGap: 2 })).toBeCloseTo(LANES_MAX + LANE_GAP_MAX)
  })
})
