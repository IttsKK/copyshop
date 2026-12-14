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
export const CURVE_STRIP_SAMPLES = 64

/**
 * The strip along a curve, `half` either side of it, as a closed outline:
 * one side from the start to the end, the other back. Short-side units in
 * and out. Its lines are found from the curve and a thin box across its
 * start (the strip's own start edge), which reaches `half` either side as
 * the strip does, so pathFlow eases the curve's bends as it then does for
 * the strip. `end`: its width at the far end, a share of `half` (pathEnd).
 * Null for a curve too short to follow.
 */
export function curveStrip(path: Pt[], half: number, ease = 1, end?: number): Pt[] | null {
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
  const strip = curveStrip(shape.path.map(toShort), curveHalf(shape), shape.pathEase ?? 1, shape.pathEnd)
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
  if (!was?.curveOnly || !now.curveOnly || !line || !now.colourLine || !now.path || now.path.length < 2 || !was.path || was.path.length < 2) return now
  const flow = pathFlow(now.path.map(toShort), now.outline.map(toShort), now.pathEase ?? 1, false, undefined, now.pathEnd)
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
  return !was || !was.curveOnly || was.path !== now.path || was.pathWidth !== now.pathWidth || was.band !== now.band || was.pathEase !== now.pathEase || was.pathEnd !== now.pathEnd
}

/** A curve's points cut to at most `max`, spread evenly along it with both ends kept, so a long freehand trace keeps its whole length. */
export function thinCurve<P extends Pt>(pts: P[], max = CURVE_POINTS_MAX): P[] {
  if (pts.length <= max) return pts
  return Array.from({ length: max }, (_, k) => pts[Math.round((k * (pts.length - 1)) / (max - 1))])
}
