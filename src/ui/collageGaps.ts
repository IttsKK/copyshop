import type { ArrangeCell, CollagePiece } from '../engine/types'

/**
 * Names and colours for collage pieces and the gaps in them, the same on the
 * photo and in the panel: piece 3 is "3" on each of its gaps and on its row,
 * in the same colour. A piece is one image across one gap or several.
 */

/** Each piece's colour, by its number (1 = the first). */
export const PIECE_COLOURS: [number, number, number][] = [
  [120, 210, 255],
  [255, 170, 90],
  [150, 230, 140],
  [235, 130, 220],
  [255, 225, 110],
  [160, 150, 255],
  [90, 220, 200],
  [255, 120, 120],
]

export const colourOf = (number: number): [number, number, number] => PIECE_COLOURS[(Math.max(1, number) - 1) % PIECE_COLOURS.length]
export const cssColourOf = (number: number) => `rgb(${colourOf(number).join(', ')})`

/** "1 gap", "3 gaps". */
/** What a collage image carries while it is dragged onto the photo: its id. */
export const COLLAGE_IMAGE_DRAG = 'application/x-copyshop-collage-image'

export const gapCount = (n: number) => (n === 1 ? '1 gap' : `${n} gaps`)

/** A Fill gaps cell's region: its group, or one of its own. */
export const regionOf = (c: Pick<ArrangeCell, 'x' | 'y' | 'group'>, i: number) => c.group ?? -(i + 1)

const near = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6

/** One piece while filling gaps: the gaps chosen for one image. */
export interface FillPiece {
  /** Its region (see regionOf). */
  region: number
  /** Its gaps: indexes into the cells. */
  cells: number[]
  /** The piece Fill gaps made for it, an index into the pieces; -1 before it has made one. */
  piece: number
  /** Its number, as the pieces list shows it once Fill gaps is done. */
  number: number
  /** The image it is set to, by hand; '' for one chosen for it. */
  image: string
}

/**
 * The pieces Fill gaps is making, one for each region, numbered as the
 * pieces list will number them (their place among all the pieces), so the
 * number on a gap stays its number afterwards. A region with no piece yet
 * (no images to choose from) is numbered after all the pieces. In number order.
 */
export function fillPieces(cells: ArrangeCell[], pieces: Pick<CollagePiece, 'seeds'>[]): FillPiece[] {
  const byRegion = new Map<number, number[]>()
  cells.forEach((c, i) => {
    const r = regionOf(c, i)
    byRegion.set(r, [...(byRegion.get(r) ?? []), i])
  })
  const out: FillPiece[] = []
  let spare = pieces.length
  for (const [region, members] of byRegion) {
    const piece = pieces.findIndex((p) => p.seeds.some((s) => members.some((i) => near(s, cells[i]))))
    out.push({
      region,
      cells: members,
      piece,
      number: piece >= 0 ? piece + 1 : ++spare,
      image: members.map((i) => cells[i].image).find((x) => !!x) ?? '',
    })
  }
  // Two regions laid into one piece (touching, given one image) share its number.
  return out.sort((a, b) => a.number - b.number)
}

/**
 * The cells with one region split apart: each of its gaps a piece of its own
 * (new groups after the highest), each keeping the image the region was set to.
 */
export function splitRegion(cells: ArrangeCell[], region: number): ArrangeCell[] {
  let next = Math.max(0, ...cells.map((c) => c.group ?? 0))
  return cells.map((c, i) => (regionOf(c, i) === region ? { ...c, group: ++next } : c))
}

/**
 * A piece split apart: one piece for each of its gaps, the same image and
 * settings in each; the first keeps its id.
 */
export function splitPiece<P extends Pick<CollagePiece, 'id' | 'seeds'>>(p: P, newId: () => string): P[] {
  return p.seeds.map((s, k) => ({ ...p, id: k === 0 ? p.id : newId(), seeds: [s] }))
}
