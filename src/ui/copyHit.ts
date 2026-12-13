import { decodeRaster } from '../engine/maskRaster'
import { freeCopyAt, repeatCopies, standsIn } from '../engine/repeat'
import { freeStack, type RepeatParams, type RepeatPoint } from '../engine/repeatParams'
import type { MaskRaster, MaskShape, Size } from '../engine/types'

/** One of a repeat's pieces: copy `k` (0-based, as repeatCopies lays them out; Copy's as listed), or its original. */
export type CopyKey = number | 'original'

/** A piece where it is drawn, frame pixels: its middle, size against the piece, turn (radians), mirrored. */
export interface PlacedPiece {
  key: CopyKey
  x: number
  y: number
  scale: number
  turn: number
  flipX?: boolean
  flipY?: boolean
  /** How many steps out it is (RepeatCopy.n): drawn furthest first. */
  n?: number
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * Where a repeat's copies and its original are, in frame pixels, as the
 * engine lays them out (repeatCopies): copies in their order, the original
 * null when it is out of the photo.
 */
export function copyMarks(r: RepeatParams, box: Box, frame: Size): { copies: PlacedPiece[]; count: number; original: PlacedPiece | null; centre: { x: number; y: number }; piece: Size } {
  const toPx = (p: RepeatPoint) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const piece = { width: box.width * frame.width, height: box.height * frame.height }
  const centre = { x: (box.x + box.width / 2) * frame.width, y: (box.y + box.height / 2) * frame.height }
  const laid = repeatCopies(r, centre, piece, toPx, { x: frame.width / 2, y: frame.height / 2 })
  // With the selection hidden, the last stands in for it in the pattern: the original, not a copy (standsIn).
  const own = standsIn(r) ? laid.length - 1 : laid.length
  // (Those faded or shrunk to nothing are not drawn, so not marked; their numbers are kept.)
  const copies = laid.slice(0, own).map((c, k) => ({ ...c, key: k as CopyKey })).filter((c) => c.opacity > 0.004 && c.scale > 0.01)
  const home: PlacedPiece = { key: 'original', x: centre.x, y: centre.y, scale: 1, turn: 0 }
  const stand = own < laid.length ? { ...laid[own], key: 'original' as const } : null
  const original = r.layout === 'free' ? (r.original === null ? null : r.original ? { ...freeCopyAt(r.original, piece, toPx), key: 'original' as const } : home) : r.hideOriginal ? stand : home
  return { copies, count: own, original, centre, piece }
}

/**
 * A repeat's pieces front to back, as composeRepeat draws them: Free in its
 * stack (the original among its copies); the rest furthest first (round a
 * circle in front, each over the one before), the original in front of them
 * when they are behind it. `under`: the original in its place under the
 * copies, the photo itself, under every repeat's copies.
 */
export function frontToBack(r: RepeatParams, marks: ReturnType<typeof copyMarks>): { pieces: PlacedPiece[]; under: PlacedPiece | null } {
  const { copies, original } = marks
  if (r.layout === 'free') {
    const byKey = new Map(copies.map((c) => [c.key, c]))
    const back = freeStack(r).flatMap((k) => (k < 0 ? (original ? [original] : []) : byKey.has(k) ? [byKey.get(k)!] : []))
    return { pieces: back.reverse(), under: null }
  }
  // Back to front as drawn (composeRepeat's order), then turned round.
  const at = (c: PlacedPiece) => c.n ?? (c.key as number)
  const back = r.layout === 'circle' && !r.behind ? copies : [...copies].sort((p, q) => at(q) - at(p) || (p.key as number) - (q.key as number))
  const front = [...back].reverse()
  if (!original) return { pieces: front, under: null }
  // Standing in for the hidden selection, it is drawn among the copies, last: in front of them all.
  return r.behind || standsIn(r) ? { pieces: [original, ...front], under: null } : { pieces: front, under: original }
}

/** A raster's cells, in and out (painted in and out counted), decoded once per raster. */
const cells = new WeakMap<MaskRaster, Uint8Array>()
function rasterCells(r: MaskRaster): Uint8Array {
  let grid = cells.get(r)
  if (!grid) {
    grid = decodeRaster(r)
    const layer = (runs: string | undefined) => (runs ? decodeRaster({ w: r.w, h: r.h, runs }) : null)
    const paintIn = layer(r.paintIn)
    const paintSure = layer(r.paintSure)
    const paintOut = layer(r.paintOut)
    for (let i = 0; i < grid.length; i++) {
      if (paintIn?.[i] || paintSure?.[i]) grid[i] = 1
      if (paintOut?.[i]) grid[i] = 0
    }
    cells.set(r, grid)
  }
  return grid
}

/** Whether a point (fractions of the mask frame) is in a piece's mask: its selection's cells, or inside its outline. */
export function inMask(m: MaskShape, p: { x: number; y: number }): boolean {
  const r = m.raster
  if (r) {
    const cx = Math.floor(((p.x - r.x) / r.width) * r.w)
    const cy = Math.floor(((p.y - r.y) / r.height) * r.h)
    if (cx < 0 || cy < 0 || cx >= r.w || cy >= r.h) return false
    return !!rasterCells(r)[cy * r.w + cx]
  }
  const pts = m.outline
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** The point on the piece itself (frame pixels) that `p` is on, in a piece drawn at `c` about the piece's middle. */
function backToPiece(c: PlacedPiece, centre: { x: number; y: number }, p: { x: number; y: number }) {
  const dx = p.x - c.x
  const dy = p.y - c.y
  const cos = Math.cos(c.turn)
  const sin = Math.sin(c.turn)
  const sx = c.scale * (c.flipX ? -1 : 1)
  const sy = c.scale * (c.flipY ? -1 : 1)
  return { x: centre.x + (cos * dx + sin * dy) / sx, y: centre.y + (-sin * dx + cos * dy) / sy }
}

/**
 * Which repeat's piece a point is on (frame pixels): the copy, or original,
 * whose own shape (the piece's mask placed there) is under it, the one in
 * front where several are. `items` in the list's order, the first in front,
 * as composeRepeat draws them. Null: on none.
 */
export function copyAt(items: { r: RepeatParams & { id: string }; mask: MaskShape; box: Box }[], frame: Size, p: { x: number; y: number }): { repeat: string; key: CopyKey } | null {
  const unders: { repeat: string; mask: MaskShape; c: PlacedPiece; centre: { x: number; y: number } }[] = []
  const on = (mask: MaskShape, c: PlacedPiece, centre: { x: number; y: number }) => {
    const q = backToPiece(c, centre, p)
    return inMask(mask, { x: q.x / frame.width, y: q.y / frame.height })
  }
  for (const { r, mask, box } of items) {
    const marks = copyMarks(r, box, frame)
    const { pieces, under } = frontToBack(r, marks)
    for (const c of pieces) if (on(mask, c, marks.centre)) return { repeat: r.id, key: c.key }
    if (under) unders.push({ repeat: r.id, mask, c: under, centre: marks.centre })
  }
  // The originals where they are: the photo, under every repeat's copies.
  for (const u of unders) if (on(u.mask, u.c, u.centre)) return { repeat: u.repeat, key: 'original' }
  return null
}

/** A piece's corners where it is drawn (frame pixels), for outlining it. */
export function pieceCorners(c: PlacedPiece, piece: Size): { x: number; y: number }[] {
  const cos = Math.cos(c.turn)
  const sin = Math.sin(c.turn)
  const hw = (piece.width / 2) * c.scale * (c.flipX ? -1 : 1)
  const hh = (piece.height / 2) * c.scale * (c.flipY ? -1 : 1)
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([u, v]) => ({ x: c.x + cos * u - sin * v, y: c.y + sin * u + cos * v }))
}
