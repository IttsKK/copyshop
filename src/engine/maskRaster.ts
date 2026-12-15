import type { MaskRaster, Rect } from './types'

/**
 * A subject mask kept as the selection itself, a grid of in and out, rather
 * than an outline: a subject in pieces, or with holes (a building behind a
 * tree), is exactly what was selected, with no lines joining the pieces.
 * Stored as run lengths (out first, then in, alternating) in base64 varints,
 * a few kilobytes for a photo-sized grid.
 */

/** The longest side a selection is kept at. */
export const RASTER_SIDE = 800

export function encodeRaster(grid: Uint8Array, w: number, h: number): string {
  const bytes: number[] = []
  const put = (n: number) => {
    while (n >= 128) {
      bytes.push((n & 127) | 128)
      n >>>= 7
    }
    bytes.push(n)
  }
  let value = 0
  let run = 0
  for (let i = 0; i < w * h; i++) {
    const v = grid[i] ? 1 : 0
    if (v === value) run++
    else {
      put(run)
      value = v
      run = 1
    }
  }
  put(run)
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.slice(i, i + 8192))
  return btoa(s)
}

export function decodeRaster(r: Pick<MaskRaster, 'w' | 'h' | 'runs'>): Uint8Array {
  const out = new Uint8Array(r.w * r.h)
  const bin = atob(r.runs)
  let i = 0
  let at = 0
  let value = 0
  while (i < bin.length && at < out.length) {
    let n = 0
    let shift = 0
    let b: number
    do {
      b = bin.charCodeAt(i++)
      n |= (b & 127) << shift
      shift += 7
    } while (b & 128 && i < bin.length)
    if (value) out.fill(1, at, Math.min(out.length, at + n))
    at += n
    value = 1 - value
  }
  return out
}

/** The grid at most `side` long, each cell in if most of what it covers is. */
export function shrinkGrid(grid: Uint8Array, w: number, h: number, side = RASTER_SIDE): { grid: Uint8Array; w: number; h: number } {
  const k = Math.min(1, side / Math.max(w, h))
  if (k >= 1) return { grid, w, h }
  const W = Math.max(1, Math.round(w * k))
  const H = Math.max(1, Math.round(h * k))
  const out = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor((y * h) / H)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H))
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor((x * w) / W)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W))
      let on = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) on += grid[yy * w + xx]
      out[y * W + x] = on * 2 >= (x1 - x0) * (y1 - y0) ? 1 : 0
    }
  }
  return { grid: out, w: W, h: H }
}

/** What the selection covers, in fractions of its own grid; null when empty. */
export function rasterBounds(grid: Uint8Array, w: number, h: number): Rect | null {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (grid[y * w + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  return { x: x0 / w, y: y0 / h, width: (x1 + 1 - x0) / w, height: (y1 + 1 - y0) / h }
}

/** A quick fingerprint of a raster, for telling one apart from another without comparing it whole. */
/**
 * How much two selections cover the same place: what both cover over what
 * either does (0..1), read on a grid of up to `side` across the frame. A
 * sharper edge on the same thing is near 1; another part of the photo is far
 * from it.
 */
export function rasterOverlap(a: Pick<MaskRaster, 'w' | 'h' | 'runs' | 'x' | 'y' | 'width' | 'height'>, b: Pick<MaskRaster, 'w' | 'h' | 'runs' | 'x' | 'y' | 'width' | 'height'>, side = 200): number {
  const ga = decodeRaster(a)
  const gb = decodeRaster(b)
  const at = (r: typeof a, g: Uint8Array, u: number, v: number) => {
    const x = Math.floor(((u - r.x) / r.width) * r.w)
    const y = Math.floor(((v - r.y) / r.height) * r.h)
    return x >= 0 && y >= 0 && x < r.w && y < r.h && g[y * r.w + x] ? 1 : 0
  }
  let both = 0
  let either = 0
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const u = (i + 0.5) / side
      const v = (j + 0.5) / side
      const ia = at(a, ga, u, v)
      const ib = at(b, gb, u, v)
      both += ia & ib
      either += ia | ib
    }
  return either ? both / either : 1
}

export function rasterKey(r: MaskRaster): string {
  let h = 2166136261
  const all = `${r.runs}|${r.paintIn ?? ''}|${r.paintSure ?? ''}|${r.paintOut ?? ''}`
  for (let i = 0; i < all.length; i++) h = Math.imul(h ^ all.charCodeAt(i), 16777619)
  return `${r.w}x${r.h}:${all.length}:${(h >>> 0).toString(36)}:${r.x},${r.y},${r.width},${r.height}`
}

/**
 * A selection made into points: the edge of its largest piece, followed
 * round, as an outline mask drawn by hand has. In the fractions the
 * raster's own x, y, width and height are in (the frame masks are kept in).
 * What was painted in counts as in, what was painted out as out. Holes, and
 * pieces apart from the largest, cannot be one outline: `pieces` says how
 * many were left out. Null when nothing is selected.
 *
 * The edge is traced where the selection crosses half-way between a cell
 * in and the one beside it out (marching squares at the 0.5 level), so it
 * runs through the cells' sides, not round their stair-stepped corners;
 * then cut down to the fewest points that stay within `tolerance` cells of
 * it (Douglas-Peucker), and a corner the tracing had cut off (a sign's
 * letter, a roof) put back where its two sides meet. Thin parts, a ski or
 * a pole a cell or two across, keep their own points; a smooth curve needs
 * few. Over `maxPoints`, the tolerance is let out until it fits. It used to
 * follow the cells' corners and be cut to 80 points at most, no two closer
 * than 1% of the selection apart, which lost skis and poles and rounded
 * every corner (Dec 8).
 */
export function rasterToPoints(r: MaskRaster, maxPoints = 500, tolerance?: number): { points: { x: number; y: number }[]; pieces: number; holes: boolean } | null {
  const { w, h } = r
  const grid = decodeRaster(r)
  const layer = (runs: string | undefined) => (runs ? decodeRaster({ w, h, runs }) : null)
  const paintIn = layer(r.paintIn)
  const paintSure = layer(r.paintSure)
  const paintOut = layer(r.paintOut)
  for (let i = 0; i < grid.length; i++) {
    if (paintIn?.[i] || paintSure?.[i]) grid[i] = 1
    if (paintOut?.[i]) grid[i] = 0
  }
  // The pieces (side by side counts as joined, corner to corner does not).
  const piece = new Int32Array(w * h).fill(-1)
  const sizes: number[] = []
  const stack: number[] = []
  for (let s = 0; s < grid.length; s++) {
    if (!grid[s] || piece[s] >= 0) continue
    const id = sizes.length
    let n = 0
    piece[s] = id
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()!
      n++
      const x = i % w
      const y = (i - x) / w
      if (x > 0 && grid[i - 1] && piece[i - 1] < 0) (piece[i - 1] = id), stack.push(i - 1)
      if (x < w - 1 && grid[i + 1] && piece[i + 1] < 0) (piece[i + 1] = id), stack.push(i + 1)
      if (y > 0 && grid[i - w] && piece[i - w] < 0) (piece[i - w] = id), stack.push(i - w)
      if (y < h - 1 && grid[i + w] && piece[i + w] < 0) (piece[i + w] = id), stack.push(i + w)
    }
    sizes.push(n)
  }
  if (!sizes.length) return null
  const keep = sizes.indexOf(Math.max(...sizes))
  // Specks don't count as pieces left out.
  const pieces = sizes.filter((n, id) => id !== keep && n >= Math.max(4, sizes[keep] * 0.01)).length
  const traced = traceEdge(piece, keep, w, h)
  // Holes: cells out that the piece closes round (out cells not reached from the edge).
  let holes = false
  {
    const seen = new Uint8Array(w * h)
    const q: number[] = []
    for (let i = 0; i < w; i++) q.push(i, (h - 1) * w + i)
    for (let j = 0; j < h; j++) q.push(j * w, j * w + w - 1)
    while (q.length) {
      const i = q.pop()!
      if (seen[i] || piece[i] === keep) continue
      seen[i] = 1
      const cx = i % w
      if (cx > 0) q.push(i - 1)
      if (cx < w - 1) q.push(i + 1)
      if (i >= w) q.push(i - w)
      if (i < w * (h - 1)) q.push(i + w)
    }
    for (let i = 0; i < w * h && !holes; i++) if (!seen[i] && piece[i] !== keep) holes = true
  }
  // How close: within 0.7 of a cell for a small piece (a sign's letter keeps
  // its shape), letting out to 1.4 for a big one, whose edge wobbles a cell
  // either way all along it: followed that closely, a skier took 741 points.
  let tol = tolerance ?? Math.min(1.4, Math.max(0.7, Math.sqrt(sizes[keep]) / 250))
  let points = outlineFrom(traced, tol)
  while (points.length > maxPoints && tol < Math.max(w, h)) points = outlineFrom(traced, (tol *= 1.3))
  return {
    points: points.map((p) => ({ x: r.x + (p.x / w) * r.width, y: r.y + (p.y / h) * r.height })),
    pieces,
    holes,
  }
}

/**
 * The edge of piece `keep`, in cells (a cell's corners at whole numbers):
 * walked round with the piece on the right (y down), each step along a
 * cell's side kept as that side's middle, where the 0.5 level between the
 * cell in and the one out crosses it.
 */
export function traceEdge(piece: Int32Array, keep: number, w: number, h: number): { x: number; y: number }[] {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && piece[y * w + x] === keep
  const first = piece.indexOf(keep)
  const sx = first % w
  const sy = (first - sx) / w
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const // east, south, west, north
  // The cells ahead on the right and on the left of a corner, going each way.
  const ahead = (x: number, y: number, d: number): [boolean, boolean] =>
    d === 0 ? [inside(x, y), inside(x, y - 1)] : d === 1 ? [inside(x - 1, y), inside(x, y)] : d === 2 ? [inside(x - 1, y - 1), inside(x - 1, y)] : [inside(x, y - 1), inside(x - 1, y - 1)]
  const out: { x: number; y: number }[] = []
  let x = sx
  let y = sy
  let d = 0
  for (let guard = 0; guard < 8 * (w + 1) * (h + 1); guard++) {
    const [right, left] = ahead(x, y, d)
    d = !right ? (d + 1) % 4 : left ? (d + 3) % 4 : d
    out.push({ x: x + DIRS[d][0] / 2, y: y + DIRS[d][1] / 2 })
    x += DIRS[d][0]
    y += DIRS[d][1]
    if (x === sx && y === sy) break
  }
  return out
}

/**
 * A traced edge cut down to within `tol` cells: first only a little (a
 * third of a cell, so each corner the tracing cut is still its own short
 * edge), its corners put back (squareCorners), then to `tol`. A stair step
 * on a shallow slope put back as a corner is within half a cell of the
 * slope, and goes again in the last cut; a real corner is far from any
 * line past it, and stays.
 */
function outlineFrom(traced: { x: number; y: number }[], tol: number): { x: number; y: number }[] {
  const pts = simplifyClosed(squareCorners(simplifyClosed(traced, 0.3), tol), tol)
  return pts.length >= 3 ? pts : traced.slice(0, 3)
}

/**
 * Corners put back: tracing through the cells' sides cuts each square
 * corner by half a cell, a short edge between two long ones. Where the
 * long ones' lines meet close by, the short one goes and that meeting
 * point takes its place. The end of a thin part (its sides parallel, or
 * meeting far off) keeps its short edge.
 */
function squareCorners(pts: { x: number; y: number }[], tol: number): { x: number; y: number }[] {
  const n = pts.length
  if (n < 5) return pts
  const SHORT = 1.6
  const near = Math.max(1.2, tol * 1.5)
  const len = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y)
  const at = (i: number) => pts[((i % n) + n) % n]
  // Each short edge i–(i+1) between long ones: where its neighbours' lines meet, if close by. Round the loop (the last edge joins the first).
  const meet = new Map<number, { x: number; y: number }>()
  for (let i = 0; i < n; i++) {
    if (meet.has((i - 1 + n) % n)) continue
    const a = at(i - 1)
    const b = at(i)
    const c = at(i + 1)
    const d = at(i + 2)
    if (len(b, c) > SHORT || len(a, b) <= SHORT * 2 || len(c, d) <= SHORT * 2) continue
    const r = { x: b.x - a.x, y: b.y - a.y }
    const q = { x: d.x - c.x, y: d.y - c.y }
    const den = r.x * q.y - r.y * q.x
    if (Math.abs(den) < 1e-9) continue
    const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den
    const p = { x: a.x + r.x * t, y: a.y + r.y * t }
    if (len(p, { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }) <= near) meet.set(i, p)
  }
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < n; i++) {
    if (meet.has((i - 1 + n) % n)) continue // the second end of a corner put back
    out.push(meet.get(i) ?? pts[i])
  }
  return out
}

/** A closed outline with the points that stray less than `tolerance` from the line past them taken out (Douglas-Peucker). */
function simplifyClosed(pts: { x: number; y: number }[], tolerance: number): { x: number; y: number }[] {
  if (pts.length <= 4) return pts
  // Split at the point furthest from the first, and simplify each half as an open line.
  let far = 0
  let best = -1
  for (let i = 1; i < pts.length; i++) {
    const dd = (pts[i].x - pts[0].x) ** 2 + (pts[i].y - pts[0].y) ** 2
    if (dd > best) (best = dd), (far = i)
  }
  const open = (a: { x: number; y: number }[]): { x: number; y: number }[] => {
    const keep = new Uint8Array(a.length)
    keep[0] = keep[a.length - 1] = 1
    const span: [number, number][] = [[0, a.length - 1]]
    while (span.length) {
      const [i, j] = span.pop()!
      const ax = a[i].x
      const ay = a[i].y
      const dx = a[j].x - ax
      const dy = a[j].y - ay
      const len = Math.hypot(dx, dy) || 1
      let worst = -1
      let at = -1
      for (let k = i + 1; k < j; k++) {
        const dist = Math.abs((a[k].x - ax) * dy - (a[k].y - ay) * dx) / len
        if (dist > worst) (worst = dist), (at = k)
      }
      if (at >= 0 && worst > tolerance) {
        keep[at] = 1
        span.push([i, at], [at, j])
      }
    }
    return a.filter((_, k) => keep[k])
  }
  const one = open(pts.slice(0, far + 1))
  const two = open([...pts.slice(far), pts[0]])
  return [...one, ...two.slice(1, -1)]
}
