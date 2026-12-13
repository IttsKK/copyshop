import { maskOn } from './maskShapes'
import { pieceCutter } from './repeat'
import { recolourPixels } from './recolourCopies'
import type { ColourChoice, EffectParams, MaskSection, Rect, Rgb, SectionMask, Size, TextureSource } from './types'

/**
 * Recolour: parts of the photo (each its own selection or outline) given a
 * new colour, keeping their own light and shade, as Photoshop's Color blend
 * mode does: a grey building turned red is a red building, its windows and
 * shadows as they were. Hue only keeps each part's own strength of colour
 * and turns only its hue. As shot keeps a part out of the look's colour
 * instead: Colour and Black & white leave it as it was taken.
 *
 * Like Repeat's copies, the new colours go into the photo before every
 * other effect (first of all, so Repeat and the Kaleidoscope copy them),
 * and the look's own grade and grain then go over them as over the rest.
 */
export interface RecolourItem {
  id: string
  /** Its own switch in the list: off, kept but doing nothing. */
  enabled: boolean
  /** Its part: a mask Recolour owns. Null for a part that is a repeat's copies (`of`). */
  source: string | null
  /**
   * Its part is a Repeat's or Copy's copies, not a mask: the repeat (its
   * RepeatParams.id), whether its original too, and which copies (0-based,
   * as repeatCopies lays them out; Copy's as its list has them), or all of
   * them. Its repeat gone or off, it does nothing.
   */
  of?: RecolourTarget
  /** A new colour, its hue only, or the part kept as shot. */
  mode: 'colour' | 'hue' | 'asShot'
  /** Its new colour; with `across` 'steps', the first piece's. */
  colour: ColourChoice
  /**
   * A part of a repeat's copies (`of`): 'steps', its pieces go evenly from
   * `colour` (the first) to `colourTo` (the last), the original first if it
   * takes it, then its copies in order. Missing or 'one': all one colour.
   */
  across?: 'one' | 'steps'
  /** First to last: the last piece's colour. */
  colourTo?: ColourChoice
  /** First to last: round the colour wheel the short way or the long way (missing: short). */
  wayRound?: 'short' | 'long'
  /** How much of the new colour, 0..1. */
  strength: number
  /**
   * How much of the look's Colour, Film stock, Colour pop, Split tone and
   * Black & white goes over the part, 0..1: 0 its new colour shown as picked
   * (as one kept as shot is), 1 graded with the photo, so parts in a row take
   * its look together. New parts start as picked. Missing: read from `keep`.
   */
  graded?: number
  /** Before `graded` (Dec 2026): shown as picked (graded 0); missing or false, graded (1). Read only. */
  keep?: boolean
  /**
   * How much the part takes the new colour's own brightness, 0..1: 0 keeps
   * its own light (a grey building turned red is lit as it was), 1 brings it
   * to the colour's lightness (a pale red is pale), its contrast kept.
   */
  brightness?: number
  /** How much the brightest parts (reflections, lit windows) keep their own colour, 0..1. */
  highlights?: number
  /** How much of the part's own differences in colour show through the new one, 0..1 (0: one even colour). */
  variation?: number
}

/** Which of a repeat's pieces a Recolour part is (RecolourItem.of). */
export interface RecolourTarget {
  repeat: string
  original: boolean
  copies: 'all' | number[]
}

/** What a part starts with: the colour picked, its reflections and its own variety in colour kept. */
// Brightness the colour's (Dec 13): at its own lightness a part can only take the hues its own light allows
// (a white sign never navy, a dark one never yellow); at the colour's, it is the colour picked, its light and shade kept.
export const RECOLOUR_NATURAL = { brightness: 1, highlights: 0.5, variation: 0.5 }

export interface RecolourModule {
  enabled: boolean
  items: RecolourItem[]
}

export const DEFAULT_RECOLOUR: RecolourModule = { enabled: false, items: [] }

/** Room for this many parts (each has its own mask, and masks are limited). */
export const MAX_RECOLOURS = 6

/**
 * Each new part's colour, in turn, so three parts made one after another come
 * out three colours: muted, as paint, brick and stone are, so a part starts
 * out looking like it could be that colour (a vivid one is a pick away).
 */
export const RECOLOUR_STARTS: Rgb[] = [
  [0.66, 0.3, 0.24], // brick
  [0.32, 0.43, 0.6], // slate blue
  [0.78, 0.62, 0.32], // ochre
  [0.42, 0.56, 0.44], // sage
  [0.55, 0.36, 0.52], // plum
  [0.8, 0.47, 0.26], // rust
]

export const newRecolourItem = (id: string, source: string, n: number): RecolourItem => ({
  id,
  enabled: true,
  source,
  mode: 'colour',
  colour: { source: 'manual', colour: RECOLOUR_STARTS[n % RECOLOUR_STARTS.length] },
  strength: 1,
  // Shown as picked: a colour picked and then regraded by the look (a palette
  // turning red to orange) read as Recolour not working. Graded is a choice.
  graded: 0,
  ...RECOLOUR_NATURAL,
})

/** A new part that is a repeat's copies (RecolourItem.of): all of them, not its original, in the next colour. */
export const newRecolourCopies = (id: string, repeat: string, n: number): RecolourItem => ({
  ...newRecolourItem(id, '', n),
  source: null,
  of: { repeat, original: false, copies: 'all' },
})

const live = (fx: EffectParams) => {
  const m = fx.recolour
  if (!m?.enabled) return []
  return m.items.filter((it) => it.enabled && !!it.source && fx.masks.some((x) => x.id === it.source && maskOn(x)))
}

/** Whether Recolour changes the photo's own pixels (a part in a new colour, not only parts kept as shot). */
export const recolourPaints = (fx: EffectParams): boolean => live(fx).some((it) => it.mode !== 'asShot' && it.strength > 0)

/** How much of the look's colour goes over a part, 0..1 (RecolourItem.graded; `keep` before it). */
export const gradedOf = (it: RecolourItem): number => Math.min(1, Math.max(0, it.graded ?? (it.keep ? 0 : 1)))

/**
 * How much a part is kept out of the look's colour, 0..1: all of it kept as
 * shot; otherwise as much as it is not graded.
 */
export const keptOut = (it: RecolourItem): number => (it.mode === 'asShot' ? 1 : 1 - gradedOf(it))

/** The sections a part kept as shot is kept out of. */
const AS_SHOT_SECTIONS: MaskSection[] = ['colour', 'stock', 'pop', 'split', 'mono']

/**
 * Recolour's parts in the photo kept out of the look's colour, by mask id,
 * and how much (the mask's strength in those sections, uMaskKey.w). A part's
 * own mask (Recolour's) is kept out as much as it is not graded; a mask from
 * the Masks list, which other modules may use as it is, all or nothing (kept
 * out while it is less than half graded).
 */
export function recolourKeptOut(fx: EffectParams): Map<string, number> {
  const out = new Map<string, number>()
  for (const it of live(fx)) {
    const k = keptOut(it)
    const own = fx.masks.find((m) => m.id === it.source)?.owner === 'recolour'
    const strength = own ? k : k > 0.5 ? 1 : 0
    if (strength > 0.001) out.set(it.source!, Math.max(out.get(it.source!) ?? 0, strength))
  }
  return out
}

/**
 * A section's masks with Recolour's parts kept as shot left out of it too:
 * added to what it already keeps off (or the only thing it keeps off). A
 * section set to work only inside its masks keeps that; a part kept as shot
 * inside one of them is not taken out again (one mask setting can't say both).
 * `copies` are the masks of parts that are a repeat's copies, kept out the
 * same way (recolourCopyMasks).
 */
export function withAsShot(section: MaskSection, use: SectionMask | undefined, fx: EffectParams, copies: string[] = []): SectionMask | undefined {
  if (!AS_SHOT_SECTIONS.includes(section)) return use
  const ids = [...recolourKeptOut(fx).keys(), ...copies]
  if (!ids.length) return use
  if (!use || !use.ids.length) return { ids, mode: 'exclude' }
  if (use.mode === 'exclude') return { ids: [...use.ids, ...ids.filter((id) => !use.ids.includes(id))], mode: 'exclude' }
  return use
}

/**
 * The photo with Recolour's parts in their new colours, or null when it
 * changes none. Colours are resolved already (resolveParams). The first in
 * the list is laid last, in front, as streaks and repeats are. Each part's
 * pixels as recolourPixels has them. Parts that are a repeat's copies
 * (RecolourItem.of) are drawn by composeRepeat, which recolours its piece.
 */
export function composeRecolour(base: TextureSource, size: Size, fx: EffectParams, maskFrame: Rect, photoFrame: Rect): OffscreenCanvas | null {
  const all = live(fx)
  const painting = all.filter((it) => it.mode !== 'asShot' && it.strength > 0)
  if (!painting.length) return null
  // Last in the list first, so the first is laid last, in front. A part kept
  // as shot puts the photo back over any part under it (one selected over it).
  const items = all.filter((it) => it.mode === 'asShot' || it.strength > 0).reverse()
  const cutter = pieceCutter(base, size, maskFrame, photoFrame)
  const { photo, W, H } = cutter
  const out = new OffscreenCanvas(W, H)
  const oc = out.getContext('2d', { willReadFrequently: true })!
  oc.drawImage(photo, 0, 0, W, H)
  for (const it of items) {
    const m = fx.masks.find((x) => x.id === it.source)!
    if (it.mode === 'asShot') {
      // The photo as it was, cut to the part.
      const layer = cutter.coverPicture(m)
      const lc = layer.getContext('2d')!
      lc.globalCompositeOperation = 'source-in'
      lc.drawImage(photo, 0, 0, W, H)
      oc.drawImage(layer, 0, 0)
      continue
    }
    const box = cutter.box(m)
    if (!box) continue
    const { bx, by, bw, bh } = box
    const cover = cutter.coverPicture(m).getContext('2d', { willReadFrequently: true })!.getImageData(bx, by, bw, bh).data
    // Read from the photo as it was (another part laid under this one changes
    // nothing it reads), laid over what is there now.
    const src = new OffscreenCanvas(bw, bh)
    const sc = src.getContext('2d', { willReadFrequently: true })!
    sc.drawImage(photo, bx, by, bw, bh, 0, 0, bw, bh)
    const px = sc.getImageData(0, 0, bw, bh).data
    const img = oc.getImageData(bx, by, bw, bh)
    if (!recolourPixels(px, img.data, cover, it)) continue
    oc.putImageData(img, bx, by)
  }
  return withModuleMask(out, photo, cutter, fx)
}

/**
 * The module's own Mask row, as every module's: its parts in their new
 * colours only inside its masks, or everywhere but there. One mask can say
 * where a part's colour may go (only the sign's letters, keyed by colour)
 * across every part at once.
 */
function withModuleMask(out: OffscreenCanvas, photo: CanvasImageSource, cutter: ReturnType<typeof pieceCutter>, fx: EffectParams): OffscreenCanvas {
  const use = fx.maskUse?.recolour
  const masks = (use?.ids ?? []).map((id) => fx.masks.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m && maskOn(m))
  if (!use || !masks.length) return out
  const { W, H } = cutter
  // Where the masks cover, together.
  const cover = new OffscreenCanvas(W, H)
  const cc = cover.getContext('2d')!
  for (const m of masks) cc.drawImage(cutter.coverPicture(m), 0, 0)
  // The new colours cut to the masks (or with them cut out), over the photo as it was.
  const kept = new OffscreenCanvas(W, H)
  const kc = kept.getContext('2d')!
  kc.drawImage(out, 0, 0)
  kc.globalCompositeOperation = use.mode === 'only' ? 'destination-in' : 'destination-out'
  kc.drawImage(cover, 0, 0)
  const done = new OffscreenCanvas(W, H)
  const dc = done.getContext('2d')!
  dc.drawImage(photo, 0, 0, W, H)
  dc.drawImage(kept, 0, 0)
  return done
}
