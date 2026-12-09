import type { FixedPaletteId, PaletteParams, Rgb } from './types'
import { shapedColours } from './shapedPalette'

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb

/**
 * The palettes that come with the app: the retro ones, the gradient maps of
 * the recipes (recipePalettes.ts) as three colours, and a few more. Each
 * listed darkest first; By brightness sorts them anyway.
 */
export const FIXED_PALETTES: Record<FixedPaletteId, { label: string; hint: string; colours: Rgb[] }> = {
  dusk: { label: 'Dusk', hint: 'Navy, indigo, plum, ember, orange and pale gold', colours: ['#0b1026', '#2b2d5c', '#6b3a6e', '#d0573a', '#f29e4c', '#fde3a7'].map(hex) },
  gameboy: { label: 'Game Boy', hint: 'Four greens, the original handheld', colours: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'].map(hex) },
  pico8: {
    label: 'PICO-8',
    hint: 'The fantasy console’s sixteen',
    colours: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'].map(hex),
  },
  cga: { label: 'CGA', hint: 'Black, cyan, magenta and white', colours: ['#000000', '#55ffff', '#ff55ff', '#ffffff'].map(hex) },
  onebit: { label: '1-bit', hint: 'Ink and paper', colours: ['#141414', '#ece6d8'].map(hex) },
  tide: { label: 'Tide', hint: 'Navy, teal and orange', colours: [[0.02, 0.05, 0.16], [0.08, 0.36, 0.48], [1, 0.52, 0.18]] },
  golden: { label: 'Golden', hint: 'Navy, slate blue and gold', colours: shapedColours(212, 40, { midSat: 0.6, highSat: 0.8, highLuma: 0.62 }) },
  ember: { label: 'Ember', hint: 'Navy, teal and red-orange', colours: shapedColours(192, 10, { midSat: 0.72, highSat: 0.8, highLuma: 0.55 }) },
  pale: { label: 'Pale', hint: 'Black, steel blue and warm white', colours: shapedColours(212, 38, { midSat: 0.45, highSat: 0.22, highLuma: 0.78 }) },
  ice: { label: 'Ice', hint: 'Navy, teal and ice blue', colours: [[0.02, 0.05, 0.16], [0.08, 0.36, 0.48], [0.55, 0.8, 1]] },
  rust: { label: 'Rust', hint: 'Black-brown, brick and cream', colours: [[0.07, 0.03, 0.03], [0.55, 0.18, 0.08], [1, 0.82, 0.55]] },
  smoke: { label: 'Smoke', hint: 'Black, warm grey and bone', colours: [[0.04, 0.035, 0.03], [0.38, 0.35, 0.31], [0.95, 0.92, 0.85]] },
  lagoon: { label: 'Lagoon', hint: 'Navy, teal and pale yellow', colours: [[0.03, 0.08, 0.22], [0.05, 0.55, 0.6], [1, 0.92, 0.6]] },
  fire: { label: 'Fire', hint: 'Black-red, orange and yellow', colours: [[0.1, 0.02, 0.05], [0.85, 0.3, 0.1], [1, 0.85, 0.35]] },
  grape: { label: 'Grape', hint: 'Deep purple, violet and peach', colours: [[0.1, 0.04, 0.2], [0.55, 0.25, 0.6], [1, 0.75, 0.6]] },
  rose: { label: 'Rose', hint: 'Navy, rose and peach', colours: [[0.08, 0.1, 0.32], [0.78, 0.3, 0.45], [1, 0.78, 0.45]] },
  sepia: { label: 'Sepia', hint: 'Dark brown, three browns and cream', colours: ['#1c120c', '#4a3121', '#8a6142', '#c9a27a', '#f1e2c6'].map(hex) },
  neon: { label: 'Neon', hint: 'Near black, indigo, magenta, orange, cyan and pale yellow', colours: ['#0d0221', '#2a1b5c', '#f6019d', '#ff6c11', '#2de2e6', '#f9f871'].map(hex) },
  riso: { label: 'Riso', hint: 'Deep violet, riso blue, fluorescent pink and paper', colours: ['#28245a', '#0078bf', '#ff48b0', '#f4efe4'].map(hex) },
  pastel: { label: 'Pastel', hint: 'Slate violet, lavender, pink, apricot and cream', colours: ['#3d3b5c', '#7f7fb3', '#e8a0b4', '#f7d6a8', '#fdf6ec'].map(hex) },
  forest: { label: 'Forest', hint: 'Black-green, pine, moss, ochre and cream', colours: ['#0e1a12', '#23432b', '#5b7f3a', '#b5a35a', '#efe6c8'].map(hex) },
  newsprint: { label: 'Newsprint', hint: 'Ink, two greys and newsprint', colours: ['#1b1b1b', '#6e6a62', '#b9b3a5', '#ece6d6'].map(hex) },
}

/** Brightness as the eye sees it (Rec. 709). */
export const paletteLuma = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** A new palette of your own: Dusk's colours, to change from. */
export const STARTING_OWN: Rgb[] = FIXED_PALETTES.dusk.colours.map((c) => [...c] as Rgb)

/** The colours a palette has, but for the photo's (worked out from the picture as edited). */
export function paletteColours(p: PaletteParams, photo: Rgb[] | null): Rgb[] {
  if (p.kind === 'photo') return photo ?? []
  if (p.kind === 'own') return p.own && p.own.length >= 2 ? p.own : STARTING_OWN
  return (FIXED_PALETTES[p.kind] ?? FIXED_PALETTES.dusk).colours
}

/**
 * The photo's own palette, k colours by k-means on a small downsample of its
 * pixels, seeded by spreading picks across brightness so dark and light ends
 * are both represented. Deterministic for the same image and k.
 */
export function photoPalette(data: Uint8ClampedArray, k: number): Rgb[] {
  const px: Rgb[] = []
  for (let i = 0; i < data.length; i += 4) px.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255])
  if (px.length === 0)
    return [
      [0, 0, 0],
      [1, 1, 1],
    ]
  const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  const sorted = [...px].sort((a, b) => luma(a) - luma(b))
  let centres: Rgb[] = Array.from(
    { length: k },
    (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]] as Rgb,
  )
  const dist = (a: Rgb, b: Rgb) => 0.3 * (a[0] - b[0]) ** 2 + 0.59 * (a[1] - b[1]) ** 2 + 0.11 * (a[2] - b[2]) ** 2
  for (let iter = 0; iter < 12; iter++) {
    const sum = centres.map(() => [0, 0, 0, 0])
    for (const p of px) {
      let best = 0
      let bd = Infinity
      centres.forEach((c, j) => {
        const d = dist(p, c)
        if (d < bd) {
          bd = d
          best = j
        }
      })
      const s = sum[best]
      s[0] += p[0]
      s[1] += p[1]
      s[2] += p[2]
      s[3]++
    }
    centres = centres.map((c, j) =>
      sum[j][3] ? ([sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] as Rgb) : c,
    )
  }
  return centres.sort((a, b) => luma(a) - luma(b))
}

/** Typical gap between neighbouring palette colours: how far a dither offset should reach. */
export function paletteSpacing(colours: Rgb[]): number {
  if (colours.length < 2) return 0.5
  let total = 0
  for (const a of colours) {
    let near = Infinity
    for (const b of colours) {
      if (a === b) continue
      near = Math.min(near, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))
    }
    total += near
  }
  return total / colours.length
}
