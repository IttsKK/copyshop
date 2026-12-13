import { keptOut, type RecolourItem, type RecolourTarget } from './recolour'
import type { RepeatParams } from './repeatParams'
import type { MaskShape } from './types'

/*
 * Recolour's pixels, shared by its parts of the photo (composeRecolour) and
 * its parts that are a Repeat's or Copy's copies (composeRepeat draws those
 * copies with the piece recoloured here), so a copy in brick is the same
 * brick as a wall picked in the photo.
 */

// Colour as the compositing spec's non-separable blend modes have it
// (Color, Hue): lightness by Rec. 601 weights, a colour's strength as its
// highest channel less its lowest.
const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b

/** (r, g, b) given lightness l, kept in range by moving it toward grey (ClipColor). Writes into o. */
function setLum(r: number, g: number, b: number, l: number, o: Float32Array) {
  const d = l - lum(r, g, b)
  r += d
  g += d
  b += d
  const L = lum(r, g, b)
  const n = Math.min(r, g, b)
  const x = Math.max(r, g, b)
  if (n < 0 && L - n > 1e-6) {
    const k = L / (L - n)
    r = L + (r - L) * k
    g = L + (g - L) * k
    b = L + (b - L) * k
  }
  if (x > 1 && x - L > 1e-6) {
    const k = (1 - L) / (x - L)
    r = L + (r - L) * k
    g = L + (g - L) * k
    b = L + (b - L) * k
  }
  o[0] = r
  o[1] = g
  o[2] = b
}

/** The part's mean lightness a new colour can show at (Rec. 601 lightness): lighter or darker, it is brought in; no lighter than the colour allows (recolourPixels). */
const LIGHT_RANGE = [0.1, 0.75] as const

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * A part's pixels in its new colour (RGBA bytes): read from `px`, laid over
 * `dst` (the same size) as much as the part covers. `cover` is how much of
 * each pixel is the part (its alpha); null, the part is what `px` itself
 * covers (a piece cut out, its own alpha), each pixel it has wholly
 * recoloured, its alpha left to lay its edge. Colours are resolved already.
 * False when the part covers nothing.
 *
 * Each pixel takes the new colour's hue; its strength of colour is the new
 * colour's, scaled by how coloured the pixel is against the part as a whole
 * (Variation: panels and reflections stay a little different); its
 * lightness is its own, moved toward the colour's (Brightness) with its
 * contrast kept; the brightest pixels keep more of their own (Highlights).
 */
export function recolourPixels(px: Uint8ClampedArray, dst: Uint8ClampedArray, cover: Uint8ClampedArray | null, it: RecolourItem): boolean {
  const weight = (i: number) => (cover ? cover[i + 3] : px[i + 3]) / 255
  // The part as a whole: its mean lightness and strength of colour.
  let wsum = 0
  let lsum = 0
  let ssum = 0
  for (let i = 0; i < px.length; i += 4) {
    const a = weight(i)
    if (a <= 0.004) continue
    const r = px[i] / 255
    const g = px[i + 1] / 255
    const b = px[i + 2] / 255
    wsum += a
    lsum += a * lum(r, g, b)
    ssum += a * (Math.max(r, g, b) - Math.min(r, g, b))
  }
  if (wsum <= 0) return false
  const meanL = lsum / wsum
  const meanS = ssum / wsum
  const [tr, tg, tb] = it.colour.colour
  const tMin = Math.min(tr, tg, tb)
  const tMax = Math.max(tr, tg, tb)
  const tS = tMax - tMin
  const tL = lum(tr, tg, tb)
  const strength = Math.min(1, Math.max(0, it.strength))
  const bright = it.brightness ?? 0
  const keepHigh = it.highlights ?? 0
  const vary = it.variation ?? 0
  const hue = it.mode === 'hue'
  // A part near white or black can't show a colour at its own lightness (a
  // white sign in magenta stayed white, Dec 13): the whole part is brought
  // just far enough into the range a colour shows in, its light and shade kept.
  const toward = meanL + bright * (tL - meanL)
  // As light as the colour itself can be and stay strong: a pure red only as light as red is (lighter, it is pink, Dec 13).
  const lightest = Math.min(LIGHT_RANGE[1], Math.max(0.3, tL + 0.2))
  const shift = toward - meanL + (hue ? 0 : Math.min(lightest, Math.max(LIGHT_RANGE[0], toward)) - toward)
  // Highlights: what is brighter than the rest of the part (a reflection, a lit window), not a light part itself.
  const highFrom = Math.max(0.62, meanL + 0.15)
  const o = new Float32Array(3)
  for (let i = 0; i < px.length; i += 4) {
    const cov = weight(i)
    if (cov <= 0.004) continue
    // A piece's own edge is laid by its alpha: each pixel of it wholly the part.
    const a = cover ? cov : 1
    const r = px[i] / 255
    const g = px[i + 1] / 255
    const b = px[i + 2] / 255
    const l = lum(r, g, b)
    const s = Math.max(r, g, b) - Math.min(r, g, b)
    // How strong its colour is: the pixel's own (Hue only), or the new colour's, varied as the part varies.
    // (Kept within half to one and a half times: a stray reflection is a little different, not a blotch.)
    const k = Math.min(1.5, Math.max(0.5, (s + 0.015) / (meanS + 0.015)))
    const sat = hue ? s : tS * (1 + (k - 1) * vary)
    // The new colour's hue at that strength (SetSat), then the pixel's lightness, moved by Brightness (SetLum).
    const f = tS > 1e-6 ? sat / tS : 0
    setLum((tr - tMin) * f, (tg - tMin) * f, (tb - tMin) * f, l + shift, o)
    // Reflections and lit windows keep more of their own.
    const w = a * strength * (1 - keepHigh * smooth(highFrom, highFrom + 0.33, l))
    const cr = dst[i] / 255
    const cg = dst[i + 1] / 255
    const cb = dst[i + 2] / 255
    dst[i] = Math.round((cr + (o[0] - cr) * w) * 255)
    dst[i + 1] = Math.round((cg + (o[1] - cg) * w) * 255)
    dst[i + 2] = Math.round((cb + (o[2] - cb) * w) * 255)
  }
  return true
}

/** Whether a part changes a piece's pixels (As shot and no strength leave it as it is). */
const paints = (it: RecolourItem) => it.mode !== 'asShot' && it.strength > 0

/**
 * A repeat's piece in a Recolour part's colour, its outline and edge as the
 * piece's; the piece itself when the part changes no pixels.
 */
export function recolouredPiece(piece: OffscreenCanvas, it: RecolourItem): OffscreenCanvas {
  if (!paints(it)) return piece
  const pc = piece.getContext('2d', { willReadFrequently: true })!
  const img = pc.getImageData(0, 0, piece.width, piece.height)
  // Read from the piece as it is, written into its picture.
  if (!recolourPixels(new Uint8ClampedArray(img.data), img.data, null, it)) return piece
  const out = new OffscreenCanvas(piece.width, piece.height)
  out.getContext('2d')!.putImageData(img, 0, 0)
  return out
}

/** Recolour's parts that are copies of a repeat (RecolourItem.of), on and in use, first in the list first. */
export function partsOfRepeats(recolour: { enabled: boolean; items: RecolourItem[] } | undefined): (RecolourItem & { of: RecolourTarget })[] {
  if (!recolour?.enabled) return []
  return recolour.items.filter((it): it is RecolourItem & { of: RecolourTarget } => it.enabled && !it.source && !!it.of)
}

/** Whether a part takes copy `k` of its repeat (0-based, repeatCopies' order; Free: its copies as listed). */
export const takesCopy = (of: RecolourTarget, k: number): boolean => (of.copies === 'all' ? true : of.copies.includes(k))

/**
 * Which part each of a repeat's copies is drawn in, and its original: the
 * first in Recolour's list that takes it (the first is in front, as in the
 * photo). `count` is how many copies it has (its moved original not among
 * them). Undefined: as it is.
 */
export function recolourPlan(parts: (RecolourItem & { of: RecolourTarget })[], repeatId: string | undefined, count: number): { copies: (RecolourItem | undefined)[]; original: RecolourItem | undefined } {
  const own = repeatId ? parts.filter((it) => it.of.repeat === repeatId) : []
  return {
    copies: Array.from({ length: count }, (_, k) => own.find((it) => takesCopy(it.of, k))),
    original: own.find((it) => it.of.original),
  }
}

type Rgb3 = [number, number, number]

/** sRGB 0..1 to hue (degrees), saturation and lightness (HSL). */
function toHsl([r, g, b]: Rgb3): [number, number, number] {
  const x = Math.max(r, g, b)
  const n = Math.min(r, g, b)
  const l = (x + n) / 2
  const d = x - n
  if (d < 1e-6) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, Math.min(1, s), l]
}

function fromHsl(h: number, s: number, l: number): Rgb3 {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x]
  const m = l - c / 2
  return [r + m, g + m, b + m].map((v) => Math.min(1, Math.max(0, v))) as Rgb3
}

/**
 * The colour `t` (0..1) of the way from `a` to `b`: its hue round the
 * colour wheel the short way or the long way (orange to magenta the long way
 * goes through yellow, green, cyan, blue and purple), its saturation and
 * lightness straight from one to the other. A grey takes the other's hue.
 */
export function colourBetween(a: Rgb3, b: Rgb3, t: number, long: boolean): Rgb3 {
  const [h0, s0, l0] = toHsl(a)
  const [h1, s1, l1] = toHsl(b)
  const ha = s0 < 0.02 ? h1 : h0
  const hb = s1 < 0.02 ? h0 : h1
  // The short way: within half a turn either side.
  let d = ((((hb - ha) % 360) + 540) % 360) - 180
  if (long) d = d > 0 ? d - 360 : d + 360
  return fromHsl(ha + d * t, s0 + (s1 - s0) * t, l0 + (l1 - l0) * t)
}

/** A colour turned round the wheel `deg` degrees, its saturation and lightness kept. */
export function turnedColour(c: Rgb3, deg: number): Rgb3 {
  const [h, s, l] = toHsl(c)
  return fromHsl(h + deg, s, l)
}

/**
 * A First to last part's colour for each of the pieces it takes: the
 * original first (if it takes it), then its copies in order, evenly from its
 * first colour to its last; one piece, the first. `count`: its repeat's
 * copies. Null for a part all one colour. Colours resolved already.
 */
export function pieceColours(it: RecolourItem & { of: RecolourTarget }, count: number): { original?: Rgb3; copies: Map<number, Rgb3> } | null {
  if (it.across !== 'steps' || !it.colourTo) return null
  const keys: (number | 'original')[] = [...(it.of.original ? ['original' as const] : []), ...Array.from({ length: count }, (_, k) => k).filter((k) => takesCopy(it.of, k))]
  const a = it.colour.colour
  const b = it.colourTo.colour
  const long = it.wayRound === 'long'
  const n = keys.length
  const out: { original?: Rgb3; copies: Map<number, Rgb3> } = { copies: new Map() }
  keys.forEach((k, i) => {
    const c = colourBetween(a, b, n > 1 ? i / (n - 1) : 0, long)
    if (k === 'original') out.original = c
    else out.copies.set(k, c)
  })
  return out
}

/** The id a Recolour part's copies' mask goes by (recolourCopyMasks), its part's id after it. */
export const RECOLOUR_COPIES_ID = 'recolour-copies:'

/** Where a repeat put its copies, as recolourCopyMasks needs it (RepeatPlacement). */
interface Placed {
  copies: unknown[]
  /** How many of `copies` are its copies; past them, its original moved. */
  count: number
  hidden: boolean
}

/**
 * Recolour's copies kept out of Colour and Black & white, as its parts in
 * the photo are when shown as picked or kept as shot (withAsShot): for each
 * such part that takes copies of a repeat, the repeat's piece mask under an
 * id of its own, to be drawn at those copies only (`copies`, indices into
 * the placement's copies) and at the original's own place only when the
 * part takes the original there (`skipSelf` false). None for a repeat with
 * nothing placed in this picture.
 */
export function recolourCopyMasks(
  recolour: { enabled: boolean; items: RecolourItem[] } | undefined,
  repeats: RepeatParams[],
  masks: MaskShape[],
  placed: Map<string, Placed> | undefined,
): { mask: MaskShape; repeat: string; copies: number[]; skipSelf: boolean; strength: number }[] {
  if (!placed) return []
  const out: { mask: MaskShape; repeat: string; copies: number[]; skipSelf: boolean; strength: number }[] = []
  for (const it of partsOfRepeats(recolour)) {
    // Kept out as much as it is not graded (as shot: all of it).
    const strength = keptOut(it)
    if (strength <= 0.001) continue
    const at = placed.get(it.of.repeat)
    const r = repeats.find((x) => x.id === it.of.repeat)
    const source = r && masks.find((m) => m.id === r.source)
    if (!at || !source) continue
    const copies = Array.from({ length: at.count }, (_, k) => k).filter((k) => takesCopy(it.of, k))
    // The original: moved (among the copies, after them), or in its place, or taken out (neither).
    const moved = at.copies.length > at.count
    if (it.of.original && moved) copies.push(at.count)
    const skipSelf = !(it.of.original && !at.hidden)
    if (!copies.length && skipSelf) continue
    out.push({ mask: { ...source, id: `${RECOLOUR_COPIES_ID}${it.id}` }, repeat: it.of.repeat, copies, skipSelf, strength })
  }
  return out
}
