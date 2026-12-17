import { grownHole, pushPullFill } from './holeFill'
import { decodeRaster } from './maskRaster'
import { maskCoverage } from './maskCover'
import { maskKind, maskOn } from './maskShapes'
import { CIRCLE_COPIES, circleRings, copyLook, copySpacing, copyStep, rangeFromSelection, copySpan, itemModuleOn, repeatActive, snappedAt, freeStack, type FreeCopy, type RepeatParams, type RepeatPoint } from './repeatParams'
import type { EffectParams, MaskShape, Rect, Size, TextureSource } from './types'
import { partsOfRepeats, pieceColours, recolouredPiece, recolourPlan } from './recolourCopies'
import type { RecolourItem } from './recolour'

/** The long side of the grid a mask's cover is worked out on: its edge is drawn up from this, smoothly. */
const GRID_SIDE = 1024

type Drawable = Exclude<TextureSource, ImageData>

const asDrawable = (src: TextureSource): Drawable => {
  if (!(src instanceof ImageData)) return src
  const c = new OffscreenCanvas(src.width, src.height)
  c.getContext('2d')!.putImageData(src, 0, 0)
  return c
}

/** One copy: where its middle goes (photo pixels), its size against the piece, its turn (radians) and opacity; mirrored across or up; how many steps out it is. */
export interface RepeatCopy {
  x: number
  y: number
  scale: number
  turn: number
  opacity: number
  flipX?: boolean
  flipY?: boolean
  n?: number
  /** A copy placed by hand: a colour of its own (FreeCopy.colour). */
  colour?: [number, number, number]
  colourAmount?: number
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-6)))
  return t * t * (3 - 2 * t)
}

/**
 * A path through its points, smoothed (Catmull-Rom through each), as many
 * short straight steps: a few points make a curve.
 */
/** A path as straight lines between its points, a few samples along each, so it is walked as the smooth one is. */
export function straightPath(pts: { x: number; y: number }[], steps = 16): { x: number; y: number }[] {
  if (pts.length < 2) return pts.slice()
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < pts.length - 1; i++)
    for (let k = 0; k < steps; k++) out.push({ x: pts[i].x + ((pts[i + 1].x - pts[i].x) * k) / steps, y: pts[i].y + ((pts[i + 1].y - pts[i].y) * k) / steps })
  out.push(pts[pts.length - 1])
  return out
}

export function smoothPath(pts: { x: number; y: number }[], steps = 16): { x: number; y: number }[] {
  if (pts.length < 3) return pts.slice()
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) })
    }
  }
  out.push(pts[pts.length - 1])
  return out
}

/** Samples to a stretch of a drawn path (smoothPath, straightPath): each control point is the PATH_STEPS-th sample after the one before (a smooth path of two is just its two). */
const PATH_STEPS = 16

/**
 * Where the piece goes into a path that runs through it (pieceOnPath
 * 'middle'): the place among the path's points that makes the path least
 * longer, so a path drawn across the piece passes through it, and one drawn
 * off to one side starts or ends there. An index into `pts`; the piece goes
 * before the point there (pts.length: after the last).
 */
export function pieceIndexOnPath(pts: { x: number; y: number }[], c: { x: number; y: number }): number {
  if (!pts.length) return 0
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
  let best = 0
  let cost = d(c, pts[0])
  if (d(c, pts[pts.length - 1]) < cost) {
    best = pts.length
    cost = d(c, pts[pts.length - 1])
  }
  for (let i = 1; i < pts.length; i++) {
    const k = d(pts[i - 1], c) + d(c, pts[i]) - d(pts[i - 1], pts[i])
    if (k < cost) {
      best = i
      cost = k
    }
  }
  return best
}

/**
 * Where each copy goes, given the piece's middle and size (photo pixels)
 * and a way to bring the settings' points onto the photo. The piece itself
 * is copy 0; each copy is a step on from the one before in size, turn and
 * opacity. With the selection hidden, a copy takes its place in the
 * pattern, so a circle of six is still six, and a grid has no hole.
 */
/**
 * Line, Grid, Path with the selection hidden: the selection drawn again in
 * its own place as a copy, last of repeatCopies', so the pattern has no
 * hole. It is the original, moved into the pattern: Recolour calls it the
 * original, not a copy. (A circle's is among its own; on a path, only where
 * the selection is on it.)
 */
export const standsIn = (r: RepeatParams): boolean =>
  !!r.hideOriginal && r.layout !== 'free' && r.layout !== 'circle' && r.layout !== 'placed' && !(r.layout === 'path' && r.pieceOnPath === 'off')

export function repeatCopies(
  r: RepeatParams,
  centre: { x: number; y: number },
  piece: Size,
  toPx: (p: RepeatPoint) => { x: number; y: number },
  middle?: { x: number; y: number },
): RepeatCopy[] {
  const out = laidOut(r, centre, piece, toPx, middle)
  if (standsIn(r)) {
    // In the selection's own place: the first of first to last (from the selection, its own; else the first copy's).
    const l = copyLook(r, rangeFromSelection(r) ? 0 : 1, copySpan(r))
    out.push({ x: centre.x, y: centre.y, scale: l.scale, turn: (l.turn * Math.PI) / 180, opacity: l.opacity, n: 0 })
  }
  return out
}

function laidOut(
  r: RepeatParams,
  centre: { x: number; y: number },
  piece: Size,
  toPx: (p: RepeatPoint) => { x: number; y: number },
  /** The middle of the photo (pixels): a circle's point while none is set. */
  middle?: { x: number; y: number },
): RepeatCopy[] {
  // Copy n of span, first to last (copyLook); the piece itself, copy 0, as it is.
  const span = copySpan(r)
  const step = (n: number) => {
    const l = copyLook(r, n, span)
    return { scale: l.scale, turn: (l.turn * Math.PI) / 180, opacity: l.opacity }
  }
  const sizeAt = (n: number) => (n <= 0 ? 1 : step(n).scale)
  const out: RepeatCopy[] = []
  if (r.layout === 'grid') {
    // How far out the nth copy's middle is, a step at a time.
    // With Spacing (RepeatParams.spacing), each step is its own share of
    // the piece, whatever the copies' size; before it, each step was the
    // two copies' sizes averaged.
    const far = r.spacing
      ? (n: number, size: number, rows = false) => {
          let d = 0
          for (let k = 1; k <= n; k++) d += size * copyStep(r, k, span, rows)
          return d
        }
      : (n: number, size: number) => {
          let d = 0
          for (let k = 0; k < n; k++) d += (size * (sizeAt(k) + sizeAt(k + 1))) / 2
          return d
        }
    const stepX = r.spacing ? piece.width : piece.width * (1 + r.gapX)
    const stepY = r.spacing ? piece.height : piece.height * (1 + r.gapY)
    const nx = Math.round(Math.abs(r.across))
    const ny = Math.round(Math.abs(r.up))
    const both = !!r.both
    // Perspective (vanish): one row or column, toward the point.
    const V = r.vanish ? toPx(r.vanish) : null
    if (V && (nx === 0) !== (ny === 0)) {
      const D = Math.hypot(V.x - centre.x, V.y - centre.y)
      const ux = (V.x - centre.x) / Math.max(D, 1e-6)
      const uy = (V.y - centre.y) / Math.max(D, 1e-6)
      // The piece's reach toward the point, and its near and far sides' distances from it.
      const h = Math.abs((piece.width / 2) * ux) + Math.abs((piece.height / 2) * uy)
      if (D > h * 1.05) {
        const near = (D - h) / (D + h)
        const n = nx || ny
        // Each copy is the one before made smaller about the point: by
        // near / far, its far side on the one before's near side (Spacing
        // 100%); toward 1 they overlap.
        const sides: (1 | -1)[] = both ? [1, -1] : [1]
        for (const side of sides) {
          let F = 1
          for (let k = 1; k <= n; k++) {
            // Each copy's size from the one before: set outright (Fit to the
            // pattern), or Spacing's share of how far the piece reaches.
            const f = r.perStep ?? 1 - copySpacing(r, k, span) * (1 - near)
            F = side > 0 ? F * f : F / f
            const st = step(k)
            out.push({
              x: V.x + F * (centre.x - V.x),
              y: V.y + F * (centre.y - V.y),
              ...st,
              scale: st.scale * F,
              n: k,
              ...(side < 0 && r.mirror ? (nx ? { flipX: true } : { flipY: true }) : {}),
            })
          }
        }
        return out
      }
    }
    const sx = Math.sign(r.across) || 1
    const sy = -(Math.sign(r.up) || 1)
    // The rows and columns turned (angle): across along ex, up along ey.
    const a = ((r.angle ?? 0) * Math.PI) / 180
    const ex = { x: Math.cos(a), y: Math.sin(a) }
    const ey = { x: -Math.sin(a), y: Math.cos(a) }
    for (let j = both ? -ny : 0; j <= ny; j++)
      for (let i = both ? -nx : 0; i <= nx; i++) {
        if (i === 0 && j === 0) continue
        const ai = Math.abs(i)
        const aj = Math.abs(j)
        const n = Math.max(ai, aj)
        // Stagger: every other row moved along (or, a single column, every other copy moved across).
        const unitX = r.spacing ? stepX * copySpacing(r, 1, span) : stepX
        const unitY = r.spacing ? stepY * copySpacing(r, 1, span, true) : stepY
        const shift = r.stagger * (nx > 0 ? (aj % 2) * unitX * sx : (aj % 2) * piece.width)
        const shiftY = nx > 0 && ny === 0 ? r.stagger * (ai % 2) * unitY * sy : 0
        const along = sx * Math.sign(i) * far(ai, stepX) + shift
        const up = sy * Math.sign(j) * far(aj, stepY, true) + shiftY
        out.push({
          x: centre.x + ex.x * along + ey.x * up,
          y: centre.y + ex.y * along + ey.y * up,
          ...step(n),
          n,
          ...(r.mirror && both && i < 0 ? { flipX: true } : {}),
          ...(r.mirror && both && j < 0 ? { flipY: true } : {}),
        })
      }
    return out
  }
  if (r.layout === 'path') {
    // The piece on the path (pieceOnPath): at its start, the copies run on
    // from it to the path's end; in the middle, the path runs through it and
    // the copies go both ways, toward each end; not on it, the first copy is
    // at the path's own first point.
    const pts = r.path.map(toPx)
    const pieceAt = r.pieceOnPath === 'start' ? 0 : r.pieceOnPath === 'middle' ? pieceIndexOnPath(pts, centre) : -1
    const control = pieceAt < 0 ? pts : [...pts.slice(0, pieceAt), centre, ...pts.slice(pieceAt)]
    if (control.length < 2 || r.count < 1) return out
    const line = r.straight ? straightPath(control, PATH_STEPS) : smoothPath(control, PATH_STEPS)
    const lens = [0]
    for (let i = 1; i < line.length; i++) lens.push(lens[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y))
    const total = lens[lens.length - 1]
    const at = (d: number) => {
      let i = 1
      while (i < line.length - 1 && lens[i] < d) i++
      const a = line[i - 1]
      const b = line[i]
      const t = (d - lens[i - 1]) / Math.max(lens[i] - lens[i - 1], 1e-6)
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) }
    }
    const count = Math.max(1, Math.round(r.count))
    if (pieceAt < 0) {
      const first = at(0).angle
      // Spread along it by Spacing: each gap its share of the whole (even with none set).
      const gaps = Array.from({ length: Math.max(0, count - 1) }, (_, k) => copySpacing(r, k + 2, count))
      const sum = gaps.reduce((a, b) => a + b, 0) || 1
      let run = 0
      for (let k = 0; k < count; k++) {
        if (k > 0) run += gaps[k - 1] ?? 0
        const p = at(count > 1 ? (total * run) / sum : 0)
        const st = step(k + 1)
        out.push({ x: p.x, y: p.y, ...st, turn: st.turn + (r.followPath ? p.angle - first : 0) })
      }
      return out
    }
    // The piece's place along the line (each control point is one of its points), and its way there.
    const from = lens[line.length === control.length ? pieceAt : pieceAt * PATH_STEPS] ?? 0
    const pieceAngle = at(Math.min(from + 1e-3, total)).angle
    // The copies shared between the two sides by their lengths, each side with one at least.
    const ahead = total - from
    let back = Math.round((count * from) / Math.max(total, 1e-6))
    if (count > 1 && from > 1e-3 && ahead > 1e-3) back = Math.min(count - 1, Math.max(1, back))
    // First to last: out from the piece both ways, a step out the same on
    // either side (the shorter side stops sooner); or along the whole path,
    // from its start (or end) through the piece.
    const order = r.firstToLast ?? 'out'
    const span = Math.max(count - back, back, 1)
    const placed: { d: number; k: number; p: ReturnType<typeof at> }[] = []
    for (const [dir, n, length] of [
      [1, count - back, ahead],
      [-1, back, from],
    ] as const) {
      if (n < 1) continue
      // Out from the piece to that end, by Spacing.
      const gaps = Array.from({ length: n }, (_, k) => copySpacing(r, k + 1, span))
      const sum = gaps.reduce((a, b) => a + b, 0) || 1
      let run = 0
      for (let k = 0; k < n; k++) {
        run += gaps[k]
        const d = from + (dir * length * run) / sum
        placed.push({ d, k, p: at(d) })
      }
    }
    const byLine = [...placed].sort((a, b) => (order === 'back' ? b.d - a.d : a.d - b.d))
    for (const c of placed) {
      const l = order === 'out' ? copyLook(r, c.k + 1, span) : copyLook(r, byLine.indexOf(c) + 1, placed.length)
      const turn = (l.turn * Math.PI) / 180
      out.push({ x: c.p.x, y: c.p.y, scale: l.scale, opacity: l.opacity, turn: turn + (r.followPath ? c.p.angle - pieceAngle : 0) })
    }
    return out
  }
  if (r.layout === 'circle') return circleCopies(r, centre, r.centre ? toPx(r.centre) : (middle ?? toPx({ x: 0.5, y: 0.5 })), step)
  if (r.layout === 'free') {
    const free = r.free ?? []
    // In order, the last on top (drawn furthest-first: the first, furthest).
    free.forEach((c, k) => out.push({ ...freeCopyAt(c, piece, toPx), opacity: (c.opacity ?? 1) * r.opacity[0], n: free.length - k }))
    return out
  }
  r.placed.forEach((p, k) => out.push({ ...toPx(p), ...step(k + 1) }))
  return out
}

/**
 * A repeat's copies as they are now, as copies placed by hand (Free): each
 * where it is, sized, turned and faded as it is, the furthest first (under).
 * `box` is the piece's box and `aspect` the frame's width over its height.
 */
export function bakeFree(r: RepeatParams, box: { x: number; y: number; width: number; height: number }, aspect: number): FreeCopy[] {
  const W = Math.max(1e-6, aspect)
  const toPx = (p: RepeatPoint) => ({ x: p.x * W, y: p.y })
  const centre = { x: (box.x + box.width / 2) * W, y: box.y + box.height / 2 }
  const copies = repeatCopies(r, centre, { width: box.width * W, height: box.height }, toPx, { x: W / 2, y: 0.5 })
  return copies
    .map((c, i) => ({ c, at: c.n ?? i }))
    .sort((a, b) => b.at - a.at)
    .map(({ c }) => ({
      x: c.x / W,
      y: c.y,
      scale: Math.round(c.scale * 1000) / 1000,
      turn: Math.round(((c.turn * 180) / Math.PI) * 10) / 10,
      ...(c.flipX ? { flipX: true } : {}),
      ...(c.flipY ? { flipY: true } : {}),
      ...(c.opacity < 0.999 ? { opacity: Math.round(c.opacity * 1000) / 1000 } : {}),
    }))
}

/**
 * A copy placed by hand, in photo pixels: its snapped edges flush with the
 * frame's, at its size (the piece's box, `piece`, pixels).
 */
export function freeCopyAt(c: FreeCopy, piece: Size, toPx: (p: RepeatPoint) => { x: number; y: number }): Omit<RepeatCopy, 'opacity'> {
  const o = toPx({ x: 0, y: 0 })
  const e = toPx({ x: 1, y: 1 })
  const fw = Math.max(1e-6, e.x - o.x)
  const fh = Math.max(1e-6, e.y - o.y)
  const at = toPx(snappedAt(c, { width: piece.width / fw, height: piece.height / fh }))
  return {
    x: at.x,
    y: at.y,
    scale: c.scale,
    turn: (c.turn * Math.PI) / 180,
    ...(c.flipX ? { flipX: true } : {}),
    ...(c.flipY ? { flipY: true } : {}),
    ...(c.colour ? { colour: c.colour, colourAmount: c.colourAmount ?? 1 } : {}),
  }
}

/**
 * The piece in a colour of its own: its light and shade kept, the colour's
 * hue and saturation (the canvas's 'color' blend, as a Color layer), `amount`
 * of the way from the piece as it is; its outline as the piece's.
 */
function recoloured(piece: OffscreenCanvas, colour: [number, number, number], amount: number): OffscreenCanvas {
  const t = new OffscreenCanvas(piece.width, piece.height)
  const tc = t.getContext('2d')!
  tc.drawImage(piece, 0, 0)
  tc.globalCompositeOperation = 'color'
  tc.fillStyle = `rgb(${colour.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',')})`
  tc.fillRect(0, 0, t.width, t.height)
  tc.globalCompositeOperation = 'destination-in'
  tc.drawImage(piece, 0, 0)
  if (amount >= 0.999) return t
  const out = new OffscreenCanvas(piece.width, piece.height)
  const oc = out.getContext('2d')!
  oc.drawImage(piece, 0, 0)
  oc.globalAlpha = Math.max(0, amount)
  oc.drawImage(t, 0, 0)
  return out
}

/**
 * A circle's copies: the piece taken round the point (C) a share of the
 * whole turn at a time, count of them all the way round, the piece among
 * them; mirrored, every other one flipped across the line out from the
 * point through the piece, so neighbours meet edge to edge as a
 * kaleidoscope's mirrors show them. Rings: the whole of it again inside,
 * smaller and turned about the point, the piece itself among each inner
 * ring; inner rings behind outer ones.
 */
function circleCopies(
  r: RepeatParams,
  P: { x: number; y: number },
  C: { x: number; y: number },
  step: (n: number) => { scale: number; turn: number; opacity: number },
): RepeatCopy[] {
  const out: RepeatCopy[] = []
  const n = Math.max(CIRCLE_COPIES.min, Math.min(CIRCLE_COPIES.max, Math.round(r.count)))
  const turn = (2 * Math.PI) / n
  // The line out from the point through the piece (canvas angle): mirrored copies are flipped across it.
  const axis = Math.atan2(P.y - C.y, P.x - C.x)
  const rings = circleRings(r)
  const s = Math.max(0.05, Math.min(0.98, r.ringSize ?? 0.6))
  const tw = ((r.twist ?? 0) * Math.PI) / 180
  for (let j = 0; j < rings; j++) {
    const k = s ** j
    const ringTurn = j * tw
    for (let i = 0; i < n; i++) {
      if (i === 0 && j === 0 && !r.hideOriginal) continue
      const a = i * turn + ringTurn
      const dx = P.x - C.x
      const dy = P.y - C.y
      const flip = !!r.mirror && i % 2 === 1
      // The piece itself, in an inner ring, as it is; the others a step on from the one before, first to last round the circle.
      // With the selection hidden, every place round is a copy: first to last, 1 to the count.
      const st = r.hideOriginal ? step(i + 1) : i === 0 ? { scale: 1, turn: 0, opacity: 1 } : step(i)
      // Turning with the circle: the copy turned as far as it went round; a mirrored one is
      // the piece reflected across its own line out, then turned: its turn is twice that line's.
      const spin = r.followPath ? a + (flip ? 2 * (axis + Math.PI / 2) : 0) : 0
      out.push({
        x: C.x + k * (Math.cos(a) * dx - Math.sin(a) * dy),
        y: C.y + k * (Math.sin(a) * dx + Math.cos(a) * dy),
        scale: st.scale * k,
        turn: st.turn + spin,
        opacity: st.opacity,
        ...(flip ? { flipX: true } : {}),
        // Inner rings first (furthest back): drawn before the ring round them.
        n: j * 1000 + i,
      })
    }
  }
  return out
}

/**
 * How much a mask covers each cell of a grid over the photo, 0..1. Drawn
 * outlines and selections as the shader has them (maskCoverage); radial and
 * gradient masks from their numbers.
 */
function coverOnGrid(
  m: MaskShape,
  gw: number,
  gh: number,
  px: Uint8ClampedArray,
  photo: Size,
  maskFrame: Rect,
  photoFrame: Rect,
): Float32Array {
  // Grid cell middles to the mask frame's fractions, and back.
  const kx = photo.width / photoFrame.width
  const ky = photo.height / photoFrame.height
  const toFrac = (gx: number, gy: number) => ({
    x: (((gx + 0.5) / gw) * photo.width / kx + photoFrame.x - maskFrame.x) / maskFrame.width,
    y: (((gy + 0.5) / gh) * photo.height / ky + photoFrame.y - maskFrame.y) / maskFrame.height,
  })
  const toGrid = (p: { x: number; y: number }) => ({
    x: ((maskFrame.x + p.x * maskFrame.width - photoFrame.x) * kx * gw) / photo.width,
    y: ((maskFrame.y + p.y * maskFrame.height - photoFrame.y) * ky * gh) / photo.height,
  })
  const short = Math.min(maskFrame.width, maskFrame.height)
  const kind = maskKind(m)
  const out = new Float32Array(gw * gh)
  if (kind === 'radial' || kind === 'gradient') {
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++) {
        const f = toFrac(gx, gy)
        const qx = f.x * maskFrame.width
        const qy = f.y * maskFrame.height
        let c: number
        if (kind === 'gradient') {
          const g = m.gradient!
          const ax = g.x0 * maskFrame.width
          const ay = g.y0 * maskFrame.height
          const bx = g.x1 * maskFrame.width - ax
          const by = g.y1 * maskFrame.height - ay
          const t = ((qx - ax) * bx + (qy - ay) * by) / Math.max(bx * bx + by * by, 1e-8)
          c = 1 - smooth(0, 1, t)
        } else {
          const r = m.radial!
          const dx = qx - r.x * maskFrame.width
          const dy = qy - r.y * maskFrame.height
          const a = (r.angle * Math.PI) / 180
          const ex = (Math.cos(a) * dx + Math.sin(a) * dy) / Math.max(r.rx * short, 1e-5)
          const ey = (-Math.sin(a) * dx + Math.cos(a) * dy) / Math.max(r.ry * short, 1e-5)
          c = 1 - smooth(1 - Math.max(r.soft, 0.002), 1, Math.hypot(ex, ey))
        }
        out[gy * gw + gx] = c
      }
    return out
  }
  const inside = new Uint8Array(gw * gh)
  let pin: Uint8Array | null = null
  let pout: Uint8Array | null = null
  let psure: Uint8Array | null = null
  if (m.raster) {
    const r = m.raster
    const cells = decodeRaster(r)
    const pi = r.paintIn ? decodeRaster({ w: r.w, h: r.h, runs: r.paintIn }) : null
    const po = r.paintOut ? decodeRaster({ w: r.w, h: r.h, runs: r.paintOut }) : null
    const ps = r.paintSure ? decodeRaster({ w: r.w, h: r.h, runs: r.paintSure }) : null
    if (ps) psure = new Uint8Array(gw * gh)
    if (pi) pin = new Uint8Array(gw * gh)
    if (po) pout = new Uint8Array(gw * gh)
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++) {
        const f = toFrac(gx, gy)
        const rx = Math.floor(((f.x - r.x) / r.width) * r.w)
        const ry = Math.floor(((f.y - r.y) / r.height) * r.h)
        if (rx < 0 || ry < 0 || rx >= r.w || ry >= r.h) continue
        const k = ry * r.w + rx
        const g = gy * gw + gx
        inside[g] = cells[k]
        if (pi) pin![g] = pi[k]
        if (po) pout![g] = po[k]
        if (ps) psure![g] = ps[k]
      }
  } else {
    const c = new OffscreenCanvas(gw, gh)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    const path = new Path2D()
    m.outline.forEach((p, i) => {
      const q = toGrid(p)
      if (i) path.lineTo(q.x, q.y)
      else path.moveTo(q.x, q.y)
    })
    path.closePath()
    ctx.fill(path, 'evenodd')
    const a = ctx.getImageData(0, 0, gw, gh).data
    for (let i = 0; i < inside.length; i++) inside[i] = a[i * 4 + 3] > 127 ? 1 : 0
  }
  const perShort = (short * kx * gw) / photo.width
  return maskCoverage(m, gw, gh, inside, px, perShort, pin, pout, psure)
}

/** A cover grid as a white picture with that alpha, to cut with. */
function coverCanvas(cover: Float32Array, gw: number, gh: number): OffscreenCanvas {
  const c = new OffscreenCanvas(gw, gh)
  const img = new ImageData(gw, gh)
  for (let i = 0; i < cover.length; i++) {
    img.data[i * 4] = 255
    img.data[i * 4 + 1] = 255
    img.data[i * 4 + 2] = 255
    img.data[i * 4 + 3] = Math.round(cover[i] * 255)
  }
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c
}

const BLEND: Record<RepeatParams['blend'], GlobalCompositeOperation> = {
  normal: 'source-over',
  lighten: 'lighten',
  darken: 'darken',
  screen: 'screen',
  multiply: 'multiply',
}

/**
 * What a mask covers on the grid, kept per photo: working it out (its edge
 * matched to the photo) takes most of a Repeat change, and moving, turning
 * or fading the copies leaves the piece and its masks as they were.
 */
const coverCache = new WeakMap<object, Map<string, Float32Array>>()
function coverFor(photo: object, m: MaskShape, gw: number, gh: number, px: Uint8ClampedArray, size: Size, maskFrame: Rect, photoFrame: Rect): Float32Array {
  let kept = coverCache.get(photo)
  if (!kept) coverCache.set(photo, (kept = new Map()))
  const key = JSON.stringify([m, gw, gh, size, maskFrame, photoFrame])
  let cover = kept.get(key)
  if (!cover) {
    // Only the latest few: an edit in progress makes a new one per brush stroke.
    if (kept.size >= 6) kept.delete(kept.keys().next().value!)
    cover = coverOnGrid(m, gw, gh, px, size, maskFrame, photoFrame)
    kept.set(key, cover)
  }
  return cover
}
/** The photo on the grid, kept per photo, for the covers above. */
const gridCache = new WeakMap<object, { gw: number; gh: number; px: Uint8ClampedArray }>()

/**
 * What cutting pieces from a photo needs, worked out once per compose: the
 * photo as something to draw, its grid for working out what masks cover
 * (kept per photo), and the mask frame brought onto the photo's pixels.
 */
export interface PieceCutter {
  photo: Drawable
  W: number
  H: number
  /** A point in the mask frame's fractions, in photo pixels. */
  toPx: (p: RepeatPoint) => { x: number; y: number }
  /** What a mask covers, as a picture to cut with, the photo's size. */
  coverPicture: (m: MaskShape) => OffscreenCanvas
  /** The piece a mask cuts out, with where its box is on the photo; null when it covers nothing. */
  cut: (m: MaskShape) => { piece: OffscreenCanvas; bx: number; by: number; bw: number; bh: number } | null
  /** The box round what a mask covers, photo pixels (a cell's margin round it); null when it covers nothing. */
  box: (m: MaskShape) => { bx: number; by: number; bw: number; bh: number } | null
  /** What a mask covers filled from the colours round it, as a picture to lay over the photo (transparent elsewhere). */
  fill: (m: MaskShape) => OffscreenCanvas
  /** What a mask covers on the cutter's grid (gw × gh cells over the photo), 0..1 per cell. */
  coverGrid: (m: MaskShape) => Float32Array
  gw: number
  gh: number
}

export function pieceCutter(base: TextureSource, size: Size, maskFrame: Rect, photoFrame: Rect, gridFrom: TextureSource = base): PieceCutter {
  const photo = asDrawable(base)
  const W = size.width
  const H = size.height
  const k = Math.min(1, GRID_SIDE / Math.max(W, H))
  const gw = Math.max(8, Math.round(W * k))
  const gh = Math.max(8, Math.round(H * k))
  // What masks cover is worked out on the photo itself (gridFrom), kept per
  // photo: a module after another (the Kaleidoscope after Repeat) needn't work
  // its part's edge out again each time the one before changes the picture.
  const keyOf = typeof gridFrom === 'object' && gridFrom !== null ? (gridFrom as object) : null
  let grid = keyOf ? gridCache.get(keyOf) : undefined
  if (!grid || grid.gw !== gw || grid.gh !== gh) {
    const small = new OffscreenCanvas(gw, gh)
    const sc = small.getContext('2d', { willReadFrequently: true })!
    sc.imageSmoothingQuality = 'high'
    sc.drawImage(gridFrom === base ? photo : asDrawable(gridFrom), 0, 0, gw, gh)
    grid = { gw, gh, px: sc.getImageData(0, 0, gw, gh).data }
    if (keyOf) gridCache.set(keyOf, grid)
  }
  const px = grid.px
  const coverOf = (m: MaskShape) => (keyOf ? coverFor(keyOf, m, gw, gh, px, size, maskFrame, photoFrame) : coverOnGrid(m, gw, gh, px, size, maskFrame, photoFrame))
  const kx = W / photoFrame.width
  const ky = H / photoFrame.height
  const toPx = (p: RepeatPoint) => ({ x: (maskFrame.x + p.x * maskFrame.width - photoFrame.x) * kx, y: (maskFrame.y + p.y * maskFrame.height - photoFrame.y) * ky })
  const coverPicture = (m: MaskShape) => {
    const c = new OffscreenCanvas(W, H)
    c.getContext('2d')!.drawImage(coverCanvas(coverOf(m), gw, gh), 0, 0, W, H)
    return c
  }
  const box = (m: MaskShape) => {
    const cover = coverOf(m)
    // The cells it covers, a cell's margin round them, in photo pixels.
    let x0 = gw
    let y0 = gh
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++)
        if (cover[y * gw + x] > 0.004) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
    if (x1 < 0) return null
    x0 = Math.max(0, x0 - 1)
    y0 = Math.max(0, y0 - 1)
    x1 = Math.min(gw - 1, x1 + 1)
    y1 = Math.min(gh - 1, y1 + 1)
    const bx = Math.floor((x0 / gw) * W)
    const by = Math.floor((y0 / gh) * H)
    const bw = Math.max(1, Math.ceil(((x1 + 1) / gw) * W) - bx)
    const bh = Math.max(1, Math.ceil(((y1 + 1) / gh) * H) - by)
    return { bx, by, bw, bh }
  }
  const cut = (m: MaskShape) => {
    const b = box(m)
    if (!b) return null
    const { bx, by, bw, bh } = b
    const cover = coverOf(m)
    const piece = new OffscreenCanvas(bw, bh)
    const pc = piece.getContext('2d')!
    pc.drawImage(photo, bx, by, bw, bh, 0, 0, bw, bh)
    pc.globalCompositeOperation = 'destination-in'
    pc.imageSmoothingEnabled = true
    pc.imageSmoothingQuality = 'high'
    pc.drawImage(coverCanvas(cover, gw, gh), -bx, -by, W, H)
    return { piece, bx, by, bw, bh }
  }
  const fill = (m: MaskShape) => {
    // On the grid: smooth enough for the sky or a wall a piece stood against.
    const hole = grownHole(coverOf(m), gw, gh, 3)
    const rgb = pushPullFill(px, hole, gw, gh)
    const img = new ImageData(gw, gh)
    for (let i = 0; i < gw * gh; i++) {
      img.data[i * 4] = rgb[i * 3]
      img.data[i * 4 + 1] = rgb[i * 3 + 1]
      img.data[i * 4 + 2] = rgb[i * 3 + 2]
      img.data[i * 4 + 3] = Math.round(hole[i] * 255)
    }
    const small = new OffscreenCanvas(gw, gh)
    small.getContext('2d')!.putImageData(img, 0, 0)
    const c = new OffscreenCanvas(W, H)
    const cc = c.getContext('2d')!
    cc.imageSmoothingEnabled = true
    cc.imageSmoothingQuality = 'high'
    cc.drawImage(small, 0, 0, W, H)
    return c
  }
  return { photo, W, H, toPx, coverPicture, cut, box, fill, coverGrid: coverOf, gw, gh }
}

/**
 * The photo with Repeat's copies in it, or null when Repeat is doing
 * nothing. Each repeat in the list goes in, the one higher in the list in
 * front (as streaks are), its piece cut from the photo as it was (not from
 * another repeat's copies). `maskFrame` is the
 * frame masks are kept in and `photoFrame` where the photo sits, both in
 * print pixels (see GrainEngine's buildLayers).
 */
/** Where a repeat put its copies (photo pixels), for a streak that comes off them too (StreakShape.copiesOf). */
export interface RepeatPlacement {
  /** The middle of the piece's box. */
  centre: { x: number; y: number }
  copies: RepeatCopy[]
  /** How many of `copies` are its copies (repeatCopies' order; Free: as listed); one past them is its original, moved. */
  count: number
  /** The original out of its place, moved (among the copies) or taken out (RepeatParams.original). */
  hidden: boolean
}

export function composeRepeat(
  base: TextureSource,
  size: Size,
  fx: EffectParams,
  maskFrame: Rect,
  photoFrame: Rect,
  gridFrom: TextureSource = base,
  /** Filled with each repeat's copies, by its id. */
  placed?: Map<string, RepeatPlacement>,
): OffscreenCanvas | null {
  const mod = fx.repeat
  if (!mod?.enabled && !mod?.copiesOn) return null
  const ids = fx.masks.map((m) => m.id)
  // Last first, so the first in the list is drawn last, in front. Each by its own module's switch (Repeat's or Copy's).
  const items = mod.items.filter((r) => itemModuleOn(mod, r) && repeatActive(r, ids)).reverse()
  if (!items.length) return null
  const cutter = pieceCutter(base, size, maskFrame, photoFrame, gridFrom)
  const { photo, W, H, toPx } = cutter

  // Its module's mask, as any module's: the copies only inside the masks
  // (the sky, say), or everywhere but them. The same for every repeat.
  const use = fx.maskUse?.repeat
  const held = (use?.ids ?? []).map((id) => fx.masks.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m && maskOn(m))
  let heldCover: OffscreenCanvas | null = null
  if (use && held.length) {
    heldCover = new OffscreenCanvas(W, H)
    const cc = heldCover.getContext('2d')!
    for (const m of held) cc.drawImage(cutter.coverPicture(m), 0, 0)
  }

  // Recolour's parts that are copies of a repeat: those copies drawn with the piece in the part's colour.
  const recolourParts = partsOfRepeats(fx.recolour)

  let out: OffscreenCanvas | null = null
  for (const r of items) {
    const source = fx.masks.find((m) => m.id === r.source)
    if (!source || !maskOn(source)) continue
    const kind = maskKind(source)
    if (kind !== 'outline' && kind !== 'subject') continue
    const cutOut = cutter.cut(source)
    if (!cutOut) continue
    const { piece, bx, by, bw, bh } = cutOut

    const centre = { x: bx + bw / 2, y: by + bh / 2 }
    const copies = repeatCopies(r, centre, { width: bw, height: bh }, toPx, { x: W / 2, y: H / 2 })
    // Its own copies: with the selection hidden, the last stands in for it, and is the original (standsIn).
    const own = standsIn(r) ? copies.length - 1 : copies.length
    // Which copies (and whether the original) are in a Recolour part's colour.
    const plan = recolourPlan(recolourParts, r.id, own)
    const outOfPlace = r.layout === 'free' ? r.original !== undefined : !!r.hideOriginal
    if (!copies.length && !outOfPlace && !plan.original) continue
    // Free: the original moved (drawn there as a copy is) or taken out, its own place filled either way.
    const moved = r.layout === 'free' && r.original ? { ...freeCopyAt(r.original, { width: bw, height: bh }, toPx), opacity: 1 } : null
    if (r.id) placed?.set(r.id, { centre, copies: moved ? [...copies, moved] : copies, count: own, hidden: outOfPlace })

    // The copies on a layer of their own, furthest first so each is under the one before it.
    const layer = new OffscreenCanvas(W, H)
    const lc = layer.getContext('2d')!
    lc.imageSmoothingEnabled = true
    lc.imageSmoothingQuality = 'high'
    // (Furthest out drawn first: copies on both sides interleave in the list.)
    // Round a circle, or toward a point in perspective, with the copies in
    // front: each over the one before, the last over the original. Going on
    // up a building, each copy's floors then cover the roof of the one before
    // (drawn under, its roof and the sky round it showed as a sliver at every join).
    const outward = (r.layout === 'circle' || (r.layout === 'grid' && !!r.vanish)) && !r.behind
    const order = outward ? copies.map((c, k) => ({ c, k, at: 0 })) : copies.map((c, k) => ({ c, k, at: c.n ?? k })).sort((p, q) => q.at - p.at)
    // The piece in each Recolour part's colour that takes some of it, made once.
    const byPart = new Map<string, OffscreenCanvas>()
    // A First to last part: each of its pieces a colour of its own (pieceColours), worked out once.
    const steps = new Map<string, ReturnType<typeof pieceColours>>()
    const partPiece = (part: RecolourItem | undefined, key: number | 'original'): OffscreenCanvas => {
      if (!part) return piece
      if (!steps.has(part.id)) steps.set(part.id, part.of ? pieceColours(part as Parameters<typeof pieceColours>[0], own) : null)
      const st = steps.get(part.id)
      const its = st && (key === 'original' ? st.original : st.copies.get(key))
      // Its own colour, made as it is drawn and not kept: one piece at a time, however many copies.
      if (its) return recolouredPiece(piece, { ...part, colour: { source: 'manual', colour: its } })
      let p = byPart.get(part.id)
      if (!p) byPart.set(part.id, (p = recolouredPiece(piece, part)))
      return p
    }
    // Each colour the copies are in, made once (a copy's own colour over its part's).
    const inColour = new Map<string, OffscreenCanvas>()
    const pieceFor = (c: RepeatCopy, part: RecolourItem | undefined, at: number | 'original'): CanvasImageSource => {
      const from = partPiece(part, at)
      if (!c.colour || (c.colourAmount ?? 1) <= 0.001) return from
      const key = `${part?.id ?? ''}|${steps.get(part?.id ?? '') ? at : ''}|${c.colour.join(',')}@${c.colourAmount ?? 1}`
      let p = inColour.get(key)
      if (!p) inColour.set(key, (p = recoloured(from, c.colour, c.colourAmount ?? 1)))
      return p
    }
    // Overlaps don't add up (flatOverlap): see-through copies drawn solid,
    // then faded together as one by `fade`, each place by the copy on top
    // there. Each drawn faded on its own (as by default), two overlapping
    // show through each other and their overlap comes out darker and doubled.
    const fades = !!r.flatOverlap && copies.some((c) => c.opacity < 0.999)
    const fade = fades ? new OffscreenCanvas(W, H) : null
    const fc = fade?.getContext('2d') ?? null
    /** In `fade`, where `img` is drawn (transform already set): its own opacity in place of what was there. */
    const markFade = (img: CanvasImageSource, x: number, y: number, alpha: number) => {
      if (!fc) return
      fc.globalCompositeOperation = 'destination-out'
      fc.globalAlpha = 1
      fc.drawImage(img, x, y)
      fc.globalCompositeOperation = 'source-over'
      fc.globalAlpha = alpha
      fc.drawImage(img, x, y)
    }
    const drawCopy = (lc: OffscreenCanvasRenderingContext2D, c: RepeatCopy, part: RecolourItem | undefined, at: number | 'original') => {
      const img = pieceFor(c, part, at)
      lc.save()
      lc.globalAlpha = fade ? 1 : c.opacity
      lc.translate(c.x, c.y)
      lc.rotate(c.turn)
      lc.scale(c.scale * (c.flipX ? -1 : 1), c.scale * (c.flipY ? -1 : 1))
      lc.drawImage(img, -bw / 2, -bh / 2)
      lc.restore()
      if (fc) {
        fc.save()
        fc.translate(c.x, c.y)
        fc.rotate(c.turn)
        fc.scale(c.scale * (c.flipX ? -1 : 1), c.scale * (c.flipY ? -1 : 1))
        markFade(img, -bw / 2, -bh / 2, c.opacity)
        fc.restore()
      }
    }
    // The original in a Recolour part's colour where it is (Line, Grid, Path, Circle: the photo itself there otherwise).
    const original = plan.original && !outOfPlace ? partPiece(plan.original, 'original') : null
    const free = r.layout === 'free'
    if (free) {
      // Free: its copies back to front as listed, the original in its place among them (moved, or where it is).
      const stack = freeStack(r)
      for (const k of stack) {
        if (k < 0) {
          if (moved) drawCopy(lc, moved, plan.original, 'original')
          else if (!outOfPlace) {
            lc.drawImage(original ?? piece, bx, by)
            markFade(original ?? piece, bx, by, 1)
          }
          continue
        }
        const c = copies[k]
        if (c && c.opacity > 0.004 && c.scale > 0.01) drawCopy(lc, c, plan.copies[k], k)
      }
    } else {
      for (const { c, k } of order) {
        if (c.opacity <= 0.004 || c.scale <= 0.01) continue
        drawCopy(lc, c, k < own ? plan.copies[k] : plan.original, k < own ? k : 'original')
      }
    }
    if (fade) {
      lc.globalCompositeOperation = 'destination-in'
      lc.drawImage(fade, 0, 0)
      lc.globalCompositeOperation = 'source-over'
    }
    // Repeat's mask is Repeat's: Copy's items aren't held to it.
    if (heldCover && use && r.tool !== 'copy') {
      lc.globalCompositeOperation = use.mode === 'only' ? 'destination-in' : 'destination-out'
      lc.drawImage(heldCover, 0, 0)
    }
    if (!out) {
      out = new OffscreenCanvas(W, H)
      out.getContext('2d')!.drawImage(photo, 0, 0, W, H)
    }
    const oc = out.getContext('2d')!
    // The original out of its place: where it was, filled from round it.
    if (outOfPlace) {
      oc.globalCompositeOperation = 'source-over'
      oc.drawImage(cutter.fill(source), 0, 0)
    }
    // The original in a part's colour, under its copies (not held to Repeat's mask: it is the photo there).
    if (original && !free && !r.behind) {
      oc.globalCompositeOperation = 'source-over'
      oc.drawImage(original, bx, by)
    }
    oc.globalCompositeOperation = BLEND[r.blend] ?? 'source-over'
    oc.drawImage(layer, 0, 0)
    // Behind: the piece itself stays in front of its copies (Free: in its place in the stack, above).
    if (r.behind && !free && !outOfPlace) {
      oc.globalCompositeOperation = 'source-over'
      oc.drawImage(original ?? piece, bx, by)
    }
    oc.globalCompositeOperation = 'source-over'
  }
  return out
}

/** One drawing of a piece: where its middle goes (photo pixels), turned (radians), scaled each way (negative: flipped), and how see-through. */
export interface RepeatDraw {
  x: number
  y: number
  turn: number
  sx: number
  sy: number
  opacity: number
}

/** A repeat's piece and its drawings, back to front, for the GPU (GrainEngine.drawRepeatCopies). */
export interface RepeatGpuItem {
  /** The mask the piece is cut by: the piece is kept while it and the photo are the same. */
  mask: MaskShape
  cut: () => { piece: OffscreenCanvas; bx: number; by: number; bw: number; bh: number } | null
  bw: number
  bh: number
  draws: RepeatDraw[]
}

/**
 * Repeat's copies as drawings of each piece over the photo, back to front,
 * the same picture composeRepeat makes, for the GPU to draw: then a change
 * to the copies doesn't send the whole photo to it again (at 24 MP, 100 ms
 * and more each time). Null when Repeat is doing nothing; 'canvas' when a
 * repeat needs composeRepeat's own drawing: see-through overlaps that don't
 * add up, Repeat's mask row, Recolour parts or a copy's own colour, the
 * selection out of its place, a blend mode.
 */
export function planRepeatDraws(
  base: TextureSource,
  size: Size,
  fx: EffectParams,
  maskFrame: Rect,
  photoFrame: Rect,
  gridFrom: TextureSource = base,
  placed?: Map<string, RepeatPlacement>,
): RepeatGpuItem[] | 'canvas' | null {
  const mod = fx.repeat
  if (!mod?.enabled && !mod?.copiesOn) return null
  const ids = fx.masks.map((m) => m.id)
  const items = mod.items.filter((r) => itemModuleOn(mod, r) && repeatActive(r, ids)).reverse()
  if (!items.length) return null
  const use = fx.maskUse?.repeat
  const held = (use?.ids ?? []).some((id) => fx.masks.some((m) => m.id === id && maskOn(m)))
  const recolourParts = partsOfRepeats(fx.recolour)
  const cutter = pieceCutter(base, size, maskFrame, photoFrame, gridFrom)
  const { W, H, toPx } = cutter
  const out: RepeatGpuItem[] = []
  for (const r of items) {
    if ((r.blend ?? 'normal') !== 'normal') return 'canvas'
    if (held && use && r.tool !== 'copy') return 'canvas'
    const source = fx.masks.find((m) => m.id === r.source)
    if (!source || !maskOn(source)) continue
    const kind = maskKind(source)
    if (kind !== 'outline' && kind !== 'subject') continue
    const b = cutter.box(source)
    if (!b) continue
    const { bx, by, bw, bh } = b
    const centre = { x: bx + bw / 2, y: by + bh / 2 }
    const copies = repeatCopies(r, centre, { width: bw, height: bh }, toPx, { x: W / 2, y: H / 2 })
    const own = standsIn(r) ? copies.length - 1 : copies.length
    const plan = recolourPlan(recolourParts, r.id, own)
    if (plan.original || plan.copies.some(Boolean)) return 'canvas'
    const outOfPlace = r.layout === 'free' ? r.original !== undefined : !!r.hideOriginal
    if (outOfPlace) return 'canvas'
    if (copies.some((c) => c.colour && (c.colourAmount ?? 1) > 0.001)) return 'canvas'
    if (r.flatOverlap && copies.some((c) => c.opacity < 0.999)) return 'canvas'
    if (!copies.length) continue
    if (r.id) placed?.set(r.id, { centre, copies, count: own, hidden: false })
    const draw = (c: RepeatCopy): RepeatDraw => ({ x: c.x, y: c.y, turn: c.turn, sx: c.scale * (c.flipX ? -1 : 1), sy: c.scale * (c.flipY ? -1 : 1), opacity: c.opacity })
    const shows = (c: RepeatCopy) => c.opacity > 0.004 && c.scale > 0.01
    const itself: RepeatDraw = { x: centre.x, y: centre.y, turn: 0, sx: 1, sy: 1, opacity: 1 }
    const draws: RepeatDraw[] = []
    if (r.layout === 'free') {
      // As composeRepeat: back to front as listed, the piece in its own place among them.
      for (const k of freeStack(r)) {
        if (k < 0) draws.push(itself)
        else if (copies[k] && shows(copies[k])) draws.push(draw(copies[k]))
      }
    } else {
      const outward = (r.layout === 'circle' || (r.layout === 'grid' && !!r.vanish)) && !r.behind
      const order = outward ? copies.map((c) => ({ c, at: 0 })) : copies.map((c, k) => ({ c, at: c.n ?? k })).sort((p, q) => q.at - p.at)
      for (const { c } of order) if (shows(c)) draws.push(draw(c))
      // Behind: the piece itself in front of its copies.
      if (r.behind) draws.push(itself)
    }
    out.push({ mask: source, cut: () => cutter.cut(source), bw, bh, draws })
  }
  return out
}

/**
 * Where Repeat's piece is, in the mask frame's fractions: the middle of what
 * its mask covers, as the copies are measured from (composeRepeat). For the
 * path's start, on the photo.
 */
export function pieceCentreOf(m: MaskShape): RepeatPoint {
  const b = pieceBoxOf(m)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** The box round the piece a mask cuts out, fractions of the mask's frame: its selection's cells, or its outline. */
export function pieceBoxOf(m: MaskShape): { x: number; y: number; width: number; height: number } {
  const r = m.raster
  if (r) {
    const grid = decodeRaster(r)
    let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++)
        if (grid[y * r.w + x]) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
    if (x1 >= 0) return { x: r.x + (x0 / r.w) * r.width, y: r.y + (y0 / r.h) * r.height, width: ((x1 + 1 - x0) / r.w) * r.width, height: ((y1 + 1 - y0) / r.h) * r.height }
  }
  const xs = m.outline.map((p) => p.x)
  const ys = m.outline.map((p) => p.y)
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}
