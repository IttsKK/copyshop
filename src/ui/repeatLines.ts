import { copyLook, copySpacing, copyStep, type RepeatParams } from '../engine/repeatParams'
import { smoothPath, straightPath } from '../engine/repeat'
import { streakVanish } from '../engine/streaks'
import { STREAK_DEFAULTS, type Rect } from '../engine/types'
import { matchStreakLines, type StreakSpace } from './streakLines'

/**
 * Repeat lined up with the photo: the subject's own straight edges found
 * round its piece (`box`, fractions of the frame masks are in), as a
 * streak's are (matchStreakLines), running the way the copies go; where they
 * meet is the copies' vanishing point (RepeatParams.vanish), so they carry
 * the subject on in its own perspective. Edges that do not meet (seen
 * straight on) turn the line of copies to run along them instead. Null when
 * no clear edges are found.
 */
export function repeatLineUp(
  bitmap: ImageBitmap,
  repeat: RepeatParams,
  box: { x: number; y: number; width: number; height: number },
  space: StreakSpace,
  photoFrame: Rect,
): { patch: Partial<RepeatParams>; edges: number } | null {
  const outline = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ]
  // The way the copies go, before any turn.
  const base = repeat.up !== 0 ? (repeat.up > 0 ? -90 : 90) : repeat.across >= 0 ? 0 : 180
  const probe = { ...STREAK_DEFAULTS, mode: 'trail' as const, seed: 1, outline, angle: base + (repeat.angle ?? 0) }
  const got = matchStreakLines(bitmap, probe, space, photoFrame)
  if (!got) return null
  const { frame, measure } = space
  const toS = (p: { x: number; y: number }) => ({ x: (frame.x + p.x * frame.width - measure.x) / measure.unit, y: (frame.y + p.y * frame.height - measure.y) / measure.unit })
  const fromS = (q: { x: number; y: number }) => ({ x: (q.x * measure.unit + measure.x - frame.x) / frame.width, y: (q.y * measure.unit + measure.y - frame.y) / frame.height })
  const rad = (got.angle * Math.PI) / 180
  const v = streakVanish(outline.map(toS), { x: Math.cos(rad), y: Math.sin(rad) }, got.converge ?? 0)
  const edges = got.guides.length
  if (v) return { patch: { layout: 'grid', vanish: fromS(v), angle: 0, ...(repeat.spacing ? {} : { spacing: [1, 1] }) }, edges }
  return { patch: { vanish: null, angle: Math.round((got.angle - base) * 10) / 10 }, edges }
}

type P2 = { x: number; y: number }

/**
 * How far apart the subject repeats (its floors, windows, posts) going way
 * `u` from its piece (frame pixels throughout; `along` and `across` the
 * piece's reach each way): lines read back from the piece's far side through
 * it, each as how sharply it changes (the floors' edges, not windows lit
 * behind them), slow changes taken off and the flattest lines (sky beside
 * the subject) left out; the clearest repeat among them, not two of it.
 * Null when it does not clearly repeat.
 */
function measurePeriod(bitmap: ImageBitmap, space: StreakSpace, photoFrame: Rect, centre: P2, u: P2, along: number, across: number): number | null {
  const { frame } = space
  const LONG = 1400
  const k = Math.min(1, LONG / Math.max(bitmap.width, bitmap.height))
  const gw = Math.max(16, Math.round(bitmap.width * k))
  const gh = Math.max(16, Math.round(bitmap.height * k))
  const c = new OffscreenCanvas(gw, gh)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, gw, gh)
  const px = ctx.getImageData(0, 0, gw, gh).data
  const sx = gw / photoFrame.width
  const sy = gh / photoFrame.height
  const lum = (q: P2) => {
    const x = Math.round((frame.x + q.x - photoFrame.x) * sx)
    const y = Math.round((frame.y + q.y - photoFrame.y) * sy)
    if (x < 0 || y < 0 || x >= gw || y >= gh) return NaN
    const i = (y * gw + x) * 4
    return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
  }
  const pxStep = 1 / Math.min(sx, sy)
  // About the piece's own length: further along, perspective changes the spacing and the repeat blurs.
  const n = Math.floor((along * 1.2) / pxStep)
  if (n < 24) return null
  const far = { x: centre.x + (u.x * along) / 2, y: centre.y + (u.y * along) / 2 }
  const normal = { x: -u.y, y: u.x }
  const slow = Math.max(6, Math.round(n / 14))
  const lines: { hp: Float32Array; sd: number }[] = []
  for (let j = 0; j < 24; j++) {
    const off = across * (-0.3 + (0.6 * (j + 0.5)) / 24)
    const raw = new Float32Array(n)
    let ok = true
    for (let i = 0; i < n; i++) {
      const v = lum({ x: far.x + normal.x * off - u.x * i * pxStep, y: far.y + normal.y * off - u.y * i * pxStep })
      if (Number.isNaN(v)) {
        ok = false
        break
      }
      raw[i] = v
    }
    if (!ok) continue
    const p = new Float32Array(n)
    for (let i = 1; i < n - 1; i++) p[i] = Math.abs(raw[i + 1] - raw[i - 1])
    p[0] = p[1]
    p[n - 1] = p[n - 2]
    const sum = new Float64Array(n + 1)
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + p[i]
    const hp = new Float32Array(n)
    let vv = 0
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - slow)
      const b = Math.min(n, i + slow + 1)
      hp[i] = p[i] - (sum[b] - sum[a]) / (b - a)
      vv += hp[i] * hp[i]
    }
    lines.push({ hp, sd: Math.sqrt(vv / n) })
  }
  if (lines.length < 6) return null
  lines.sort((x, y) => y.sd - x.sd)
  const profiles = lines.slice(0, Math.max(6, Math.round(lines.length * 0.6))).map((l) => l.hp)
  const lo = 4
  const hi = Math.floor(n / 2.2)
  if (hi <= lo + 2) return null
  const at = new Float32Array(hi + 2)
  for (let lag = lo - 1; lag <= hi + 1; lag++) {
    let total = 0
    for (const p of profiles) {
      const m = n - lag
      let ma = 0
      let mb = 0
      for (let i = 0; i < m; i++) {
        ma += p[i]
        mb += p[i + lag]
      }
      ma /= m
      mb /= m
      let ab = 0
      let aa = 0
      let bb = 0
      for (let i = 0; i < m; i++) {
        const a = p[i] - ma
        const b = p[i + lag] - mb
        ab += a * b
        aa += a * a
        bb += b * b
      }
      total += ab / Math.sqrt(aa * bb + 1e-9)
    }
    at[lag] = total / profiles.length
  }
  // True peaks only, each by how far it stands above the dip before it
  // (likeness falls away from a lag of 0 on its own): the clearest, then the
  // shortest nearly as clear, the repeat itself, not two of it.
  const peaks: { l: number; rise: number }[] = []
  let dip = at[lo]
  for (let l = lo + 1; l < hi; l++) {
    dip = Math.min(dip, at[l])
    if (at[l] > at[l - 1] && at[l] >= at[l + 1] && at[l] > 0) {
      peaks.push({ l, rise: at[l] - dip })
      dip = at[l]
    }
  }
  if (!peaks.length) return null
  const best = peaks.reduce((a, b) => (b.rise > a.rise ? b : a))
  if (best.rise < 0.12) return null
  const lag = (peaks.find((q) => q.rise >= best.rise * 0.75) ?? best).l
  const a0 = at[lag - 1]
  const a2 = at[lag + 1]
  const d = a0 - 2 * at[lag] + a2
  const fine = d < 0 ? lag + Math.max(-0.5, Math.min(0.5, (0.5 * (a0 - a2)) / d)) : lag
  return fine * pxStep
}

/** The piece's middle and reach, and a frame-fraction ↔ frame-pixel pair. */
function pieceFrame(box: { x: number; y: number; width: number; height: number }, space: StreakSpace) {
  const { frame } = space
  const toF = (p: P2) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const fromF = (q: P2) => ({ x: q.x / frame.width, y: q.y / frame.height })
  return { toF, fromF, centre: toF({ x: box.x + box.width / 2, y: box.y + box.height / 2 }), bw: box.width * frame.width, bh: box.height * frame.height }
}

/** A line of copies' way before any turn, degrees (up, down, right or left). */
const lineBase = (r: RepeatParams) => (r.up !== 0 ? (r.up > 0 ? -90 : 90) : r.across >= 0 ? 0 : 180)

/** A path from the piece's control points and length, frame pixels. */
function pathLine(r: RepeatParams, centre: P2, toF: (p: P2) => P2) {
  const control = [centre, ...r.path.map(toF)]
  const line = r.straight ? straightPath(control, 16) : smoothPath(control, 16)
  let length = 0
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y)
  return length
}

/**
 * The step from the piece to its first copy as it is now, at the piece's
 * size, frame pixels: what Fit to the pattern keeps as near as it can.
 */
function firstStepNow(r: RepeatParams, box: { x: number; y: number; width: number; height: number }, space: StreakSpace): number | null {
  const { toF, centre, bw, bh } = pieceFrame(box, space)
  if (r.layout === 'path' && r.path.length) {
    const count = Math.max(1, Math.round(r.count))
    const shares = Array.from({ length: count }, (_, m) => copySpacing(r, m + 1, count))
    const first = (pathLine(r, centre, toF) * shares[0]) / Math.max(shares.reduce((a, b) => a + b, 0), 1e-9)
    const s1 = copyLook(r, 1, count).scale
    return first / ((1 + s1) / 2)
  }
  if (r.layout === 'grid' && (r.across === 0) !== (r.up === 0)) {
    const count = Math.max(Math.abs(r.across), Math.abs(r.up))
    if (r.vanish) {
      const V = toF(r.vanish)
      const D = Math.hypot(V.x - centre.x, V.y - centre.y)
      const u = { x: (V.x - centre.x) / Math.max(D, 1e-6), y: (V.y - centre.y) / Math.max(D, 1e-6) }
      const h = Math.abs((bw / 2) * u.x) + Math.abs((bh / 2) * u.y)
      if (r.perStep) return D * (1 - r.perStep)
      if (D <= h * 1.05) return null
      const near = (D - h) / (D + h)
      return D * copySpacing(r, 1, count) * (1 - near)
    }
    const a = ((lineBase(r) + (r.angle ?? 0)) * Math.PI) / 180
    const along = Math.abs(bw * Math.cos(a)) + Math.abs(bh * Math.sin(a))
    return along * copyStep(r, 1, count)
  }
  return null
}

/**
 * Repeat spaced to the photo's own repeat (Fit to the pattern): how far apart
 * the subject's floors (or windows, posts) are along the way the copies go,
 * read in its piece (`box`, fractions of the frame), and the step to the
 * first copy (`stepNow`, frame pixels; as it is, if not given) made a whole
 * number of them, each step after shrinking as the copies do, so they carry
 * the subject's rhythm on. In perspective (a line toward a point) each copy
 * is the one before made smaller about the point, so its floors shrink at
 * the subject's own rate. A path from the piece is made as long as its steps
 * need (its shape kept); a line of copies has its Spacing set. Null when it
 * does not clearly repeat, or for other layouts.
 */
export function repeatPattern(
  bitmap: ImageBitmap,
  repeat: RepeatParams,
  box: { x: number; y: number; width: number; height: number },
  space: StreakSpace,
  photoFrame: Rect,
  stepNow?: number,
): { patch: Partial<RepeatParams>; repeats: number } | null {
  const isPath = repeat.layout === 'path' && repeat.pieceOnPath === 'start' && repeat.path.length > 0
  const isLine = repeat.layout === 'grid' && (repeat.across === 0) !== (repeat.up === 0)
  if (!isPath && !isLine) return null
  const { toF, fromF, centre, bw, bh } = pieceFrame(box, space)
  let u: P2
  let V: P2 | null = null
  if (isPath) {
    const p = toF(repeat.path[0])
    const l = Math.hypot(p.x - centre.x, p.y - centre.y)
    if (!(l > 1e-6)) return null
    u = { x: (p.x - centre.x) / l, y: (p.y - centre.y) / l }
  } else if (repeat.vanish) {
    V = toF(repeat.vanish)
    const D = Math.hypot(V.x - centre.x, V.y - centre.y)
    if (!(D > 1e-6)) return null
    u = { x: (V.x - centre.x) / D, y: (V.y - centre.y) / D }
  } else {
    const a = ((lineBase(repeat) + (repeat.angle ?? 0)) * Math.PI) / 180
    u = { x: Math.cos(a), y: Math.sin(a) }
  }
  const along = Math.abs(bw * u.x) + Math.abs(bh * u.y)
  const across = Math.abs(bw * u.y) + Math.abs(bh * u.x)
  const period = measurePeriod(bitmap, space, photoFrame, centre, u, along, across)
  if (!period) return null
  const now = stepNow ?? firstStepNow(repeat, box, space) ?? along
  const repeats = Math.max(1, Math.round(now / period))
  const unit = repeats * period
  const count = isPath ? Math.max(1, Math.round(repeat.count)) : Math.max(Math.abs(repeat.across), Math.abs(repeat.up))
  if (V) {
    // Toward the point: each copy the one before made smaller about it by f,
    // the first step `unit` (Spacing's share of how far a piece's length is
    // from the point: see laidOut). The same at every step: the floors
    // shrink with the subject's own perspective.
    const D = Math.hypot(V.x - centre.x, V.y - centre.y)
    const h = Math.abs((bw / 2) * u.x) + Math.abs((bh / 2) * u.y)
    if (D <= h * 1.05 || unit >= D) return null
    const near = (D - h) / (D + h)
    const sp = Math.round((unit / (D * (1 - near))) * 1000) / 1000
    // Each copy's size from the one before, outright, so reshaping the selection keeps every copy where it is.
    const perStep = Math.round((1 - unit / D) * 100000) / 100000
    return { patch: { spacing: [sp, sp], perStep, ...(repeat.spacingUp ? { spacingUp: [sp, sp] as [number, number] } : {}) }, repeats }
  }
  const scaleAt = (m: number) => (m <= 0 ? 1 : copyLook(repeat, m, count).scale)
  // Copy m's step from the one before, centre to centre: its repeats at the two copies' sizes.
  const gaps = Array.from({ length: count }, (_, m) => (unit * (scaleAt(m) + scaleAt(m + 1))) / 2)
  // Spacing runs straight from the first step to the last: fitted to them all.
  const xs = gaps.map((_, m) => (count > 1 ? m / (count - 1) : 0))
  const mx = xs.reduce((a, v) => a + v, 0) / count
  const mg = gaps.reduce((a, v) => a + v, 0) / count
  const slope = count > 1 ? xs.reduce((a, v, m) => a + (v - mx) * (gaps[m] - mg), 0) / Math.max(xs.reduce((a, v) => a + (v - mx) ** 2, 0), 1e-9) : 0
  const g0 = Math.max(mg - slope * mx, 1e-6)
  const g1 = Math.max(g0 + slope, 1e-6)
  if (isLine) {
    // A line of copies steps a piece's length times Spacing.
    const spacing: [number, number] = [Math.round((g0 / along) * 1000) / 1000, Math.round((g1 / along) * 1000) / 1000]
    // Steps that shrink with the copies: not even gaps.
    return { patch: { spacing, evenGaps: undefined, ...(repeat.spacingUp ? { spacingUp: spacing } : {}) }, repeats }
  }
  // A path from the piece: its copies share its length by Spacing, so it is
  // made as long as the steps add up to, its shape kept.
  const length = pathLine(repeat, centre, toF)
  if (!(length > 1e-6)) return null
  const grow = gaps.reduce((a, v) => a + v, 0) / length
  const path = repeat.path.map((p) => {
    const q = toF(p)
    return fromF({ x: centre.x + (q.x - centre.x) * grow, y: centre.y + (q.y - centre.y) * grow })
  })
  return { patch: { spacing: [1, Math.round((g1 / g0) * 1000) / 1000], path }, repeats }
}

/**
 * Fit to the pattern in full: the copies first run the way the subject does
 * (its own straight edges, as Line up with the photo finds them) — toward
 * where its edges meet, in perspective, as a line of copies; or along them,
 * the path or line turned that way — then spaced to its repeat, the step to
 * the first copy kept as near as it was. `how` says which.
 */
export function repeatFitToPattern(
  bitmap: ImageBitmap,
  repeat: RepeatParams,
  box: { x: number; y: number; width: number; height: number },
  space: StreakSpace,
  photoFrame: Rect,
): { patch: Partial<RepeatParams>; repeats: number; how: 'perspective' | 'along' | 'as-is' } | null {
  const step = firstStepNow(repeat, box, space) ?? undefined
  let next: RepeatParams = repeat
  let how: 'perspective' | 'along' | 'as-is' = 'as-is'
  let lined: Partial<RepeatParams> = {}
  const isPath = repeat.layout === 'path' && repeat.pieceOnPath === 'start' && repeat.path.length > 0
  if (!repeat.vanish) {
    // The way it goes now, as a line's way and turn, for the edges to be looked for near.
    const { toF, fromF, centre } = pieceFrame(box, space)
    let probe = repeat
    if (isPath) {
      const p = toF(repeat.path[0])
      const deg = (Math.atan2(p.y - centre.y, p.x - centre.x) * 180) / Math.PI
      probe = { ...repeat, layout: 'grid', across: 0, up: 1, angle: deg + 90 }
    }
    const got = repeatLineUp(bitmap, probe, box, space, photoFrame)
    if (got?.patch.vanish) {
      // In perspective: a line of copies toward the point, as many as there
      // were; sized by the perspective alone (a size set first to last was
      // standing in for it, and would shrink them twice); each in front of the
      // one before, so its floors cover the roof of the one below.
      const count = isPath ? Math.max(1, Math.round(repeat.count)) : Math.max(Math.abs(repeat.across), Math.abs(repeat.up))
      lined = isPath
        ? { layout: 'grid', across: 0, up: count, both: false, vanish: got.patch.vanish, angle: 0, size: [1, 1], behind: false }
        : { vanish: got.patch.vanish, angle: 0, size: [1, 1], behind: false }
      how = 'perspective'
    } else if (got && typeof got.patch.angle === 'number') {
      if (isPath && repeat.path.length === 1) {
        // A straight path from the piece turned along the edges, as long as it was
        // (the probe's way is up, -90°, turned by the angle found).
        const p = toF(repeat.path[0])
        const len = Math.hypot(p.x - centre.x, p.y - centre.y)
        const a = ((-90 + got.patch.angle) * Math.PI) / 180
        lined = { path: [fromF({ x: centre.x + Math.cos(a) * len, y: centre.y + Math.sin(a) * len })] }
        how = 'along'
      } else if (!isPath) {
        lined = { angle: got.patch.angle }
        how = 'along'
      }
    }
    next = { ...repeat, ...lined } as RepeatParams
  }
  const fit = repeatPattern(bitmap, next, box, space, photoFrame, step)
  if (!fit) return null
  return { patch: { ...lined, ...fit.patch }, repeats: fit.repeats, how }
}
