import { maskCoverage } from '../engine/maskCover'
import { decodeRaster } from '../engine/maskRaster'
import { maskKind } from '../engine/maskShapes'
import type { MaskRaster, MaskShape, Rect } from '../engine/types'
import { gridOutline, type StreakSpace } from './streakSubject'
import { spread } from '../ml/trace'

type Point = { x: number; y: number }

/** Gaps a keyed subject's silhouette closes over (fraction of the short side): a lattice's open panels. */
const SILHOUETTE = 0.015

/** A grid with its gaps up to `r` cells closed (out, then back in) and every hole it encloses filled. */
function silhouette(grid: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const g = Uint8Array.from(grid)
  spread(g, w, h, r)
  // Holes: what the outside can't reach.
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const seed = (i: number) => {
    if (!g[i] && !outside[i]) {
      outside[i] = 1
      stack.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    seed(x)
    seed((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    seed(y * w)
    seed(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w
    const y = (i / w) | 0
    if (x > 0) seed(i - 1)
    if (x < w - 1) seed(i + 1)
    if (y > 0) seed(i - w)
    if (y < h - 1) seed(i + w)
  }
  for (let i = 0; i < g.length; i++) g[i] = outside[i] ? 0 : 1
  spread(g, w, h, -r)
  return g
}

/** The longest side a subject's cover is worked out at: plenty for an outline of SUBJECT_POINTS. */
const SIDE = 640

/** A raster's runs (cells, or its painting) taken to a w by h grid, nearest cell. */
function resample(r: MaskRaster, runs: string | undefined, w: number, h: number): Uint8Array | null {
  if (!runs) return null
  const src = decodeRaster({ w: r.w, h: r.h, runs })
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(r.h - 1, Math.floor(((y + 0.5) / h) * r.h)) * r.w
    for (let x = 0; x < w; x++) out[y * w + x] = src[sy + Math.min(r.w - 1, Math.floor(((x + 0.5) / w) * r.w))]
  }
  return out
}

/**
 * Where a streak starts round its subject, from what the subject really
 * covers: a drawn outline as drawn, a selection as selected and painted, and
 * either shaped by its tone key, read from the photo as the render reads it
 * (maskCover.ts). Taken in by `inset` (out, below 0) and traced as
 * subjectOutline does. Null when nothing is left, or the photo is not there
 * for a key to read.
 *
 * `photo` is the photo as opened, `photoFrame` where it lies and `space` the
 * frame masks and streaks are kept in (see App's photoFrameOf and streakSpace).
 */
export function keyedSubjectOutline(m: MaskShape, inset: number, photo: ImageBitmap | null, photoFrame: Rect, space: StreakSpace): Point[] | null {
  const kind = maskKind(m)
  if (kind !== 'outline' && kind !== 'subject') return null
  const sf = space.frame
  const keyed = m.key !== 'off'
  if (keyed && !photo) return null
  // The box worked over: the selection's own, or round the outline with room
  // for the band a key at the edge reaches past it.
  let box: Rect
  if (m.raster) box = { x: m.raster.x, y: m.raster.y, width: m.raster.width, height: m.raster.height }
  else {
    const xs = m.outline.map((p) => p.x)
    const ys = m.outline.map((p) => p.y)
    const room = keyed && m.keyAt === 'edge' ? ((m.keyBand ?? 0.01) * Math.min(sf.width, sf.height)) / sf.width + 0.005 : 0.005
    const x0 = Math.max(0, Math.min(...xs) - room)
    const y0 = Math.max(0, Math.min(...ys) - room * (sf.width / sf.height))
    const x1 = Math.min(1, Math.max(...xs) + room)
    const y1 = Math.min(1, Math.max(...ys) + room * (sf.width / sf.height))
    if (x1 <= x0 || y1 <= y0) return null
    box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }
  const bw = box.width * sf.width
  const bh = box.height * sf.height
  const scale = Math.min(SIDE / Math.max(bw, bh), m.raster ? m.raster.w / bw : Infinity)
  const w = Math.max(8, Math.round(bw * scale))
  const h = Math.max(8, Math.round(bh * scale))
  // What it covers before the photo has a say: its cells, or its outline filled.
  let inside: Uint8Array
  if (m.raster) inside = resample(m.raster, m.raster.runs, w, h)!
  else {
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    const path = new Path2D()
    m.outline.forEach((p, i) => {
      const x = ((p.x - box.x) / box.width) * w
      const y = ((p.y - box.y) / box.height) * h
      if (i) path.lineTo(x, y)
      else path.moveTo(x, y)
    })
    path.closePath()
    ctx.fillStyle = '#fff'
    ctx.fill(path, 'evenodd')
    const a = ctx.getImageData(0, 0, w, h).data
    inside = new Uint8Array(w * h)
    for (let i = 0; i < inside.length; i++) inside[i] = a[i * 4 + 3] > 127 ? 1 : 0
  }
  const paintIn = m.raster ? resample(m.raster, m.raster.paintIn, w, h) : null
  const paintOut = m.raster ? resample(m.raster, m.raster.paintOut, w, h) : null
  const paintSure = m.raster ? resample(m.raster, m.raster.paintSure, w, h) : null
  // The photo under the box, cell for cell (only a key reads it).
  let px = new Uint8ClampedArray(w * h * 4)
  if (keyed && photo) {
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    const toPhoto = (fx: number, fy: number) => [((sf.x + fx * sf.width - photoFrame.x) / photoFrame.width) * photo.width, ((sf.y + fy * sf.height - photoFrame.y) / photoFrame.height) * photo.height]
    const [sx, sy] = toPhoto(box.x, box.y)
    const [ex, ey] = toPhoto(box.x + box.width, box.y + box.height)
    ctx.drawImage(photo, sx, sy, ex - sx, ey - sy, 0, 0, w, h)
    px = ctx.getImageData(0, 0, w, h).data
  }
  const perShort = (w / bw) * Math.min(sf.width, sf.height)
  const cover = maskCoverage(keyed ? m : { ...m, feather: 0 }, w, h, inside, px, perShort, paintIn, paintOut, paintSure)
  let grid: Uint8Array = new Uint8Array(w * h)
  for (let i = 0; i < grid.length; i++) grid[i] = cover[i] >= 0.5 ? 1 : 0
  // Keyed, a subject can be all thin parts (a lattice, branches): the streak
  // starts round its silhouette, so gaps narrower than SILHOUETTE are closed
  // and what they enclose filled in, before it is traced.
  if (keyed) grid = silhouette(grid, w, h, Math.max(1.5, SILHOUETTE * perShort))
  // A subject thinner than Start inside (a lattice's members): its own edge rather than nothing.
  return gridOutline(grid, w, h, box, inset, space) ?? (inset > 0 ? gridOutline(grid, w, h, box, 0, space) : null)
}
