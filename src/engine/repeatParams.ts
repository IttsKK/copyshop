/** A point, in fractions of the frame masks are kept in (see shapeFrame). */
export interface RepeatPoint {
  x: number
  y: number
}

/**
 * Repeat: a piece of the photo, cut out by one of its masks, copied — along a
 * grid, along a drawn path, or wherever it is placed. The copies go into the
 * photo before every other effect (engine/repeat.ts), so colour, grain and
 * streaks treat them as the rest of the picture.
 */
export interface RepeatParams {
  /** Which repeat this is in the module's list (missing in edits from before there could be more than one). */
  id?: string
  /**
   * 'copy': the Copy module's, not Repeat's: a part of the photo moved,
   * resized and copied by hand (layout 'free'), listed and switched in Copy.
   * Missing: Repeat's.
   */
  tool?: 'copy'
  /** Its own switch in the list: off, it is kept but copies nothing. */
  enabled: boolean
  /** The mask whose piece of the photo is copied: a drawn outline or a selection. */
  source: string | null
  /**
   * How the copies are laid out. 'grid' is a Line while it runs one way
   * (across or up only) and a Grid both ways (repeatKind); 'free' is placed
   * by hand, each copy its own (`free`). 'placed' is an edit from before
   * Free, read as Free.
   */
  layout: 'grid' | 'path' | 'placed' | 'circle' | 'free'
  /** Grid: copies across (+ right, - left) and up (+ up, - down) from the piece. */
  across: number
  up: number
  /**
   * Grid, before Spacing: room between copies, a share of the piece's own
   * width and height (0 touching, below overlapping), each step also
   * scaled by the copies' sizes. Used only while `spacing` is unset (an
   * edit made before it), so such an edit looks as it did.
   */
  gapX: number
  gapY: number
  /**
   * How far each copy is from the one before, first to last: a share of
   * the piece's own size along the way they go (100%: side by side, less:
   * overlapping), whatever size the copies are. Along a path, how the
   * copies are spread along it: bigger, further apart there.
   */
  spacing?: [number, number]
  /**
   * Fitted to the photo once there is a piece (fitRepeat): the copies go
   * the way there is room, and are spaced so the last reaches the edge
   * (reach), or only brought closer if they would run off it (within);
   * any: as reach, along whichever way (up or across) has most room for
   * the piece's size.
   * Ready-made starts and a new Repeat ask for it; App does it and clears it.
   */
  fitPending?: 'reach' | 'within' | 'any'
  /** Grid: every other row (or column, going up) moved along by this share of a step. */
  stagger: number
  /** Grid: copies on both sides of the piece (left and right, above and below), the piece in the middle. */
  both?: boolean
  /** Grid, both sides: those on the other side (left, below) mirrored, as a reflection. */
  mirror?: boolean
  /** Grid: its rows and columns turned this many degrees (clockwise): the line the copies run along. */
  angle?: number
  /**
   * Grid, one row or column: the copies run toward this point (fractions of
   * the frame masks are in), each the piece made smaller about it, as the
   * piece's own lines carry on in perspective: a building going up for ever,
   * its sides meeting there. Null: no perspective.
   */
  vanish?: RepeatPoint | null
  /** Path: its points; the copies are spread evenly along it, start to end. */
  path: RepeatPoint[]
  count: number
  /** Path: copies turn as the path does. */
  followPath: boolean
  /** Path: straight lines between its points, corners and all, instead of a smooth curve through them. */
  straight?: boolean
  /**
   * Path: where the piece is on it. 'start': the path starts at the piece,
   * and the copies run on from it. 'middle': the path runs through the
   * piece, and the copies go both ways from it, toward each end.
   * 'off': the path is apart from it, the first copy at its first point.
   */
  pieceOnPath: 'start' | 'middle' | 'off'
  /**
   * With the piece in the middle of its path, which way first to last goes:
   * 'out' from the piece both ways, a step out the same on either side (the
   * shorter side stops sooner); 'along' from the path's start to its end,
   * through the piece; 'back' from its end to its start. Missing: 'out'.
   */
  firstToLast?: 'out' | 'along' | 'back'
  /** Placed (before Free): each copy's middle, in the order placed. */
  placed: RepeatPoint[]
  /** Free: each copy as placed by hand, in order (the last on top). */
  free?: FreeCopy[]
  /**
   * Free: the original moved (where it is drawn now), or taken out (null);
   * either way its own place is filled from the colours round it. Missing:
   * where it is in the photo.
   */
  original?: FreeCopy | null
  /**
   * Free: where the original is among its copies, front to back: how many
   * copies are under it (0 at the back, all of them at the front). Missing:
   * in front of them all with `behind`, else under them all.
   */
  originalLayer?: number
  /**
   * Line, Grid, Path, Circle: the selection itself taken out of the photo,
   * its place filled from the colours round it, so only its copies show.
   * Missing: shown. (Free has `original` for this.)
   */
  hideOriginal?: true
  /** Grid: how far apart its rows are, as Spacing is for its columns. Missing: Spacing. */
  spacingUp?: [number, number]
  /**
   * Circle: the point the copies go round (fractions of the frame masks
   * are in); null, the middle of the photo. `count` is how many there are
   * all the way round, the piece among them; `followPath`, they turn as
   * they go round (a wheel) rather than staying upright; `mirror`, every
   * other one flipped across the line out from the point, so they meet
   * edge to edge, as a kaleidoscope's mirrors show them.
   */
  centre?: RepeatPoint | null
  /** Circle: the whole ring again inside itself, smaller, toward the point: how many rings, the outer one among them. */
  rings?: number
  /** Circle: each ring's size against the one round it. */
  ringSize?: number
  /** Circle: how far each ring is turned from the one round it, degrees. */
  twist?: number
  /**
   * Across the copies, first to last: size (a share of the piece's), turn
   * (degrees), opacity (a share). The copies between go evenly from one to
   * the other; the piece itself is as it is.
   */
  size: [number, number]
  turn: [number, number]
  opacity: [number, number]
  /**
   * How the turn goes from the first copy to the last: 0 evenly; toward 1
   * most of it at the end (the copies twist faster and faster), toward -1
   * most at the start.
   */
  turnEase?: number
  /**
   * Where first to last starts, while the selection is in the pattern (a
   * Line, Grid, Circle, or Path through it): at the selection itself, so
   * Size 100% to 50% has the selection at 100% and the copies going down
   * from it (Dec 13: the first copy was 100% too, the same as the
   * selection beside it); false, at the first copy, as before. Missing: the
   * selection.
   */
  fromSelection?: false
  /**
   * Copies behind the piece itself, which stays in front of them. Off: the
   * copies in front; round a circle or toward a point in perspective, each
   * copy over the one before, so the last overlaps the original.
   */
  behind: boolean
  /**
   * Toward a point in perspective: each copy this share of the one before's
   * size, outright (Fit to the pattern: a whole number of the subject's
   * repeats a step). Each copy is the piece made smaller about the point, so
   * this alone places them: the selection reshaped (to cover a gap) leaves
   * every copy's floors where they were. Spacing changed takes over again.
   * Absent: Spacing's share of how far the piece reaches.
   */
  perStep?: number
  /**
   * See-through copies faded as one (Overlaps don't add up): drawn solid,
   * then each place faded by the copy on top there, so where two overlap
   * they don't show through each other into something darker and doubled.
   * Absent: each copy faded on its own, overlaps adding up.
   */
  flatOverlap?: true
  blend: 'normal' | 'lighten' | 'darken' | 'screen' | 'multiply'
  /**
   * The Glow module (halation, bloom) kept off the copies: a bright
   * selection's glow spread over the copy beside it, orange on a white
   * hand (Dec 13). Its glow round them stays. Missing: on them, as on the
   * rest of the photo.
   */
  glowOff?: true
  /**
   * Line and Grid: copies smaller (or bigger) than the selection keep the
   * gap Spacing gives full-size copies between their edges, instead of
   * the same distance between their middles.
   */
  evenGaps?: true
}

/** A side of the photo. */
export type PhotoEdge = 'bottom' | 'top' | 'left' | 'right'

/**
 * A copy placed by hand (Free): its middle (fractions of the frame masks
 * are in), its size against the original, its turn (degrees, clockwise),
 * mirrored across or up, and the photo's edges it is snapped to: kept flush
 * with them whatever its size.
 */
export interface FreeCopy {
  x: number
  y: number
  scale: number
  turn: number
  flipX?: boolean
  flipY?: boolean
  snap?: PhotoEdge[]
  /** Its own opacity (a fade made free keeps it), under the repeat's. Missing: 1. */
  opacity?: number
  /**
   * A colour of its own, sRGB 0..1: its light and shade kept, its hue and
   * saturation the colour's, as a Color layer over it. Missing: as it is.
   */
  colour?: [number, number, number]
  /** How much of that colour, 0..1. Missing: all of it. */
  colourAmount?: number
}

/** What the Layout row offers, each with its own handles on the photo. */
export type RepeatKind = 'line' | 'grid' | 'path' | 'circle' | 'free'

/** Where a kind puts its copies, after "3 copies". */
export const REPEAT_WHERE: Record<RepeatKind, string> = { line: 'in a line', grid: 'on a grid', path: 'along a path', circle: 'in a circle', free: 'placed by hand' }

/** A repeat's kind: a grid running one way is a Line. */
export function repeatKind(r: RepeatParams): RepeatKind {
  if (r.layout === 'grid') return r.across !== 0 && r.up !== 0 ? 'grid' : 'line'
  if (r.layout === 'placed') return 'free'
  return r.layout
}

/**
 * Where a copy goes, its snapped edges kept flush with the frame's (0..1 in
 * both): at its size, the original's box `piece` (width, height, fractions)
 * scaled. Turned copies are kept by their box as if upright.
 */
export function snappedAt(c: FreeCopy, piece: { width: number; height: number }): RepeatPoint {
  let { x, y } = c
  const hw = (piece.width * c.scale) / 2
  const hh = (piece.height * c.scale) / 2
  for (const e of c.snap ?? []) {
    if (e === 'bottom') y = 1 - hh
    else if (e === 'top') y = hh
    else if (e === 'left') x = hw
    else x = 1 - hw
  }
  return { x, y }
}

/** The photo's edges a copy at (x, y) would snap to: within `near` (fractions of the frame) of them. */
export function edgesNear(p: RepeatPoint, scale: number, piece: { width: number; height: number }, near = 0.025): PhotoEdge[] {
  const hw = (piece.width * scale) / 2
  const hh = (piece.height * scale) / 2
  const out: PhotoEdge[] = []
  if (Math.abs(p.y + hh - 1) < near) out.push('bottom')
  else if (Math.abs(p.y - hh) < near) out.push('top')
  if (Math.abs(p.x - hw) < near) out.push('left')
  else if (Math.abs(p.x + hw - 1) < near) out.push('right')
  return out
}

/** Placed copies (an edit from before Free) as Free ones, each sized and turned as it was. */
export function freeFromPlaced(r: RepeatParams): FreeCopy[] {
  const span = Math.max(1, r.placed.length)
  return r.placed.map((p, k) => {
    const l = copyLook(r, k + 1, span)
    return { x: p.x, y: p.y, scale: l.scale, turn: l.turn }
  })
}

export const DEFAULT_REPEAT: RepeatParams = {
  enabled: false,
  source: null,
  layout: 'grid',
  across: 0,
  up: 3,
  gapX: 0,
  gapY: 0,
  spacing: [1, 1],
  fitPending: 'any',
  stagger: 0,
  path: [],
  count: 5,
  followPath: false,
  pieceOnPath: 'start',
  placed: [],
  size: [1, 1],
  turn: [0, 0],
  opacity: [1, 0.45],
  behind: true,
  blend: 'normal',
}

/**
 * The Repeat module: its switch, and its repeats, each with its own piece
 * and its own way of copying it. They go into the photo the first in the list in front, each
 * cutting its piece from the photo as it was taken (not from copies before it).
 */
export interface RepeatModule {
  /** Repeat's own switch: its repeats (the items that aren't Copy's). */
  enabled: boolean
  /** Copy's own switch: its items (tool 'copy'). Missing: off. */
  copiesOn?: boolean
  items: RepeatParams[]
}

/** Which module an item is listed and switched in. */
export type RepeatTool = 'repeat' | 'copy'
export const toolOf = (r: RepeatParams): RepeatTool => (r.tool === 'copy' ? 'copy' : 'repeat')
/** Whether an item's own module is on: Repeat's switch for a repeat, Copy's for a copy. */
export const itemModuleOn = (m: Pick<RepeatModule, 'enabled' | 'copiesOn'>, r: RepeatParams): boolean => (r.tool === 'copy' ? !!m.copiesOn : m.enabled)
/** Copy's items, each as at its place in the whole list. */
export const copyItems = (m: RepeatModule | undefined): { r: RepeatParams; at: number }[] => (m?.items ?? []).flatMap((r, at) => (r.tool === 'copy' ? [{ r, at }] : []))

export const DEFAULT_REPEAT_MODULE: RepeatModule = { enabled: false, items: [] }

/** Room for this many repeats, and as many Copy items (each has its own piece, and masks are limited). */
export const MAX_REPEATS = 6
/** Both modules' items together, as one list holds them. */
export const MAX_REPEAT_ITEMS = MAX_REPEATS * 2

/**
 * A new repeat for the list: on, as the Stack style (ui/repeatStyles.ts, the
 * phone's first Start too), fitted to its piece once it has one.
 */
export const newRepeat = (id: string): RepeatParams => ({ ...NEW_REPEAT_PARAMS, id })
/**
 * What a new Copy item starts as: placed by hand, no copies yet, the
 * original where it is, the copies in front of it at full opacity.
 */
export const newCopyItem = (id: string): RepeatParams => ({
  ...DEFAULT_REPEAT,
  id,
  tool: 'copy',
  enabled: true,
  layout: 'free',
  fitPending: undefined,
  free: [],
  opacity: [1, 1],
  behind: false,
})
/**
 * What a new repeat starts as: copies along a path from the piece toward the
 * side with most room, as the Trail style (ui/repeatStyles.ts); a grid there
 * often had no room and made nothing. DEFAULT_REPEAT stays as it was: edits
 * saved before keep reading as they were.
 */
export const NEW_REPEAT_PARAMS: RepeatParams = {
  ...DEFAULT_REPEAT,
  enabled: true,
  layout: 'path',
  path: [],
  pieceOnPath: 'start',
  count: 8,
  followPath: true,
  spacing: [1, 1],
  fitPending: 'reach',
  size: [1, 0.6],
  turn: [0, 0],
  opacity: [1, 0.4],
  behind: true,
  blend: 'normal',
}

/**
 * Whether the Repeat module (or Copy, `tool` 'copy') is doing anything: on,
 * with at least one of its items copying. Without `tool`: either.
 */
export function repeatsActive(m: RepeatModule | undefined, maskIds: string[], tool?: RepeatTool): boolean {
  return !!m && m.items.some((r) => (!tool || toolOf(r) === tool) && itemModuleOn(m, r) && repeatActive(r, maskIds))
}

/** Whether one repeat is doing anything: on, with a piece and somewhere to copy it. */
export function repeatActive(r: RepeatParams | undefined, maskIds: string[]): boolean {
  if (!r || !r.enabled || !r.source || !maskIds.includes(r.source)) return false
  if (r.layout === 'grid') return r.across !== 0 || r.up !== 0
  if (r.layout === 'path') return r.path.length >= (r.pieceOnPath === 'off' ? 2 : 1) && r.count > 0
  if (r.layout === 'circle') return Math.round(r.count) >= 2 || (r.rings ?? 1) > 1
  if (r.layout === 'free') return (r.free?.length ?? 0) > 0 || r.original !== undefined
  return r.placed.length > 0
}

/** How many copies a repeat makes, all told (the grid's whole grid, both sides counted). */
export function repeatCopyCount(r: RepeatParams): number {
  if (r.layout === 'free') return r.free?.length ?? 0
  // The selection hidden: a copy in its place too (repeatCopies), unless it is off the path.
  const own = r.hideOriginal && !(r.layout === 'path' && r.pieceOnPath === 'off') ? 1 : 0
  if (r.layout === 'grid') {
    const sides = r.both ? 2 : 1
    return (Math.abs(r.across) * sides + 1) * (Math.abs(r.up) * sides + 1) - 1 + own
  }
  if (r.layout === 'circle') return Math.max(1, Math.round(r.count)) * circleRings(r) - 1 + own
  return (r.layout === 'path' ? r.count : r.placed.length) + own
}

/** Most copies all the way round a circle, and most rings. */
export const CIRCLE_COPIES = { min: 2, max: 24 }
export const CIRCLE_RINGS = { min: 1, max: 8 }
/** A circle's rings, within their range. */
export const circleRings = (r: RepeatParams): number => Math.max(CIRCLE_RINGS.min, Math.min(CIRCLE_RINGS.max, Math.round(r.rings ?? 1)))

/** How many copies there are, for spreading a setting first to last: the grid's furthest ring, the path's count, the copies placed. */
export function copySpan(r: RepeatParams): number {
  if (r.layout === 'grid') return Math.max(1, Math.round(Math.abs(r.across)), Math.round(Math.abs(r.up)))
  if (r.layout === 'path') return Math.max(1, Math.round(r.count))
  // Round a circle, the selection one of the places (unless hidden: a copy there too).
  if (r.layout === 'circle') return Math.max(1, Math.round(r.count) - (r.hideOriginal ? 0 : 1))
  if (r.layout === 'free') return Math.max(1, r.free?.length ?? 0)
  return Math.max(1, r.placed.length)
}

/** Copy `n`'s spacing from the one before (Spacing, first to last); `rows`, a grid's rows' (spacingUp). */
export function copySpacing(r: RepeatParams, n: number, span: number, rows = false): number {
  const s = (rows ? r.spacingUp : undefined) ?? r.spacing ?? [1, 1]
  const t = span > 1 ? Math.min(1, Math.max(0, (n - 1) / (span - 1))) : 0
  return Math.max(0.02, s[0] + (s[1] - s[0]) * t)
}

/**
 * A Line's or Grid's step from copy `n - 1` to copy `n` (0 the selection),
 * in pieces: Spacing's share; with evenGaps, as far as keeps the gap
 * between the two copies' edges the full-size one.
 */
export function copyStep(r: RepeatParams, n: number, span: number, rows = false): number {
  const s = copySpacing(r, n, span, rows)
  if (!r.evenGaps) return s
  return Math.max(0.02, stepSizes(r, n, span) + s - 1)
}

/** The two copies' sizes averaged, from copy `n - 1` to `n` (0 the selection, its own size). */
function stepSizes(r: RepeatParams, n: number, span: number): number {
  const size = (k: number) => (k <= 0 ? 1 : copyLook(r, k, span).scale)
  return (size(n - 1) + size(n)) / 2
}

/**
 * Repeat fitted to its piece (its box, fractions of the photo): a grid's
 * copies turned the way there is more room (unless `keepWay`), and Spacing
 * scaled (first to last as it is) so the last copy just reaches the
 * photo's edge, whole; `within`, only made smaller, if they would run off.
 * Nothing when there is no room that way.
 */
/**
 * A path to start from, for a repeat whose path isn't drawn yet: straight,
 * from the piece's middle toward whichever edge has the most room in pieces,
 * ending where a copy the piece's size still fits inside the photo: one point
 * past the piece, which starts it.
 */
export function startingPath(box: { x: number; y: number; width: number; height: number }): Partial<RepeatParams> {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const w = Math.max(box.width, 1e-3)
  const h = Math.max(box.height, 1e-3)
  const ways = [
    { dx: 1, dy: 0, room: (1 - cx - w / 2) / w },
    { dx: -1, dy: 0, room: (cx - w / 2) / w },
    { dx: 0, dy: -1, room: (cy - h / 2) / h },
    { dx: 0, dy: 1, room: (1 - cy - h / 2) / h },
  ]
  const best = ways.reduce((a, b) => (b.room > a.room ? b : a))
  const reach = Math.max(0.5, best.room) * (best.dx ? w : h)
  const end = { x: Math.min(1, Math.max(0, cx + best.dx * reach)), y: Math.min(1, Math.max(0, cy + best.dy * reach)) }
  // Its one point the end: the piece itself is its start (pieceOnPath), and as
  // a point too it was there twice, which bunched the copies near it.
  return { path: [end], pieceOnPath: 'start' }
}

export function fitRepeat(r: RepeatParams, box: { x: number; y: number; width: number; height: number }, keepWay = false, within = false, anyWay = false): Partial<RepeatParams> {
  // A path not drawn yet: a straight one from the piece, the way there is most room for it, to the edge.
  if (r.layout === 'path') return r.path.length ? {} : startingPath(box)
  // In perspective the copies close in on their point by themselves; turned, the edges are not the box's.
  if (r.layout !== 'grid' || r.vanish || Math.abs(r.angle ?? 0) > 0.5) return {}
  let { across, up } = r
  // A single row or column, along whichever way has more room in pieces.
  if (anyWay && (across === 0) !== (up === 0)) {
    const n = Math.abs(across || up)
    const side = Math.max(box.x, 1 - box.x - box.width) / Math.max(box.width, 1e-3)
    const tall = Math.max(box.y, 1 - box.y - box.height) / Math.max(box.height, 1e-3)
    across = side > tall ? n : 0
    up = side > tall ? 0 : n
  }
  if (!keepWay && !r.both) {
    if (across !== 0) across = Math.abs(across) * (1 - (box.x + box.width) >= box.x ? 1 : -1)
    if (up !== 0) up = Math.abs(up) * (box.y >= 1 - (box.y + box.height) ? 1 : -1)
  }
  const span = Math.max(1, Math.round(Math.abs(across)), Math.round(Math.abs(up)))
  const base = r.spacing ?? [1, 1]
  const at = { ...r, spacing: base, across, up }
  const last = copyLook(at, span, span).scale
  // Each way: how far the last copy's middle can go, over the steps there, in pieces.
  const way = (n: number, sign: number, lo: number, size: number) => {
    const steps = Math.round(Math.abs(n))
    if (!steps) return Infinity
    const c = lo + size / 2
    const reach = sign > 0 ? 1 - (last * size) / 2 - c : c - (last * size) / 2
    // Steps of Spacing's share each, scaled by f; with even gaps each also
    // closer by how much smaller its copies are (copyStep): reach = A + B f.
    let A = 0
    let B = 0
    for (let k = 1; k <= steps; k++) {
      B += copySpacing(at, k, span)
      if (at.evenGaps) A += stepSizes(at, k, span) - 1
    }
    return reach > 0 ? Math.max(0, (reach / size - A) / B) : 0
  }
  // Both sides: whichever side has less room.
  const each = (n: number, sign: number, lo: number, size: number) => (r.both ? Math.min(way(n, 1, lo, size), way(n, -1, lo, size)) : way(n, sign, lo, size))
  const f = Math.min(each(across, Math.sign(across), box.x, box.width), each(up, -Math.sign(up), box.y, box.height), within ? 1 : Infinity)
  // So little room this way they would all but sit on each other: the other way, if it has more.
  if (!keepWay && !anyWay && !within && f < 0.25 && (r.across === 0) !== (r.up === 0)) {
    const other = fitRepeat(r, box, false, false, true)
    if ((other.across !== 0) !== (across !== 0)) return other
  }
  if (!Number.isFinite(f) || f <= 0) return { across, up }
  // Kept within Spacing's own range (5% to 300%), so its slider shows where it is: a small piece
  // with room to spare stops at 300% rather than reaching the edge.
  const round = (v: number) => Math.round(Math.min(3, Math.max(0.05, v)) * 100) / 100
  return { across, up, spacing: [round(base[0] * f), round(base[1] * f)] }
}

/**
 * Whether first to last starts at the selection (RepeatParams.fromSelection):
 * the selection one of the pattern's places (a Line, Grid, Path through it,
 * or Circle with it shown), and not set to start at the first copy.
 */
export function rangeFromSelection(r: RepeatParams): boolean {
  if (r.fromSelection === false) return false
  if (r.layout === 'grid') return true
  // Through the middle of a path: out from it, yes; along the whole path, start to end, the selection is partway.
  if (r.layout === 'path') return r.pieceOnPath === 'start' || (r.pieceOnPath === 'middle' && (r.firstToLast ?? 'out') === 'out')
  if (r.layout === 'circle') return !r.hideOriginal
  return false
}

/** Copy `n` (1 the first; 0 the selection's own place) of `span`: its size, turn (degrees) and opacity. */
export function copyLook(r: RepeatParams, n: number, span: number): { scale: number; turn: number; opacity: number } {
  // From the selection: it is the first, the copies a step on each, the last at the end.
  const t = rangeFromSelection(r) ? Math.min(1, Math.max(0, n / Math.max(1, span))) : span > 1 ? Math.min(1, Math.max(0, (n - 1) / (span - 1))) : 0
  const mix = (v: [number, number], at = t) => v[0] + (v[1] - v[0]) * at
  // The turn eased: faster toward the end (or the start).
  const e = Math.max(-1, Math.min(1, r.turnEase ?? 0))
  const tt = e > 0 ? Math.pow(t, 1 + 3 * e) : e < 0 ? 1 - Math.pow(1 - t, 1 - 3 * e) : t
  return { scale: Math.min(3, Math.max(0.05, mix(r.size))), turn: mix(r.turn, tt), opacity: Math.min(1, Math.max(0, mix(r.opacity))) }
}

/**
 * Free's copies and its original as one stack, back to front: each copy by
 * its index, the original as -1 (left out when taken out).
 */
export function freeStack(r: RepeatParams): number[] {
  const n = r.free?.length ?? 0
  const keys = Array.from({ length: n }, (_, i) => i)
  if (r.original === null) return keys
  const at = Math.max(0, Math.min(n, Math.round(r.originalLayer ?? (r.behind ? n : 0))))
  keys.splice(at, 0, -1)
  return keys
}

/**
 * A stack put in another order (keys back to front, as freeStack gives
 * them): the copies in that order, the original's place among them, and
 * where each old key went (old index to new; the original stays -1).
 */
export function fromStack(r: RepeatParams, keys: number[]): { patch: Partial<RepeatParams>; moved: Map<number, number> } {
  const free = r.free ?? []
  const copies = keys.filter((k) => k >= 0)
  const moved = new Map<number, number>(copies.map((k, i) => [k, i]))
  moved.set(-1, -1)
  const at = keys.indexOf(-1)
  return { patch: { free: copies.map((k) => free[k]), ...(at >= 0 ? { originalLayer: at } : {}) }, moved }
}

/**
 * The chosen ones moved in the stack: a step forward (+1) or back (-1), or
 * all the way to the front ('front') or back ('back'), the rest in order.
 */
export function restack(keys: number[], chosen: number[], by: 1 | -1 | 'front' | 'back'): number[] {
  const on = new Set(chosen.filter((k) => keys.includes(k)))
  if (!on.size) return keys
  if (by === 'front') return [...keys.filter((k) => !on.has(k)), ...keys.filter((k) => on.has(k))]
  if (by === 'back') return [...keys.filter((k) => on.has(k)), ...keys.filter((k) => !on.has(k))]
  const out = keys.slice()
  // Each chosen one past its neighbour that isn't chosen, nearest the way it goes first.
  const order = by > 0 ? out.map((_, i) => out.length - 1 - i) : out.map((_, i) => i)
  for (const i of order) {
    const j = i + by
    if (!on.has(out[i]) || j < 0 || j >= out.length || on.has(out[j])) continue
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Free with these taken away (copies by index, the original as -1), the original kept in its place in the stack. */
export function withoutCopies(r: RepeatParams, ks: number[]): Partial<RepeatParams> {
  const { patch } = fromStack(r, freeStack(r).filter((k) => !ks.includes(k)))
  return ks.includes(-1) ? { ...patch, original: null, originalLayer: undefined } : patch
}
