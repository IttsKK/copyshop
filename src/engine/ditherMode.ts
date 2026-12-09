import type { DitherParams } from './types'

/**
 * Dither's modes: five looks, each a set of the settings it has always had
 * (pattern, dot size, clumps, Spread), so an edit made before the modes
 * draws as it did. Stipple: fine random dots. Clumps: random dots gathered
 * like coarse film grain. Ordered: flat bands with a checker where they
 * meet (Spread up to LINES_FROM). Lines: the ordered pattern across the
 * whole band, three tones mixing, where its lines and crosshatch show
 * (Spread from LINES_FROM). Pixel: the ordered pattern in square dots.
 */
export type DitherMode = 'stipple' | 'clumps' | 'ordered' | 'lines' | 'pixel'

export const DITHER_MODES: { id: DitherMode; name: string; title: string }[] = [
  { id: 'stipple', name: 'Stipple', title: 'Fine random dots where the bands meet' },
  { id: 'clumps', name: 'Clumps', title: 'Random dots gathered into soft clumps, like coarse film grain' },
  { id: 'ordered', name: 'Ordered', title: 'Flat bands with a regular checker where they meet' },
  { id: 'lines', name: 'Lines', title: 'The regular pattern all through, in fine lines and crosshatch' },
  { id: 'pixel', name: 'Pixel', title: 'The regular pattern in square dots, as pixel art has' },
]

/** Spread from which ordered dither shows as lines: three tones mix, and the pattern's lines show. */
export const LINES_FROM = 1.25

/** The mode an edit's settings make. Random dots in big squares (no mode of their own any more) count as Pixel. */
export function ditherMode(d: Pick<DitherParams, 'pattern' | 'pixel' | 'clumps' | 'spread'>): DitherMode {
  if (d.pixel > 1) return 'pixel'
  if (d.pattern === 'ordered') return d.spread >= LINES_FROM ? 'lines' : 'ordered'
  return (d.clumps ?? 1) > 1 ? 'clumps' : 'stipple'
}

/** Random dots in big squares: made before the modes, drawn as they were until another mode is picked. */
export const oldRandomPixels = (d: Pick<DitherParams, 'pattern' | 'pixel'>): boolean => d.pixel > 1 && d.pattern !== 'ordered'

/** Coming from an ordered mode, random dots start at the usual Spread (Lines' 2 is a heavy noise). */
const randomSpread = (d: DitherParams) => (d.pattern === 'grain' && d.pixel <= 1 ? d.spread : 0.6)

/**
 * The settings with a mode picked: only what makes the mode changes; a
 * setting already in the mode's range stays. Picking the mode it is in
 * changes nothing, except old random pixels, which become ordered.
 */
export function withDitherMode(d: DitherParams, mode: DitherMode): DitherParams {
  switch (mode) {
    case 'stipple':
      return { ...d, pattern: 'grain', pixel: 1, clumps: 1, spread: randomSpread(d) }
    case 'clumps':
      return { ...d, pattern: 'grain', pixel: 1, clumps: (d.clumps ?? 1) > 1 ? d.clumps : 2.5, spread: randomSpread(d) }
    case 'ordered':
      return { ...d, pattern: 'ordered', pixel: 1, clumps: 1, spread: d.pattern === 'ordered' && d.pixel <= 1 && d.spread < LINES_FROM ? d.spread : 0.6 }
    case 'lines':
      return { ...d, pattern: 'ordered', pixel: 1, clumps: 1, spread: d.spread >= LINES_FROM && d.pattern === 'ordered' ? d.spread : 2 }
    case 'pixel':
      return { ...d, pattern: 'ordered', clumps: 1, pixel: d.pixel > 1 ? d.pixel : 4, spread: d.spread >= LINES_FROM ? 0.8 : d.spread }
  }
}

/** Spread's range in each mode: Ordered and Lines meet at LINES_FROM, so moving it never changes the mode. */
export function spreadRange(mode: DitherMode): [number, number] {
  return mode === 'ordered' ? [0, LINES_FROM - 0.01] : mode === 'lines' ? [LINES_FROM, 2] : [0, 2]
}
