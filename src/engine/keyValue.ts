import type { Rgb } from './types'

/**
 * What a mask's key measures: brightness; a colour's channel ('blue', named
 * for the first one it had: how much of the key colour each pixel has, the
 * blue channel itself when no colour is set); how much darker or lighter
 * each pixel is than what is round it ('around'); or, on keys made before
 * channels had colours, how like a colour each pixel is ('colour').
 */
export type KeyOn = 'brightness' | 'blue' | 'colour' | 'around'

/**
 * What a key measures in a colour (encoded, 0..1 each): its brightness, its
 * blue, or how like `colour` it is, 0..1, its hue and strength of colour
 * counting more than how light it is (a tree in sun and in shade are both
 * like its green). The same sum as the look shader's keyValue.
 */
export function keyValue(r: number, g: number, b: number, on: KeyOn | undefined, colour: Rgb | undefined): number {
  if (on === 'blue') {
    if (!colour) return b
    const [wr, wg, wb] = channelWeights(colour)
    return wr * r + wg * g + wb * b
  }
  if (on !== 'colour' || !colour) return 0.2126 * r + 0.7152 * g + 0.0722 * b
  const y = 0.299 * r + 0.587 * g + 0.114 * b
  const [kr, kg, kb] = colour
  const yk = 0.299 * kr + 0.587 * kg + 0.114 * kb
  const dy = (y - yk) * 0.35
  const db = (b - y - kb + yk) * 0.564
  const dr = (r - y - kr + yk) * 0.713
  return Math.min(1, Math.max(0, 1 - Math.hypot(dy, db, dr) * 2.5))
}

/**
 * A colour's channel, as weights on red, green and blue summing to 1: what
 * the colour has more of than grey, at full strength (a dull navy picked off
 * the photo is mostly blue, some green), as a channel in Photoshop is one
 * colour of the photo. Blue is the blue channel itself, red the red; a grey
 * has no colour to measure and keys on brightness.
 */
export function channelWeights(c: Rgb | undefined): Rgb {
  if (!c) return [0, 0, 1]
  const lo = Math.min(c[0], c[1], c[2])
  const s: Rgb = [c[0] - lo, c[1] - lo, c[2] - lo]
  const sum = s[0] + s[1] + s[2]
  if (Math.max(s[0], s[1], s[2]) < 0.03) return [0.2126, 0.7152, 0.0722]
  return [s[0] / sum, s[1] / sum, s[2] / sum]
}

/** A colour's plain name, by its hue: what its channel is called in the panel. */
export function hueName(c: Rgb | undefined): string {
  if (!c) return 'blue'
  const [r, g, b] = c
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 0.03) return 'brightness'
  const d = max - min
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  if (h < 15 || h >= 335) return 'red'
  if (h < 45) return 'orange'
  if (h < 70) return 'yellow'
  if (h < 160) return 'green'
  if (h < 200) return 'cyan'
  if (h < 255) return 'blue'
  if (h < 290) return 'purple'
  return 'pink'
}

/**
 * How far round a pixel its surroundings reach, for a key on Around it
 * (fraction of the photo's short side): wider than a lattice's gaps, so a
 * thin dark member reads darker than the sky through them, narrower than a
 * cloud, so a dark cloud reads as no darker than itself.
 */
export const AROUND_REACH = 0.025
/** How strongly Around it reads a difference: 0.25 darker than round it is as dark as it goes. */
export const AROUND_GAIN = 2

/**
 * Around it, for a whole grid of pixels (RGBA, encoded): each one's
 * brightness against the brightness round it (`reach` cells; a box blur run
 * twice, near enough the shader's), 0.5 for the same, less for darker, more
 * for lighter. What a key on 'around' measures.
 */
export function aroundValues(px: Uint8ClampedArray | Uint8Array, w: number, h: number, reach: number): Float32Array {
  const n = w * h
  const y = new Float32Array(n)
  for (let i = 0; i < n; i++) y[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255
  const r = Math.max(1, Math.round(reach / 2))
  let a: Float32Array = y.slice()
  let b = new Float32Array(n)
  for (let pass = 0; pass < 2; pass++) {
    // Across, then down: a running sum over 2r + 1 cells, the edges held.
    for (let row = 0; row < h; row++) {
      const o = row * w
      let sum = 0
      for (let x = -r; x <= r; x++) sum += a[o + Math.min(w - 1, Math.max(0, x))]
      for (let x = 0; x < w; x++) {
        b[o + x] = sum / (2 * r + 1)
        sum += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let yy = -r; yy <= r; yy++) sum += b[Math.min(h - 1, Math.max(0, yy)) * w + x]
      for (let yy = 0; yy < h; yy++) {
        a[yy * w + x] = sum / (2 * r + 1)
        sum += b[Math.min(h - 1, yy + r + 1) * w + x] - b[Math.max(0, yy - r) * w + x]
      }
    }
    if (pass === 0) b = new Float32Array(n)
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.max(0, 0.5 + (y[i] - a[i]) * AROUND_GAIN))
  return out
}

/** A key colour as one number for the shader (r·65536 + g·256 + b, 0..255 each). */
export const packKeyColour = (c: Rgb | undefined): number => {
  if (!c) return 0
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255)
  return q(c[0]) * 65536 + q(c[1]) * 256 + q(c[2])
}

/** A colour to key on before one is picked: foliage green. */
export const DEFAULT_KEY_COLOUR: Rgb = [0.32, 0.45, 0.24]
