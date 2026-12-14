/**
 * The two sides of what a curve was drawn along (a road, a river, a wall):
 * found from the photo, so a streak drawn from the curve can take its shape
 * — how wide it is all the way along, narrowing as it goes away — and keep
 * it when moved beside it (StreakShape.sides).
 *
 * Out from each point of the curve, square to it, every place is scored by
 * how different the colours just inside and just outside it are; each side
 * is then the run of places, one per point, that scores highest while
 * moving smoothly from point to point (dynamic programming), so a thin
 * line painted along a road, or a person on it, does not pull it in.
 */

type Pt = { x: number; y: number }

/** A picture to look in: RGB 0–1, row by row. */
export interface SidePicture {
  rgb: Float32Array
  width: number
  height: number
}

/** Points the sides are found at along the curve. */
export const SIDE_SAMPLES = 96

/** Evenly spaced along a polyline, n of them, with unit tangents. */
export function alongCurve(pts: Pt[], n: number): { p: Pt; t: Pt }[] {
  const lens = [0]
  for (let k = 1; k < pts.length; k++) lens.push(lens[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y))
  const total = lens[lens.length - 1]
  const at = (d: number): Pt => {
    let k = 1
    while (k < pts.length - 1 && lens[k] < d) k++
    const f = (d - lens[k - 1]) / Math.max(lens[k] - lens[k - 1], 1e-9)
    return { x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * f, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * f }
  }
  const ps = Array.from({ length: n }, (_, j) => at((total * j) / (n - 1)))
  // Tangents over a few samples, so a hand-drawn wobble does not turn them.
  return ps.map((p, j) => {
    const a = ps[Math.max(j - 2, 0)]
    const b = ps[Math.min(j + 2, n - 1)]
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { p, t: { x: (b.x - a.x) / l, y: (b.y - a.y) / l } }
  })
}

function sample(pic: SidePicture, x: number, y: number, out: number[]) {
  const xi = Math.min(Math.max(Math.round(x), 0), pic.width - 1)
  const yi = Math.min(Math.max(Math.round(y), 0), pic.height - 1)
  const i = (yi * pic.width + xi) * 3
  out[0] = pic.rgb[i]
  out[1] = pic.rgb[i + 1]
  out[2] = pic.rgb[i + 2]
}

/**
 * The sides of what `curve` runs along, in the picture's pixels: for each of
 * SIDE_SAMPLES points along it, how far out to its left (toward -normal...
 * the normal (-t.y, t.x) is "right") and right the sides are. `reach`: the
 * furthest a side is looked for, pixels. Null where nothing clear is found.
 */
export function findSides(pic: SidePicture, curve: Pt[], reach: number): { points: { p: Pt; t: Pt }[]; left: number[]; right: number[] } | null {
  // Looked for again from the middle of what was found, a few times: a curve
  // drawn along one edge of a road, or off its middle, settles in the middle
  // and finds the whole road.
  let got = findSidesOnce(pic, curve, reach)
  for (let round = 0; round < 3 && got; round++) {
    const g = got
    const middle = g.points.map(({ p, t }, k) => {
      const off = (g.right[k] - g.left[k]) / 2
      return { x: p.x - t.y * off, y: p.y + t.x * off }
    })
    const moved = g.points.reduce((m, { p }, k) => Math.max(m, Math.hypot(middle[k].x - p.x, middle[k].y - p.y)), 0)
    if (moved < 1.5) break
    got = findSidesOnce(pic, middle, reach) ?? g
    if (got === g) break
  }
  return got
}

function findSidesOnce(pic: SidePicture, curve: Pt[], reach: number): { points: { p: Pt; t: Pt }[]; left: number[]; right: number[] } | null {
  if (curve.length < 2) return null
  const n = SIDE_SAMPLES
  const points = alongCurve(curve, n)
  const R = Math.max(8, Math.round(reach))
  // How wide a stretch either side of a place is looked at.
  const win = Math.max(3, Math.round(R / 12))
  const len = R + win + 1
  const c = [0, 0, 0]
  // Colours out along the normal each way (0: right, 1: left), each averaged across a few pixels along the curve.
  const profile = (k: number, sign: number) => {
    const { p, t } = points[k]
    const nx = -t.y * sign
    const ny = t.x * sign
    const prof = new Float32Array(len * 3)
    for (let d = 0; d < len; d++) {
      for (let a = -1; a <= 1; a++) {
        sample(pic, p.x + nx * d + t.x * a * 1.5, p.y + ny * d + t.y * a * 1.5, c)
        for (let ch = 0; ch < 3; ch++) prof[d * 3 + ch] += c[ch] / 3
      }
    }
    return prof
  }
  const profs = [points.map((_, k) => profile(k, 1)), points.map((_, k) => profile(k, -1))]
  // The thing's own colour at each point: the middle of the colours just
  // either side of the curve (a thin line along it, a person, are outvoted),
  // then evened along it, as it changes slowly (asphalt to concrete).
  const core = Math.max(3, Math.round(R / 10))
  const own0 = points.map((_, k) => {
    const out = [0, 0, 0]
    for (let ch = 0; ch < 3; ch++) {
      const v: number[] = []
      for (const side of profs) for (let d = 0; d < core; d++) v.push(side[k][d * 3 + ch])
      v.sort((a, b) => a - b)
      out[ch] = v[v.length >> 1]
    }
    return out
  })
  const own = own0.map((_, k) =>
    [0, 1, 2].map((ch) => {
      const v = own0.slice(Math.max(0, k - 4), Math.min(n, k + 5)).map((o) => o[ch]).sort((a, b) => a - b)
      return v[v.length >> 1]
    }),
  )
  const TAU = 0.12
  const side = (which: number): number[] | null => {
    // How much like the thing each place is (1 alike, 0 not), then each
    // place scored by how alike the stretch inside it is and how unlike the
    // stretch outside: highest where the thing ends.
    const score: Float32Array[] = []
    for (let k = 0; k < n; k++) {
      const prof = profs[which][k]
      const o = own[k]
      const sum = new Float32Array(len + 1)
      for (let d = 0; d < len; d++) {
        const dr = prof[d * 3] - o[0]
        const dg = prof[d * 3 + 1] - o[1]
        const db = prof[d * 3 + 2] - o[2]
        const like = Math.exp(-(dr * dr + dg * dg + db * db) / (TAU * TAU))
        sum[d + 1] = sum[d] + like
      }
      const mean = (a: number, b: number) => (sum[b] - sum[a]) / Math.max(b - a, 1)
      const s = new Float32Array(R + 1).fill(-1)
      for (let d = 2; d <= R; d++) s[d] = (mean(Math.max(0, d - win), d) - mean(d, d + win)) * (1 - (0.2 * d) / R)
      score.push(s)
    }
    // The best smooth run: each point's place from the last's, a step costing
    // how far it moves out or in, against how strong its edge is.
    const span = Math.max(2, Math.round(R / 25))
    const cost = 0.6 / R
    const best: Float32Array[] = []
    const from: Int16Array[] = []
    for (let k = 0; k < n; k++) {
      const b = new Float32Array(R + 1).fill(-1e9)
      const f = new Int16Array(R + 1)
      for (let d = 2; d <= R; d++) {
        if (k === 0) {
          b[d] = score[k][d]
          continue
        }
        const prev = best[k - 1]
        let top = -1e9
        let at = d
        for (let e = Math.max(2, d - span); e <= Math.min(R, d + span); e++) {
          const v = prev[e] - cost * Math.abs(e - d)
          if (v > top) {
            top = v
            at = e
          }
        }
        b[d] = top + score[k][d]
        f[d] = at
      }
      best.push(b)
      from.push(f)
    }
    let d = 2
    for (let e = 2; e <= R; e++) if (best[n - 1][e] > best[n - 1][d]) d = e
    const out = new Array<number>(n)
    let strength = 0
    for (let k = n - 1; k >= 0; k--) {
      out[k] = d
      strength += score[k][d]
      d = from[k][d]
    }
    // Too faint all along: nothing there to follow.
    if (strength / n < 0.15) return null
    return out
  }
  const right = side(0)
  const left = side(1)
  if (!right || !left) return null
  return { points, left: smooth(left), right: smooth(right) }
}

/** Gently evened, so the sides run as smoothly as the thing does. */
function smooth(v: number[]): number[] {
  const n = v.length
  const med = v.map((_, k) => {
    const w = v.slice(Math.max(0, k - 3), Math.min(n, k + 4)).sort((a, b) => a - b)
    return w[w.length >> 1]
  })
  const even = med.map((_, k) => {
    let s = 0
    let c = 0
    for (let j = -3; j <= 3; j++) {
      const x = med[k + j]
      if (x === undefined) continue
      s += x
      c++
    }
    return s / c
  })
  // At its ends a side is least sure (a road running off the photo, or
  // ending, its sides spreading): held to the usual width just inside each end.
  const E = Math.min(6, Math.floor(n / 8))
  const F = Math.min(14, Math.floor(n / 4))
  if (E < 1 || F <= E) return even
  const usual = (ks: number[]) => {
    const v = ks.map((k) => even[k]).sort((x, y) => x - y)
    return v[v.length >> 1]
  }
  const head = usual(Array.from({ length: F - E }, (_, j) => E + j))
  const tail = usual(Array.from({ length: F - E }, (_, j) => n - 1 - E - j))
  return even.map((v, k) => (k < E ? head : k >= n - E ? tail : v))
}
