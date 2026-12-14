/**
 * A streak drawn from its curve alone (StreakShape.curveOnly): no outline is
 * drawn for it. Its outline is made here, a strip along the curve a bar
 * wider than Width either side, and kept in the shape like any other, so the
 * engine reads it as it reads a drawn one. The strip's sides are two of the
 * streak's own lines, so the bars run its whole length, and their colours
 * are read where the lines enter it: straight across the curve's start (or
 * along its sample line). Its lines are never swept: each is the curve
 * moved out along its normal, so every bar is as wide all the way along —
 * or, with an end (pathEnd), narrower toward its far end as the ground
 * narrows going away.
 */
import { streakCoordsOf } from './colourLine'
import { pathFlow, streakPos } from './streaks'
import type { StreakShape } from './types'

type Pt = { x: number; y: number }

/** Width either side of the curve a new one starts with, short-side units (pathWidth). */
export const CURVE_WIDTH = 0.04
/** The least Width either side: a curve drawn alone has no outline to go out to (pathWidth 0). */
export const CURVE_WIDTH_MIN = 0.005
/** The widest Width either side, short-side units. */
export const CURVE_WIDTH_MAX = 0.5
/** The most strips a curve drawn alone splits into (lanes). */
export const LANES_MAX = 8
/** The gap between strips a split starts with, and the least and most (laneGap). */
export const LANE_GAP = 0.35
export const LANE_GAP_MIN = 0.05
export const LANE_GAP_MAX = 0.85
/** The split, as the shader has it: strips and their gap in one number (uStreakMirror.w); 0 for none. */
export const lanesPacked = (shape: Pick<StreakShape, 'curveOnly' | 'lanes' | 'laneGap'>): number => {
  const n = Math.round(shape.lanes ?? 1)
  if (!shape.curveOnly || n < 2) return 0
  return Math.min(n, LANES_MAX) + Math.min(Math.max(shape.laneGap ?? LANE_GAP, LANE_GAP_MIN), LANE_GAP_MAX)
}
/** The most points a curve drawn alone keeps (others' paths keep 16). */
export const CURVE_POINTS_MAX = 64
/** Points along each side of the strip. */
export const CURVE_STRIP_SAMPLES = 192

/**
 * The strip along a curve, `half` either side of it, as a closed outline:
 * one side from the start to the end, the other back. Short-side units in
 * and out. Its lines are found from the curve and a thin box across its
 * start (the strip's own start edge), which reaches `half` either side as
 * the strip does, so pathFlow eases the curve's bends as it then does for
 * the strip. `end`: its width at the far end, a share of `half` (pathEnd).
 * Null for a curve too short to follow.
 */
export function curveStrip(path: Pt[], half: number, ease = 1, end?: number | number[]): Pt[] | null {
  if (path.length < 2 || !(half > 0)) return null
  const flow = pathFlow(path, capAcross(path, half), ease, false, undefined, end)
  if (!flow) return null
  const length = (flow.rows[0][0].length - 1) * flow.ds
  const n = CURVE_STRIP_SAMPLES
  const at = (k: number, t: number) => streakPos((length * k) / (n - 1), t, { x: 1, y: 0 }, flow)
  const left = Array.from({ length: n }, (_, k) => at(k, half))
  const right = Array.from({ length: n }, (_, k) => at(n - 1 - k, -half))
  return [...left, ...right]
}

/** A thin box across a curve's start, `half` either side, its front edge through the first point, square to the way it sets off. */
function capAcross(path: Pt[], half: number): Pt[] {
  const p = path[0]
  const q = path.find((v) => Math.hypot(v.x - p.x, v.y - p.y) > 1e-9) ?? { x: p.x + 1, y: p.y }
  const l = Math.hypot(q.x - p.x, q.y - p.y)
  const tx = (q.x - p.x) / l
  const ty = (q.y - p.y) / l
  const back = Math.min(half, 0.01)
  return [
    { x: p.x - ty * half, y: p.y + tx * half },
    { x: p.x + ty * half, y: p.y - tx * half },
    { x: p.x + ty * half - tx * back, y: p.y - tx * half - ty * back },
    { x: p.x - ty * half - tx * back, y: p.y + tx * half - ty * back },
  ]
}

/** How far either side of its curve a curve drawn alone's strip reaches: Width and a bar, so the bars at its sides are whole. */
export const curveHalf = (shape: Pick<StreakShape, 'pathWidth' | 'band'>) => Math.max(shape.pathWidth ?? 0, CURVE_WIDTH_MIN) + Math.max(shape.band, 0)

/**
 * The shape with its outline made from its curve, if it is drawn from its
 * curve alone; as it was otherwise. `toShort` and `fromShort` take a point
 * between the shape's fractions and short-side units, as the engine places it.
 */
export function withCurveOutline(shape: StreakShape, toShort: (p: Pt) => Pt, fromShort: (p: Pt) => Pt): StreakShape {
  if (!shape.curveOnly || !shape.path || shape.path.length < 2) return shape
  const strip = curveStrip(shape.path.map(toShort), curveHalf(shape), shape.pathEase ?? 1, shape.pathWidths ?? shape.pathEnd)
  return strip ? { ...shape, outline: strip.map(fromShort) } : shape
}

/**
 * A curve drawn alone, its strip made again (`now`, from withCurveOutline):
 * its sample line carried over from how it lay on the streak before
 * (`was`), each point as far along the curve and the same share of the way
 * across, so it stays where it reads, across the curve's start, as the
 * curve is reshaped or Width changes. As it was if there is nothing to carry.
 */
export function carryColourLine(was: StreakShape | undefined, now: StreakShape, toShort: (p: Pt) => Pt, fromShort: (p: Pt) => Pt): StreakShape {
  const line = was?.colourLine
  // A sample line set in the same change (Find the shape) stays where it was put.
  if (was && now.colourLine !== line) return now
  if (!was?.curveOnly || !now.curveOnly || !line || !now.colourLine || !now.path || now.path.length < 2 || !was.path || was.path.length < 2) return now
  const flow = pathFlow(now.path.map(toShort), now.outline.map(toShort), now.pathEase ?? 1, false, undefined, now.pathWidths ?? now.pathEnd)
  if (!flow) return now
  const k = curveHalf(now) / curveHalf(was)
  const from = streakCoordsOf(was, toShort)
  const colourLine = line.map((p) => {
    const c = from(p)
    return fromShort(streakPos(c.s, c.t * k, { x: 1, y: 0 }, flow))
  })
  return { ...now, colourLine }
}

/** Whether a change to a curve drawn alone needs its strip made again: its curve, Width, end, bar size or easing changed, or it just became one. */
export function curveOutlineStale(was: StreakShape | undefined, now: StreakShape): boolean {
  if (!now.curveOnly) return false
  return (
    !was ||
    !was.curveOnly ||
    was.path !== now.path ||
    was.pathWidth !== now.pathWidth ||
    was.band !== now.band ||
    was.pathEase !== now.pathEase ||
    was.pathEnd !== now.pathEnd ||
    was.pathWidths !== now.pathWidths
  )
}

/** A curve's points cut to at most `max`, spread evenly along it with both ends kept, so a long freehand trace keeps its whole length. */
export function thinCurve<P extends Pt>(pts: P[], max = CURVE_POINTS_MAX): P[] {
  if (pts.length <= max) return pts
  return Array.from({ length: max }, (_, k) => pts[Math.round((k * (pts.length - 1)) / (max - 1))])
}

/** Stretches along a curve its widths are kept for (pathWidths). */
export const PATH_WIDTHS = 48
/** Where across the thing a streak can sit, its own widths either way (across). */
export const ACROSS_MAX = 4
/** The narrowest and widest a streak following a thing is, a share of the thing's width (span). */
export const SPAN_MIN = 0.1
export const SPAN_MAX = 4

/** Whether a change to a curve drawn alone along a thing needs its curve and widths made again from its sides. */
export function sidesStale(was: StreakShape | undefined, now: StreakShape): boolean {
  if (!now.curveOnly || !now.sides) return false
  return !was || was.sides !== now.sides || was.across !== now.across || was.span !== now.span || was.band !== now.band
}

/**
 * A curve drawn alone along a thing in the photo (StreakShape.sides): its
 * curve, Width and widths along it made from the thing's sides, `across`
 * its widths from the thing and `span` of its width, so it has the thing's
 * shape and narrows as it does going away — beside it too, where the sides
 * carried on outward give the same perspective. As it was without sides.
 */
export function followSides(shape: StreakShape, toShort: (p: Pt) => Pt, fromShort: (p: Pt) => Pt): StreakShape {
  const sides = shape.sides
  if (!shape.curveOnly || !sides || sides.left.length < 2 || sides.left.length !== sides.right.length) return shape
  const u = 0.5 + Math.min(Math.max(shape.across ?? 0, -ACROSS_MAX), ACROSS_MAX)
  const span = Math.min(Math.max(shape.span ?? 1, SPAN_MIN), SPAN_MAX)
  const a = sides.left.map(toShort)
  const b = sides.right.map(toShort)
  const mid = a.map((p, k) => ({ x: p.x + (b[k].x - p.x) * u, y: p.y + (b[k].y - p.y) * u }))
  const half = a.map((p, k) => (Math.hypot(b[k].x - p.x, b[k].y - p.y) * span) / 2)
  // Lengths along the curve, so the widths are kept for even stretches of it.
  const along = [0]
  for (let k = 1; k < mid.length; k++) along.push(along[k - 1] + Math.hypot(mid[k].x - mid[k - 1].x, mid[k].y - mid[k - 1].y))
  const total = along[along.length - 1]
  if (!(total > 1e-6)) return shape
  const halfAt = (d: number) => {
    let k = 1
    while (k < along.length - 1 && along[k] < d) k++
    const f = (d - along[k - 1]) / Math.max(along[k] - along[k - 1], 1e-9)
    return half[k - 1] + (half[k] - half[k - 1]) * f
  }
  const widths = Array.from({ length: PATH_WIDTHS }, (_, j) => halfAt((total * j) / (PATH_WIDTHS - 1)))
  // Its width to start from: the usual one over its first stretch, not its
  // very first point's (where a road runs off the photo its sides meet).
  const first = widths.slice(0, Math.max(3, Math.round(PATH_WIDTHS / 6))).sort((x, y) => x - y)
  const h0 = Math.max(first[first.length >> 1], 1e-3)
  const band = Math.max(shape.band, 0)
  return {
    ...shape,
    path: thinCurve(mid, 24).map(fromShort),
    // Bars whose middles are within Width are drawn: the half-width less half a
    // bar, and never so little that no bar is.
    pathWidth: Math.min(Math.max(h0 - band / 2, band * 0.6, CURVE_WIDTH_MIN), CURVE_WIDTH_MAX),
    pathWidths: widths.map((w) => w / h0),
    pathEnd: undefined,
  }
}
