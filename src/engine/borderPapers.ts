import type { BorderParams, Rgb } from './types'

/** The standard paper colours a border can be: offered in the Border panel, and the colours a saved border brings with it. */
export const PAPERS: { name: string; colour: Rgb }[] = [
  { name: 'Warm white', colour: [0.94, 0.925, 0.895] },
  { name: 'Neutral white', colour: [0.955, 0.955, 0.955] },
  { name: 'Cream', colour: [0.93, 0.9, 0.82] },
  { name: 'Black', colour: [0.07, 0.07, 0.075] },
]

const near = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]) < 0.004)

/** The standard paper this colour is, if it is one. */
export const paperOf = (c: Rgb): string | null => PAPERS.find((p) => near(p.colour, c))?.name ?? null

/**
 * Whether a saved border brings its colour when put on another photo: a
 * standard paper does (a white or black border is a choice of style), and
 * so does a gradient (its two colours are the point of it). One flat colour
 * picked for one photo does not: the photo keeps the colour its border has
 * (a border saved in one photo's olive turned every border olive, Dec 8).
 */
export function borderCarriesColour(b: Pick<BorderParams, 'colour' | 'fill'>): boolean {
  return (b.fill ?? 'solid') !== 'solid' || paperOf(b.colour) !== null
}
