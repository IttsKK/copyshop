import { copyLook, copySpacing, type RepeatParams } from '../engine/repeatParams'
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

/**
 * Repeat spaced to the photo's own repeat (Fit to the pattern): how far apart
 * the subject's floors (or windows, posts) are along the way the copies go,
 * read in and below its piece (`box`, fractions of the frame), and each step
 * to the next copy a whole number of them, shrinking as the copies do, so
 * the copies carry the subject's rhythm on. A path from the piece is made as
 * long as those steps need (its shape kept); a line of copies has its
 * Spacing set. Null when it does not clearly repeat, or for other layouts.
 */
export function repeatPattern(
  bitmap: ImageBitmap,
  repeat: RepeatParams,
  box: { x: number; y: number; width: number; height: number },
  space: StreakSpace,
  photoFrame: Rect,
): { patch: Partial<RepeatParams>; repeats: number } | null {
  const isPath = repeat.layout === 'path' && repeat.pieceOnPath === 'start' && repeat.path.length > 0
  const isLine = repeat.layout === 'grid' && !repeat.vanish && (repeat.across === 0) !== (repeat.up === 0)
  if (!isPath && !isLine) return null
  const { frame } = space
  // Frame fractions to frame pixels (the photo's own), and back.
  const toF = (p: { x: number; y: number }) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const fromF = (q: { x: number; y: number }) => ({ x: q.x / frame.width, y: q.y / frame.height })
  const centre = toF({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
  const bw = box.width * frame.width
  const bh = box.height * frame.height
  // The way the copies go, unit, in frame pixels.
  let u: { x: number; y: number }
  if (isPath) {
    const p = toF(repeat.path[0])
    const l = Math.hypot(p.x - centre.x, p.y - centre.y)
    if (!(l > 1e-6)) return null
    u = { x: (p.x - centre.x) / l, y: (p.y - centre.y) / l }
  } else {
    const a = (((repeat.up !== 0 ? (repeat.up > 0 ? -90 : 90) : repeat.across >= 0 ? 0 : 180) + (repeat.angle ?? 0)) * Math.PI) / 180
    u = { x: Math.cos(a), y: Math.sin(a) }
  }
  const along = Math.abs(bw * u.x) + Math.abs(bh * u.y)
  const across = Math.abs(bw * u.y) + Math.abs(bh * u.x)
  // The photo, grey, at most 1400 on its long side.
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
  const lum = (q: { x: number; y: number }) => {
    const x = Math.round((frame.x + q.x - photoFrame.x) * sx)
    const y = Math.round((frame.y + q.y - photoFrame.y) * sy)
    if (x < 0 || y < 0 || x >= gw || y >= gh) return NaN
    const i = (y * gw + x) * 4
    return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
  }
  // Lines along the way the copies go, across the middle of the piece, read
  // back from its far side through it and on into the subject behind it
  // (more of its repeats, seen at nearly the same size), a grey pixel a step.
  const pxStep = 1 / Math.min(sx, sy)
  // About the piece's own length: further along, perspective changes the
  // spacing and the repeat blurs.
  const reach = along * 1.2
  const n = Math.floor(reach / pxStep)
  const far = { x: centre.x + (u.x * along) / 2, y: centre.y + (u.y * along) / 2 }
  const normal = { x: -u.y, y: u.x }
  const profiles: Float32Array[] = []
  for (let j = 0; j < 24; j++) {
    const off = across * (-0.3 + (0.6 * (j + 0.5)) / 24)
    const prof = new Float32Array(n)
    let ok = true
    for (let i = 0; i < n; i++) {
      const v = lum({ x: far.x + normal.x * off - u.x * i * pxStep, y: far.y + normal.y * off - u.y * i * pxStep })
      if (Number.isNaN(v)) {
        ok = false
        break
      }
      prof[i] = v
    }
    if (ok) profiles.push(prof)
  }
  if (profiles.length < 6 || n < 24) return null
  // Each line read as how sharply it changes (the floors' edges, not the
  // windows lit behind them), its slow changes taken off, so only its rhythm
  // is compared; and the flattest lines left out (sky beside the subject).
  const slow = Math.max(6, Math.round(n / 14))
  const lively = profiles
    .map((raw) => {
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
      return { hp, sd: Math.sqrt(vv / n) }
    })
    .sort((x, y) => y.sd - x.sd)
  profiles.length = 0
  for (const l of lively.slice(0, Math.max(6, Math.round(lively.length * 0.6)))) profiles.push(l.hp)
  // How alike each line is with itself moved by a lag, averaged.
  const lo = 4
  const hi = Math.floor(n / 2.2)
  if (hi <= lo + 2) return null
  const at = new Float32Array(hi + 2)
  for (let lag = lo - 1; lag <= hi + 1; lag++) {
    let sum = 0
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
      sum += ab / Math.sqrt(aa * bb + 1e-9)
    }
    at[lag] = sum / profiles.length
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
  const period = fine * pxStep
  const count = isPath ? Math.max(1, Math.round(repeat.count)) : Math.max(Math.abs(repeat.across), Math.abs(repeat.up))
  const scaleAt = (m: number) => (m <= 0 ? 1 : copyLook(repeat, m, count).scale)
  // The first step as it is now, at the piece's size: kept as near as can be,
  // made a whole number of repeats (the piece's box holds sky and a roof
  // too, so a step its whole length left the copies floating apart).
  const control = [centre, ...repeat.path.map(toF)]
  const line = isPath ? (repeat.straight ? straightPath(control, 16) : smoothPath(control, 16)) : []
  let length = 0
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y)
  const shares = Array.from({ length: count }, (_, m) => copySpacing(repeat, m + 1, count))
  const firstNow = isPath ? (length * shares[0]) / Math.max(shares.reduce((a, b) => a + b, 0), 1e-9) : along * shares[0]
  const unitNow = firstNow / ((scaleAt(0) + scaleAt(1)) / 2)
  const repeats = Math.max(1, Math.round(unitNow / period))
  const unit = repeats * period
  // Copy m's step from the one before, centre to centre: its repeats at the two copies' sizes.
  const gaps = Array.from({ length: count }, (_, m) => (unit * (scaleAt(m) + scaleAt(m + 1))) / 2)
  // Spacing runs straight from the first step to the last: fitted to them all.
  const xs = gaps.map((_, m) => (count > 1 ? m / (count - 1) : 0))
  const mx = xs.reduce((s, v) => s + v, 0) / count
  const mg = gaps.reduce((s, v) => s + v, 0) / count
  const slope = count > 1 ? xs.reduce((s, v, m) => s + (v - mx) * (gaps[m] - mg), 0) / Math.max(xs.reduce((s, v) => s + (v - mx) ** 2, 0), 1e-9) : 0
  const g0 = Math.max(mg - slope * mx, 1e-6)
  const g1 = Math.max(g0 + slope, 1e-6)
  if (isLine) {
    // A line of copies steps a piece's length times Spacing.
    const spacing: [number, number] = [Math.round((g0 / along) * 1000) / 1000, Math.round((g1 / along) * 1000) / 1000]
    return { patch: { spacing, ...(repeat.spacingUp ? { spacingUp: spacing } : {}) }, repeats }
  }
  // A path from the piece: its copies share its length by Spacing, so it is
  // made as long as the steps add up to, its shape kept.
  const spacing: [number, number] = [1, Math.round((g1 / g0) * 1000) / 1000]
  const total = gaps.reduce((s, v) => s + v, 0)
  if (!(length > 1e-6)) return null
  const grow = total / length
  const path = repeat.path.map((p) => {
    const q = toF(p)
    return fromF({ x: centre.x + (q.x - centre.x) * grow, y: centre.y + (q.y - centre.y) * grow })
  })
  return { patch: { spacing, path }, repeats }
}
