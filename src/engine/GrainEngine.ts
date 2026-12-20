import { colourKeyOf, edgeColours, EDGE_REACH, KEY_BAND, keyReach } from './maskCover'
import { decodeRaster, rasterKey } from './maskRaster'
import type { EffectParams, LeakSpot, MaskRaster, MaskSection, MaskShape, SectionMask } from './types'
import { composeRepeat, planRepeatDraws, type RepeatGpuItem, type RepeatPlacement } from './repeat'
import { composeKaleido } from './kaleido'
import { AROUND_REACH, aroundValues, channelWeights, keyValue, packKeyColour } from './keyValue'
import { acrossSet } from './gradeParts'
import { colourLineRow, hasColourLine } from './colourLine'
import { composeRecolour, recolourKeptOut, withAsShot } from './recolour'
import { partsOfRepeats, recolourCopyMasks } from './recolourCopies'
import { lightRepeats, withLighting } from './lighting'
import { unbend } from './lensBend'
import { leanName, leanStreakShader, type LeanKind, type LeanVariant } from './streakLean'
import { distanceTo } from '../ml/trace'
import { BLEND_MODE_BY_ID } from './blendModes'
import { DEVELOP_FRAGMENT, baseActive, toneCurveLut, whiteBalanceGains, CURVE_LUT_SIZE } from './base'
import { maskKind, maskOn, streakCleanMasks, withOutline } from './maskShapes'
import { pieceCutter } from './repeat'
import { BLUR_FRAGMENT, BLUR_TAPS, blurArea, blurCover, blurOn, blurReach, blurUniforms, type BlurUniforms } from './blur'
import { DOUBLE_FRAGMENT, LENS_FRAGMENT, LENS_K, PRISM_FRAGMENT, PRISM_MAX, STAMP_FRAGMENT, doubleOn, drawStamp, lensOn, monoMix, monoTone, prismOn, prismReach, readPad, stampText, type PrismPad, type PrismParams } from './extras'
import { LUT_SIZE, curveKey, curveToLut } from './curve'
import { CALM_PACK_FRAGMENT, GLOW_BLUR_FRAGMENT, GLOW_THRESHOLD_FRAGMENT, GLOW_VERTEX } from './glow'

/** The photo as it is, into a target its size (Repeat's copies go over it: drawRepeatCopies). */
const COPY_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uSource;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = texture(uSource, vUv); }`

/**
 * A Repeat piece drawn as composeRepeat draws it on its canvas: its middle
 * at uCentre (photo pixels, row 0 the top, as the photo's texture), turned
 * and scaled (negative: flipped) about it.
 */
const PIECE_VERTEX = `#version 300 es
precision highp float;
uniform vec2 uTarget;
uniform vec2 uCentre;
uniform vec2 uHalf;
uniform vec2 uScale;
uniform float uTurn;
out vec2 vUv;
void main() {
  int i = gl_VertexID;
  vec2 q = vec2((i == 1 || i == 2 || i == 4) ? 1.0 : 0.0, (i == 2 || i == 4 || i == 5) ? 1.0 : 0.0);
  vUv = q;
  vec2 l = (q * 2.0 - 1.0) * uHalf * uScale;
  float c = cos(uTurn);
  float s = sin(uTurn);
  vec2 p = uCentre + vec2(l.x * c - l.y * s, l.x * s + l.y * c);
  gl_Position = vec4(p / uTarget * 2.0 - 1.0, 0.0, 1.0);
}`

const PIECE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uPiece;
uniform float uOpacity;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 c = texture(uPiece, vUv);
  outColor = vec4(c.rgb, c.a * uOpacity);
}`
import { COLLAGE_FRAGMENT, collageLayers, lookupCollageImage, chooseCollagePhoto, type CollageLayer } from './collage'
import { defectKey, generateDefectLayer } from '../sources/defects'
import { DEFAULT_GLASS, DEFAULT_PALETTE, EDGE_KINDS, PAPER_KINDS, edgePixelSize, matchedEdgePixel, REFERENCE_PLATE_SD, glassAmount } from './types'
import { FRAGMENT_SHADER, FRAGMENT_SHADER_LIGHT, TILING_MIRROR, TILING_REPEAT, TILING_STOCHASTIC, VERTEX_SHADER } from './shaders'
import { SURFACE_FRAGMENT, SURFACE_GAINS, SURFACE_UNITS, surfaceKindIndex, surfaceOn } from './surface'
import { sizeOf, surfaceImageOf } from './surfaceImages'
import {
  MAX_BAND_GUIDES,
  MAX_LEAK_SPOTS,
  MAX_PALETTE,
  MAX_STREAKS,
  MAX_STREAK_FIXES,
  MAX_FIX_COLOURS,
  MAX_MASKS,
  MASK_SECTIONS,
  activeBorder,
  photoFrame,
  type BorderParams,
  printSize,
  printSizeOf,
  shapeFrame,
  shapeMeasure,
  type Rect,
  type Rgb,
  type BlendParams,
  type RenderRequest,
  type StreakShape,
  type Size,
  type TextureSource,
  type TilingMode,
} from './types'
import { extractPalette, NEUTRAL_PALETTE, samplePixels, type Palette } from './palette'
import { FIXED_PALETTES, paletteColours, paletteLuma, paletteSpacing, photoPalette } from './pixelPalettes'
import { resolveParams, tintOf } from './resolve'
import { MIN_OUTLINE_POINTS, PATH_SAMPLES, SDF_RANGE, isRounded, roundedOutline, samplesPerSpan, sampleOutline, shapeMetrics } from './leaks'
import { MAX_BLOBS } from './blobs'
import { ACTION_INDEX, hsvOf, livePicks, MAX_PICKS } from './colourPicks'
import { END_SAMPLES, endTable, MAX_CONVERGE, radialCircle, PATH_LEVELS, pathFlow, signedDistance, streakCoords, streakMirrorAt, streakVanish, STREAK_LAYER_SIZE, STREAK_MARCH, SWEPT_PATH_SAMPLES } from './streaks'
import { MAX_HUE_MOVES, packHueMoves, stockById } from './stocks'

const TILING_INDEX: Record<TilingMode, number> = {
  repeat: TILING_REPEAT,
  mirror: TILING_MIRROR,
  stochastic: TILING_STOCHASTIC,
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

interface CachedTexture {
  texture: WebGLTexture
  source: unknown
  wrap: number
}

interface RenderTarget {
  texture: WebGLTexture
  framebuffer: WebGLFramebuffer
  width: number
  height: number
}

/**
 * Resolution the glow is computed at, on the longest side. The glow is a wide
 * blur of the highlights, so it carries no detail worth more than this, and
 * keeping it small makes a large radius cheap.
 */
/** Whether any colour in these settings is read from the photo. */
/** Hue of an sRGB colour, 0..1 around the circle. */
function hueOf([r, g, b]: [number, number, number]): number {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d <= 0) return 0
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return h / 6
}

function usesPalette(p: BlendParams): boolean {
  const fx = p.effects
  const g = fx.grade
  // The gradient map always reads the photo, for its tonal range.
  if (g.mapAmount > 0 || g.blobs.length > 0) return true
  const colours = [
    fx.glowColour,
    fx.leaks.colour,
    g.shadowTint,
    g.highlightTint,
    g.mapShadow,
    g.mapMid,
    g.mapHigh,
    g.isolateColour,
    g.popColour,
    g.restColour,
  ]
  for (const spot of fx.leaks.spots) if (spot.colour) colours.push(spot.colour)
  if (fx.recolour?.enabled) for (const it of fx.recolour.items) colours.push(it.colour)
  return colours.some((c) => c.source !== 'manual')
}

/** A whole-frame working size with the given long side, keeping aspect. */
function workingSize(base: Size, longSide: number): Size {
  const aspect = base.width / base.height
  return {
    width: Math.max(8, Math.round(aspect >= 1 ? longSide : longSide * aspect)),
    height: Math.max(8, Math.round(aspect >= 1 ? longSide / aspect : longSide)),
  }
}

const GLOW_SIZE = 320
/** How far a subject's trail starts under its traced outline, short-side units (uStreakUnder). */
const SUBJECT_UNDER = 0.004

/**
 * How far a subject's trail runs on under its outline, short-side units: a
 * hair, where its subject is held in front hard; as far in as the hold lets
 * any of the streak through where it is soft (feathered inside, or keyed),
 * so the streak under it fades with the hold instead of stopping a few
 * pixels in, a hard line round the outline at half strength (Dec 8).
 */
/**
 * A trail's subject feathered Outside: the subject held in front hard, at
 * its edge, and each bar eased in along its length over the feather from
 * where it leaves it. Held off softly round the subject instead, a wide
 * feather emptied everything near it, the bars passing beside it too, and
 * the bare photo showed there as a glow (Dec 8). Its mask's id, how far
 * (short-side units) and how much (its Fade: the share held back at the
 * edge); null where it isn't so.
 */
export function subjectFadeIn(shape: Pick<StreakShape, 'subject' | 'mode' | 'maskIds' | 'maskMode'>, masks: MaskShape[]): { mask: string; reach: number; amount: number } | null {
  if (!shape.subject || shape.mode !== 'trail') return null
  const m = masks.find((x) => x.id === shape.subject!.mask)
  if (!m || m.owner !== 'streak' || m.featherAt !== 'outside' || !((m.feather ?? 0) > 0)) return null
  if (!(shape.maskIds ?? []).includes(m.id) || shape.maskMode === 'only') return null
  return { mask: m.id, reach: m.feather, amount: Math.min(1, Math.max(0, m.fade ?? 1)) }
}

export function subjectUnder(shape: Pick<StreakShape, 'subject' | 'mode' | 'maskIds' | 'maskMode'>, masks: MaskShape[]): number {
  if (!shape.subject || shape.mode !== 'trail') return 0
  const m = masks.find((x) => x.id === shape.subject!.mask)
  if (!m || m.enabled === false || !(shape.maskIds ?? []).includes(m.id) || shape.maskMode === 'only') return SUBJECT_UNDER
  let reach = (m.feather ?? 0) * (m.featherAt === 'inside' ? 1 : m.featherAt === 'centre' ? 0.5 : 0)
  // Keyed all through, anywhere in it may let the streak through; at the edge, its band.
  if (m.key && m.key !== 'off') reach = m.keyAt === 'edge' ? Math.max(reach, m.keyBand ?? KEY_BAND) : 4
  return reach > 0 ? SUBJECT_UNDER + Math.max(0, shape.subject.inset) + reach : SUBJECT_UNDER
}
/**
 * Working resolution of the detail pass behind edge glow and crunch. Both work
 * at a few pixels' reach, so this needs to be much finer than the glow; it is
 * still fixed per frame, never per crop, so the preview matches the export.
 */
const DETAIL_SIZE = 1024
/** The streaked photo's long side in a draft (see RenderRequest.draft). */
const DRAFT_PASS_SIZE = 320
/**
 * Largest render, in pixels, whose streaks are kept for the next (see
 * cacheStreaks): a view, not an export, which renders once.
 */
const STREAK_CACHE_MAX_PX = 4096 * 2304
/** Pixels per strip of a pass with the streak search (see drawStrips): some tens of milliseconds of GPU each. */
const STRIP_PX = 120_000
/** How many render sizes keep their streaks: the view, a draft, the loupe, a small render. */
const STREAK_CACHE_SLOTS = 4
/**
 * Graphics memory the streak caches may hold between them (32 bytes a
 * pixel): a few views' sizes, while a large one takes the room of several.
 * Laptops share their graphics memory with everything else.
 */
const STREAK_CACHE_BUDGET = 320 * 1024 * 1024
/**
 * One band of an export's streaks, in pixels with its margins: its cache
 * and the lean draws' targets (80 bytes a pixel between them) are held for
 * a band at a time and freed after the export.
 */
const STREAK_TILE_PX = 2048 * 2048
/**
 * Largest render whose Prism target (4 bytes a pixel, the picture's own
 * size) is kept for the next: a view's. An export's is freed after it.
 */
const PRISM_KEEP_PX = 4096 * 2304

/** The halo's reach is a few percent of the frame, so a coarse blur is plenty. */
const HALO_SIZE = 512

function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }
  return new OffscreenCanvas(width, height)
}

/**
 * The single blend implementation in the app.
 *
 * It knows about WebGL and nothing else — no React, no IndexedDB, no file
 * pickers, no notion of "preview" vs "export". Callers differ only in the
 * `region` and `outputSize` they ask for, which is what guarantees the export
 * matches what the preview showed.
 */
/** A texture array of shapes, one layer per shape, and what each layer was drawn from. */
interface LayerStore {
  texture: WebGLTexture | null
  depth: number
  /** Each layer's side, texels (see layerSide). */
  size?: number
  keys: string[]
  unit: number
  /** Per layer drawn as a distance field: the deepest point inside, in its units (see LayerShape.sdf). */
  deepest?: number[]
  /** Each layer's pixels as last drawn: what a glow field is worked out from (LayerShape.glowFrom). */
  pixels?: (OffscreenCanvas | Uint8ClampedArray)[]
}

/** What a layer is drawn from. Streak modes also get the near-edge channel. */
interface LayerShape {
  outline: { x: number; y: number }[]
  feather: number
  mode?: 'fill' | 'trail' | 'mask'
  trailLength?: number
  /**
   * A keyed mask under a collage: what its key measures (brightness, or
   * blue) in the photo as it was, before the collage, kept in the layer's
   * blue. A sky laid in is not what the key was set against: read from the
   * collaged photo, a darker new sky passed for the subject.
   */
  keyOn?: 'brightness' | 'blue' | 'colour' | 'around'
  /** With keyOn 'colour': the colour it is like; with 'blue', the colour whose channel it reads. */
  keyColour?: Rgb
  /**
   * A light's even glow (LightShape.even): how bright its glow is at each
   * point by distance alone from the edge of the mask in layer `layer` (of
   * the same store, drawn before it), out to `reach`, in red. Lit by how
   * much of the subject is near, a big part glowed far and a small end (a
   * bird's head) hardly at all.
   */
  glowFrom?: { layer: number; reach: number; tail: boolean }
  /**
   * A leak shape: drawn as a signed distance field instead (r high, g low
   * byte; -SDF_RANGE..SDF_RANGE), its outline in fractions of `frame` (the
   * print), distances scaled by `scale` into the leaks' units (the print's
   * short side). Straight lines between the points, as masks and streaks.
   */
  sdf?: { frame: Rect; scale: number }
  /** A subject mask's selection, drawn as itself rather than from the outline (which is then its bounds). */
  raster?: MaskRaster
  /**
   * Drawn again at each of a repeat's copies (a streak off the copies too,
   * and its subject in front of them): moved from `from` to `to` by `m`
   * (canvas order a b c d), in shape units. `skipSelf`: not where the shape
   * itself is (the repeat's original taken out).
   */
  copies?: { from: { x: number; y: number }; to: { x: number; y: number }; m: [number, number, number, number] }[]
  skipSelf?: boolean
  /**
   * Drawn again, only its part inside `clip` (an outline, as `outline`), at
   * each of `copies` (as above): a light's subject where a repeat copied a
   * piece of it.
   */
  clippedCopies?: { clip: { x: number; y: number }[]; copies: NonNullable<LayerShape['copies']> }[]
  /** Its box the whole frame (and more round it, by the feather): what goes in later may be anywhere (withStreakBars). */
  boxAll?: true
  /**
   * Other layers of the same store (drawn before it) joined in: layer
   * `layer`, its outline `outline` (as `outline`), drawn where it is (unless
   * skipSelf) and at each of `copies`; their red held to half, so a
   * selection's key still decides inside them (a light's subject joined
   * with a Repeat's piece and copies, LightShape.withRepeats).
   */
  withLayers?: { layer: number; outline: { x: number; y: number }[]; copies: NonNullable<LayerShape['copies']>; skipSelf: boolean }[]
  /**
   * A light's subject (LitCopies): read as a selection's painting is
   * (uMaskShape z), its own fill let go to half unless it is a selection, so
   * its key decides inside it as before; what is joined to it (copies,
   * pieces) painted in, solid, the key not cutting their windows; and gaps
   * up to `fill` wide (shape units) filled, painted in too.
   */
  solid?: { fill: number }
  /**
   * Matched to the photo at its edge: how much of the subject each pixel in
   * the band is, by its colour against the colours just inside and just
   * outside (maskCover.ts edgeColours), worked out here and kept in the
   * layer's blue. Not under a collage, which has the blue for its own key.
   */
  colourKey?: boolean
  /**
   * Matched at the edge against the photo as shot, not as Recolour leaves it:
   * Recolour's own parts. Read recoloured, each part's edge was found again
   * at every move of a Recolour slider (a second and more with three parts)
   * and moved with its own new colour.
   */
  asShot?: boolean
}

/**
 * A raster mask's cells, decoded once: red is the cells themselves, and the
 * distance from each cell to the edge, signed (inside positive), for the
 * feather's ramp. A few kept, most recent last.
 */
const rasterLooks = new Map<string, { red: OffscreenCanvas; signed: Float32Array; ramps: Map<number, OffscreenCanvas> }>()
const rasterEdges = new Map<string, { signed: Float32Array; ramps: Map<number, OffscreenCanvas> }>()
function rasterLook(r: MaskRaster) {
  const id = rasterKey(r)
  let look = rasterLooks.get(id)
  if (look) {
    rasterLooks.delete(id)
    rasterLooks.set(id, look)
    return look
  }
  const grid = decodeRaster(r)
  // Red: what was painted by hand (maskCover): half for neither, full for
  // painted in, none for painted out.
  const red = new OffscreenCanvas(r.w, r.h)
  const img = new ImageData(r.w, r.h)
  const pin = r.paintIn ? decodeRaster({ w: r.w, h: r.h, runs: r.paintIn }) : null
  const pout = r.paintOut ? decodeRaster({ w: r.w, h: r.h, runs: r.paintOut }) : null
  const psure = r.paintSure ? decodeRaster({ w: r.w, h: r.h, runs: r.paintSure }) : null
  for (let i = 0; i < grid.length; i++) {
    img.data[i * 4] = pout?.[i] ? 0 : psure?.[i] ? 255 : pin?.[i] ? 191 : 128
    img.data[i * 4 + 3] = 255
  }
  red.getContext('2d')!.putImageData(img, 0, 0)
  // The distances, and the ramps made from them, depend on its cells alone:
  // a brush stroke changes only the painting, so they are kept across it.
  const cellsKey = `${r.w}x${r.h}:${r.runs}`
  let edge = rasterEdges.get(cellsKey)
  if (!edge) {
    const toOut = distanceTo(grid, r.w, r.h, 0)
    const toIn = distanceTo(grid, r.w, r.h, 1)
    const signed = new Float32Array(grid.length)
    for (let i = 0; i < grid.length; i++) signed[i] = grid[i] ? toOut[i] - 0.5 : 0.5 - toIn[i]
    edge = { signed, ramps: new Map() }
    rasterEdges.set(cellsKey, edge)
    while (rasterEdges.size > 8) rasterEdges.delete(rasterEdges.keys().next().value!)
  }
  look = { red, signed: edge.signed, ramps: edge.ramps }
  rasterLooks.set(id, look)
  while (rasterLooks.size > 8) rasterLooks.delete(rasterLooks.keys().next().value!)
  return look
}
/** A drawn or selected mask keyed only along its edge (MaskShape.keyAt). */
const edgeKeyed = (m: MaskShape) => m.keyAt === 'edge' && m.key !== 'off' && (maskKind(m) === 'outline' || maskKind(m) === 'subject')

/** The feather's ramp over a raster mask (see buildLayers' green): 0.5 on the edge, 1 a feather in, 0 a feather out. */
function rasterRamp(r: MaskRaster, cells: number): OffscreenCanvas {
  const look = rasterLook(r)
  const at = Math.round(cells * 10) / 10
  let ramp = look.ramps.get(at)
  if (ramp) return ramp
  ramp = new OffscreenCanvas(r.w, r.h)
  const img = new ImageData(r.w, r.h)
  for (let i = 0; i < look.signed.length; i++) {
    const g = at > 0 ? Math.min(1, Math.max(0, 0.5 + look.signed[i] / (2 * at))) : look.signed[i] > 0 ? 1 : 0
    img.data[i * 4 + 1] = Math.round(g * 255)
    img.data[i * 4 + 3] = 255
  }
  ramp.getContext('2d')!.putImageData(img, 0, 0)
  look.ramps.set(at, ramp)
  if (look.ramps.size > 6) look.ramps.delete(look.ramps.keys().next().value!)
  return ramp
}

/** The side a distance field is worked out at before it is laid into its layer. */
const SDF_WORK = 512

/** Squared distance to the nearest set cell, per row then column (Felzenszwalb–Huttenlocher). */
/** Resolution a light's even glow is worked out at: it is soft, and scaled up smoothly. */
const GLOW_FIELD_WORK = 384

/**
 * How bright the glow round a subject is at a distance from its edge (a
 * share of its reach), as the shader's glow (maskAt in shaders.ts) is
 * beside a long straight edge: the same 40 spiral samples, each covered by
 * the subject as far round its ring as lies past the edge. A table of 256
 * from the edge (1) to the reach (0), with or without the tail and rim.
 */
const glowProfiles = new Map<boolean, Float32Array>()
export function glowProfile(tail: boolean): Float32Array {
  const kept = glowProfiles.get(tail)
  if (kept) return kept
  const table = new Float32Array(256)
  const beyond = (r: number, d: number) => (r <= d ? 0 : Math.acos(d / r) / Math.PI)
  for (let j = 0; j < 256; j++) {
    const d = j / 255
    let sum = 0
    let total = 0
    let rimSum = 0
    let rimTotal = 0
    for (let k = 0; k < 40; k++) {
      let t = (k + 0.5) / 40
      let rad = Math.sqrt(t)
      if (tail) {
        t = k < 16 ? (k + 0.5) / 16 : (k - 16 + 0.5) / 24
        rad = Math.sqrt(t) * (k < 16 ? 0.15 : 1)
      }
      const w = Math.exp(-3 * Math.sqrt(t))
      const m = beyond(rad, d)
      if (tail && k < 16) {
        rimSum += w * m
        rimTotal += w
      } else {
        sum += w * m
        total += w
      }
    }
    const glow = Math.min(1, Math.max(0, (2 * sum) / total))
    if (tail) {
      const rim = Math.min(1, Math.max(0, (2 * rimSum) / rimTotal)) * 0.8
      table[j] = 1 - (1 - glow * glow) * (1 - rim)
    } else table[j] = glow
  }
  glowProfiles.set(tail, table)
  return table
}

/**
 * A light's even glow over the layer box `to` (LayerShape.glowFrom): from
 * the subject's layer (`src`, its inside as maskCover reads it, over `from`: left, top,
 * side), how far each point is from its edge, and the glow there by
 * glowProfile. RGBA, the glow in red; the layer's own size.
 */
export function glowField(src: Uint8ClampedArray, size: number, from: ArrayLike<number>, to: { left: number; top: number; side: number }, reach: number, tail: boolean): Uint8ClampedArray {
  const N = Math.min(size, GLOW_FIELD_WORK)
  const cell = to.side / N
  const inside = new Uint8Array(N * N)
  const [fl, ft, fs] = [from[0], from[1], from[2]]
  for (let y = 0; y < N; y++) {
    const v = (to.top + (y + 0.5) * cell - ft) / fs
    if (v < 0 || v >= 1) continue
    const sy = Math.min(size - 1, Math.floor(v * size))
    for (let x = 0; x < N; x++) {
      const u = (to.left + (x + 0.5) * cell - fl) / fs
      if (u < 0 || u >= 1) continue
      const sx = Math.min(size - 1, Math.floor(u * size))
      // A drawn outline: filled in red. A selected subject: its edge in green
      // (half on it), its painting in red (half where unpainted, none painted out).
      const o = (sy * size + sx) * 4
      if (src[o] > 165 || (src[o] > 64 && src[o + 1] > 127)) inside[y * N + x] = 1
    }
  }
  const toIn = distanceSquared(inside, N)
  const table = glowProfile(tail)
  const work = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) {
    const d = inside[i] ? 0 : Math.max(0, Math.sqrt(toIn[i]) - 0.5) * cell
    const at = d / Math.max(reach, 1e-6)
    work[i] = at >= 1 ? 0 : table[Math.round(at * 255)]
  }
  const out = new Uint8ClampedArray(size * size * 4)
  const f = (N - 1) / Math.max(size - 1, 1)
  for (let y = 0; y < size; y++) {
    const sy = y * f
    const y0 = Math.floor(sy)
    const y1 = Math.min(N - 1, y0 + 1)
    const ty = sy - y0
    for (let x = 0; x < size; x++) {
      const sx = x * f
      const x0 = Math.floor(sx)
      const x1 = Math.min(N - 1, x0 + 1)
      const tx = sx - x0
      const a = work[y0 * N + x0] + (work[y0 * N + x1] - work[y0 * N + x0]) * tx
      const b = work[y1 * N + x0] + (work[y1 * N + x1] - work[y1 * N + x0]) * tx
      const o = (y * size + x) * 4
      out[o] = Math.round((a + (b - a) * ty) * 255)
      out[o + 3] = 255
    }
  }
  return out
}

function distanceSquared(seed: Uint8Array, n: number): Float32Array {
  const INF = 1e20
  const out = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) out[i] = seed[i] ? 0 : INF
  const f = new Float32Array(n)
  const d = new Float32Array(n)
  const v = new Int32Array(n)
  const z = new Float32Array(n + 1)
  const pass = (get: (k: number) => number, set: (k: number, x: number) => void) => {
    for (let q = 0; q < n; q++) f[q] = get(q)
    let k = 0
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) {
        k--
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      }
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
    }
    for (let q = 0; q < n; q++) set(q, d[q])
  }
  for (let y = 0; y < n; y++) pass((x) => out[y * n + x], (x, val) => (out[y * n + x] = val))
  for (let x = 0; x < n; x++) pass((y) => out[y * n + x], (y, val) => (out[y * n + x] = val))
  return out
}

/** The photo the masks' keys are read from, before the collage (see LayerShape.keyOn). */
/** How finely the colours either side of an edge are worked out: they are smooth, so a few hundred cells. */
const COLOUR_WORK = 256

/**
 * A mask matched to the photo at its edge, its blue: each pixel's share of
 * the subject by its colour (maskCover.ts colourKeyOf), from the colours
 * just inside and just outside it. `data` is the layer (red: the mask, green:
 * the ramp across its edge); `place` puts the photo on the layer (scale x, y,
 * offset x, y), `band` is the edge ramp's half width in layer pixels.
 */
/** smoothstep, as colourKeyOf takes a mask's own edge from its ramp. */
const smoothKey = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
function colourKeyLayer(data: Uint8ClampedArray, size: number, image: TextureSource, place: number[], band: number): void {
  const photo = new OffscreenCanvas(size, size)
  const pc = photo.getContext('2d')!
  pc.imageSmoothingQuality = 'high'
  pc.setTransform(place[0], 0, 0, place[1], place[2], place[3])
  // Pixels as they are (a test's ImageData) go on a canvas first: they cannot be drawn.
  let drawable = image as CanvasImageSource
  if (image instanceof ImageData) {
    const c = new OffscreenCanvas(image.width, image.height)
    c.getContext('2d')!.putImageData(image, 0, 0)
    drawable = c
  }
  pc.drawImage(drawable, 0, 0)
  const src = pc.getImageData(0, 0, size, size).data
  // The photo and the ramp small, for the colours either side.
  const N = Math.min(COLOUR_WORK, size)
  const f = size / N
  const px = new Uint8ClampedArray(N * N * 4)
  const ramp = new Float32Array(N * N)
  const step = Math.max(1, Math.floor(f / 2))
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let r = 0, g = 0, b = 0, gr = 0, k = 0, on = 0
      for (let yy = Math.floor(y * f); yy < Math.min(size, Math.floor((y + 1) * f)); yy += step)
        for (let xx = Math.floor(x * f); xx < Math.min(size, Math.floor((x + 1) * f)); xx += step) {
          const o = (yy * size + xx) * 4
          gr += data[o + 1]
          k++
          // Past the photo's edge the layer has nothing: not a colour of either side.
          if (src[o + 3] < 128) continue
          r += src[o]
          g += src[o + 1]
          b += src[o + 2]
          on++
        }
      const o = (y * N + x) * 4
      px[o] = on ? r / on : 0
      px[o + 1] = on ? g / on : 0
      px[o + 2] = on ? b / on : 0
      px[o + 3] = on * 2 > k ? 255 : 0
      ramp[y * N + x] = gr / k / 255
    }
  const { fg, bg } = edgeColours(px, ramp, N, N, (band / f) * EDGE_REACH + 2)
  // How far the colours may decide: not deeper into a thin part than a share of its thickness (keyReach).
  const inside = new Uint8Array(size * size)
  for (let i = 0; i < inside.length; i++) inside[i] = data[i * 4] > 127 ? 1 : 0
  const weights = keyReach(inside, size, size, distanceTo(inside, size, size, 0), distanceTo(inside, size, size, 1), band)
  for (let y = 0; y < size; y++) {
    const sy = Math.min(N - 1.001, Math.max(0, (y + 0.5) / f - 0.5))
    const y0 = Math.floor(sy)
    const ty = sy - y0
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4
      // Everywhere, not only in the band: painting in where the photo decides uses it too.
      const g = data[o + 1] / 255
      const sx = Math.min(N - 1.001, Math.max(0, (x + 0.5) / f - 0.5))
      const x0 = Math.floor(sx)
      const tx = sx - x0
      const a = (y0 * N + x0) * 3
      const b = a + 3
      const c = a + N * 3
      const d = c + 3
      const lerp = (m: Float32Array, ch: number) => {
        const top = m[a + ch] + (m[b + ch] - m[a + ch]) * tx
        const bot = m[c + ch] + (m[d + ch] - m[c + ch]) * tx
        return top + (bot - top) * ty
      }
      const v = colourKeyOf(src[o] / 255, src[o + 1] / 255, src[o + 2] / 255, lerp(fg, 0), lerp(fg, 1), lerp(fg, 2), lerp(bg, 0), lerp(bg, 1), lerp(bg, 2), g)
      const own = smoothKey(0.35, 0.65, g)
      data[o + 2] = Math.round((own + (v - own) * weights[y * size + x]) * 255)
    }
  }
}

interface KeySource {
  image: TextureSource
  size: Size
  /** Where the photo sits in the print, print px. */
  frame: Rect
}

/** A small id for each photo source, for the layers' keys. */
const sourceIds = new WeakMap<object, number>()
let nextSourceId = 1
const sourceIdOf = (o: object) => {
  let id = sourceIds.get(o)
  if (!id) sourceIds.set(o, (id = nextSourceId++))
  return id
}

/** Lines across a shape in the streaks' line table, at most. */
const LINE_TABLE_WIDTH = 1024

/** The edit without its streaks that are switched off: kept, not drawn. */
const withoutOffStreaks = (p: BlendParams): BlendParams =>
  p.effects.streaks.shapes.some((sh) => sh.enabled === false)
    ? { ...p, effects: { ...p.effects, streaks: { ...p.effects.streaks, shapes: p.effects.streaks.shapes.filter((sh) => sh.enabled !== false) } } }
    : p

/** What a spot is, for the shader (uLeakAxis.w): a leak 0, a burn 1, a light from Lighting 2, or one that only tints 3. */
const leakCode = (spot: LeakSpot) => (spot.kind === 'burn' ? 1 : spot.lightMode === 'tint' ? 3 : spot.lightMode === 'add' ? 2 : 0)

/** Whether a light is held behind the streaks (its edge then follows their bars' ends). */
const lightBehind = (spots: LeakSpot[]) => spots.some((s) => s.hold?.behindStreaks)

export type EngineReport = (level: 'info' | 'warning' | 'error', message: string, extra?: Record<string, unknown>) => void
let engineReport: EngineReport | null = null

/**
 * Where engines report what the page can't otherwise see: a lost WebGL
 * context, a shader that took seconds to compile (Windows turns WebGL into
 * Direct3D, and its compiler is far slower on the big shaders). The page
 * sends it to Sentry; the render worker passes it to the page.
 */
export function setEngineReporter(report: EngineReport | null): void {
  engineReport = report
}

/** How long a build of the look's shader took, every time, on which GPU: the usage counts' perf numbers (setEngineTiming). */
export type EngineTiming = (what: string, gpu: string, ms: number) => void
let engineTiming: EngineTiming | null = null

/** Where engines say how long the look's shader took to build; the render worker passes it to the page. */
export function setEngineTiming(timing: EngineTiming | null): void {
  engineTiming = timing
}

/** The crossing table: lines per streak, texels per line, and the row it starts at in the paths' texture (shaders.ts). */
const CROSS_LINES = 2048
const CROSS_TEXELS = 4
const CROSS_ROW = MAX_STREAKS * 2 * PATH_LEVELS

/**
 * The look's shader on a GPU with few uniforms (GrainEngine.fitToGpu): how
 * many masks, light leaks, leak path samples and samples along a trail's end
 * line it holds. Each array of these is a row (or rows) of the 256 such GPUs have.
 * Counted as a strict driver counts (every value its own row, as ANGLE on an
 * Adreno 650 did, Nov 22): this is 243 rows for the look; 4 leaks and 16 path
 * samples were 276, and failed there. The streak programs are 8–72 rows.
 */
const FEW = { masks: 2, leaks: 1, leakPath: 4, endSamples: 4, streaks: 1 }

/**
 * The dither's own dots, in print px: 1.5, the size the stippled recipes
 * had from their grain (Scale 1.5); one pixel is a speckle that reads harsh.
 */
const DITHER_DOT = 1.5

/** A shader build this slow is noted (a breadcrumb for the next report)… */
const SLOW_COMPILE_MS = 1500
/** …and this slow, reported: on Windows a few seconds is usual (FXC), this is a wait someone sees. */
const REPORT_COMPILE_MS = 10_000
/** A program building: its parts, when it started, and when it said it was finished (watchBuild). */
interface Build {
  program: WebGLProgram
  vs: WebGLShader
  fs: WebGLShader
  started: number
  doneAt?: number
}
/** How long a build took: to when it said it was finished, or, not heard yet, to now (it was waited for). */
const builtIn = (b: Build) => (b.doneAt ?? performance.now()) - b.started
const compileLevel = (ms: number): 'info' | 'warning' | 'error' => (ms > 30_000 ? 'error' : ms > REPORT_COMPILE_MS ? 'warning' : 'info')

/**
 * A new shader, or a clear error when the context is lost: then createShader
 * gives null, and handing that on threw "Argument 1 ('shader') to
 * shaderSource must be an instance of WebGLShader" (iPhones in Instagram's
 * browser, Nov 25), which no one could read as a lost GPU.
 */
function newShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('The GPU context was lost: no shader could be made.')
  gl.shaderSource(shader, src)
  gl.compileShader(shader)
  return shader
}
/**
 * How long a streak program building in the background is waited on by its
 * "finished" signal (KHR_parallel_shader_compile). Past this the build is
 * asked for directly, which waits for it: on some Windows machines the
 * signal never came and the streaks never drew.
 */
const LEAN_SIGNAL_MS = 20_000
/** Streaks still not drawn this long after a render first wanted them: reported, with each program's state. */
const STREAKS_STUCK_MS = 30_000

/** Whether an engine on the page may start its shader builds now (GrainEngine.built), set by the render client. */
let buildGate: (() => boolean) | null = null
export function setBuildGate(gate: () => boolean): void {
  buildGate = gate
}

/**
 * Thrown by render while the look's shader is still being built in the
 * background (GrainEngine.background): nothing to draw yet, try again soon.
 */
export class ShaderPending extends Error {
  constructor() {
    super('The look is still being prepared.')
    this.name = 'ShaderPending'
  }
}

type MainKey = 'full' | 'light'

/**
 * Where a radial paper fill starts: the paper nearest the print's middle
 * (the photo's edge, halfway along its nearest side), as a distance from the
 * middle in halves of the print. The fill runs from there to the corners.
 */
export function paperRadialFrom(base: Size, border: BorderParams): number {
  const print = printSize(base, border)
  const f = photoFrame(base, border)
  const hx = print.width / 2
  const hy = print.height / 2
  const d = Math.min((hx - f.x) / hx, (f.x + f.width - hx) / hx, (hy - f.y) / hy, (f.y + f.height - hy) / hy)
  return Math.max(0, Math.min(1.3, d))
}

/**
 * The block the picture is read in, print px (1: every pixel): Pixel art's,
 * or Dither's dot size when its Whole blocks is on, so no dot is split.
 */
function blockSize(fx: EffectParams): number {
  const art = Math.max(1, fx.pixelArt.pixelate)
  const d = fx.dither
  const dots = d.blocks && d.enabled !== false && d.amount > 0 ? Math.max(1, d.pixel) : 1
  return art > 1 ? art : dots
}

/**
 * Whether the dither reads the calm texture: Transitions only, or Pixel dots
 * with Only where it blends (ditherBlendRoom in the shader).
 */
function calmWanted(fx: EffectParams): boolean {
  return (fx.dither.transitionsOnly > 0 && (fx.dither.amount > 0 || fx.palette.amount > 0)) || (fx.dither.amount > 0 && fx.dither.pixel > 1 && !!fx.dither.blendOnly)
}

/**
 * Keep lines for the blocks the picture is read in: Pixel art's when it
 * makes them; else Dither's Keep detail (Whole blocks), negative, which keeps
 * a whole block with detail in it as pixels rather than one pixel at a time.
 */
function keepLinesOf(fx: EffectParams): number {
  if (Math.max(1, fx.pixelArt.pixelate) > 1) return fx.pixelArt.keepLines ?? 0
  return blockSize(fx) > 1 ? -(fx.dither.keepLines ?? 0) : 0
}

export class GrainEngine {
  /**
   * Build the look's shaders in the background and never wait for one: render
   * throws ShaderPending until the shader without streaks is built, and leaves
   * streaks out (streaksLeftOut) until theirs is. On Windows those builds take
   * from seconds to many minutes (Direct3D's compiler), and waiting for one
   * held up every other GPU job in the window, so the app froze. Set by the
   * render worker; other engines (export, the dropper) wait as before.
   */
  background = false
  /** The last render left streaks out: their shader is still being built, or failed to build. */
  streaksLeftOut = false
  /** Shaders being built, not yet checked. */
  private building: Partial<Record<MainKey, Build>> = {}
  /** Shaders that failed to build, with why. */
  private mainFailed: Partial<Record<MainKey, string>> = {}
  /** Which shader this render uses: with streaks or without. */
  private renderStreaks = false
  /**
   * How streaks are drawn: 'lean', by small programs of their own
   * (streakLean.ts) into the streak cache, the look's shader built without
   * them; or 'full', in the look's own shader, as before, where float
   * targets (which the lean programs need) cannot be drawn. The full shader
   * took Direct3D's compiler (Windows) minutes and then crashed it.
   */
  streakImpl: 'full' | 'lean' = 'lean'
  /** This render draws its streaks with the lean program. */
  private leanOn = false
  private leans: Partial<Record<string, WebGLProgram>> = {}
  readonly canvas: AnyCanvas
  private gl: WebGL2RenderingContext
  private program!: WebGLProgram
  private mains: { full?: { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> }; light?: { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> } } = {}
  private vao: WebGLVertexArrayObject
  private uniforms: Record<string, WebGLUniformLocation | null> = {}
  private baseCache: CachedTexture | null = null
  private grainCache: CachedTexture | null = null
  private lutTexture: WebGLTexture | null = null
  private lutKey = ''
  private glowProgram: WebGLProgram | null = null
  private blurProgram: WebGLProgram | null = null
  private glowTargets: [RenderTarget, RenderTarget] | null = null
  /** The streaks' line table (see lineTablePass in the shader): a row per shape. */
  private lineTable: { texture: WebGLTexture; framebuffer: WebGLFramebuffer } | null = null
  private glowKey = ''
  private glowResult: RenderTarget | null = null
  private detailTargets: [RenderTarget, RenderTarget] | null = null
  private detailKey = ''
  private detailResult: RenderTarget | null = null
  private haloTargets: [RenderTarget, RenderTarget] | null = null
  private haloKey = ''
  private haloResult: RenderTarget | null = null
  private structureTargets: [RenderTarget, RenderTarget] | null = null
  private structureKey = ''
  private structureResult: RenderTarget | null = null
  private calmTargets: [[RenderTarget, RenderTarget], [RenderTarget, RenderTarget]] | null = null
  private calmKey = ''
  private calmResult: [RenderTarget, RenderTarget] | null = null
  /** The two calm blurs' brightness in one texture (r fine, g wide): the main pass has no unit to spare for two. */
  private calmPacked: RenderTarget | null = null
  private calmPackProgram: WebGLProgram | null = null
  private streakGlowTargets: [RenderTarget, RenderTarget] | null = null
  private streakGlowKey = ''
  private streakGlowResult: RenderTarget | null = null
  private blank: WebGLTexture | null = null
  private glowBaseSource: unknown = null
  /**
   * What the wide passes (glow, detail, halo, structure, calm) are blurred
   * from: the photo, or with streaks on, the photo as streaked, rendered at
   * their working size (see buildStreaked) so what the streaks cover does not
   * glow through them. passId names it, for the passes' caches.
   */
  private passSource: { texture: WebGLTexture; size: Size } | null = null
  private passId: unknown = null
  private streaked: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  private streakedKey = ''
  /**
   * Round the streaks' keyed masks, the colours surely behind them and
   * surely in front, mipmapped, for cleaning their edges (see buildMatte).
   */
  private matte: { back: WebGLTexture; fore: WebGLTexture; framebuffers: WebGLFramebuffer[]; width: number; height: number } | null = null
  private matteKey = ''
  private matteOn = false
  /**
   * The streak search's results for the last renders, one texel per output
   * pixel: the streaked photo before the look and how streaked (a), and
   * where each pixel's colour came from (b). One per render size, the least
   * recently used replaced, so a drag's drafts, the loupe and the small
   * renders in between do not throw out the view's.
   */
  private streakCache: {
    a: WebGLTexture
    b: WebGLTexture
    framebuffer: WebGLFramebuffer
    width: number
    height: number
    key: string
    used: number
  }[] = []
  private streakCacheClock = 0
  private objectIds = new WeakMap<object, number>()
  private nextObjectId = 1
  /**
   * What the passes read as the photo: the base itself, or the base with the
   * collage laid in (then a token that changes whenever the collage does, so
   * the glow and blur passes know to rebuild).
   */
  private sourceId: unknown = null
  private baseTexture: WebGLTexture | null = null
  private collageProgram: WebGLProgram | null = null
  // The base photo with its corrections (engine/base.ts), when it has any.
  private developProgram: WebGLProgram | null = null
  private prepTargets: ({ texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number; float: boolean } | null)[] = [null, null]
  private developResult: WebGLTexture | null = null
  private doubleProgram: WebGLProgram | null = null
  private lensProgram: WebGLProgram | null = null
  private motionProgram: WebGLProgram | null = null
  /** Motion blur's cover (its own area and Mask row) for this render, and its texture; kept while they are the same. */
  private blurCoverKept: { base: unknown; key: string; cover: { w: number; h: number; bytes: Uint8Array } | null; token: number } | null = null
  private blurCoverMade = 0
  private blurCoverTexture: WebGLTexture | null = null
  private blurCoverUploaded: unknown = null
  private prismProgram: WebGLProgram | null = null
  /** With Prism on, the look's picture (and a margin) is drawn here, then split onto the canvas (drawPrism). */
  private prismTarget: { texture: WebGLTexture; under: WebGLTexture; framebuffer: WebGLFramebuffer; underFramebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  private secondTexture: WebGLTexture | null = null
  private secondSource: ImageBitmap | null = null
  private stampProgram: WebGLProgram | null = null
  private stampTexture: WebGLTexture | null = null
  private stampKey = ''
  private stampSize: [number, number] = [1, 1]
  /** What is under the date, copied out of the picture for its pass (drawStamp). */
  private stampBack: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  private developKey = ''
  private developBase: unknown = null
  private developToken: object = {}
  private developCurve: WebGLTexture | null = null
  private developed: WebGLTexture | null = null
  private collageTargets: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number }[] = []
  private collageKey = ''
  private collageBase: unknown = null
  private collageResult: WebGLTexture | null = null
  /** Replaced whenever the collage is rebuilt, for the passes' caches. */
  private collageToken: object = {}
  /** This render's base carries the collage's "takes the look" alpha. */
  private collageOwn = false
  private collageTextures = new Map<object, WebGLTexture>()
  private glowGeneration = 0
  private defectTexture: WebGLTexture | null = null
  /** Streak shapes and masks as texture layers; see buildLayers. */
  private streakLayers: LayerStore = { texture: null, depth: 0, keys: [], unit: 10 }
  private maskLayers: LayerStore = { texture: null, depth: 0, keys: [], unit: 11 }
  private defectKey = ''
  private readonly canRenderFloat: boolean
  private palettes = new WeakMap<object, Palette>()
  private photoColours: { base: unknown; key: string; colours: Rgb[] } | null = null

  /**
   * The k-colour palette of the photo *as edited*: the look rendered small
   * without a palette, then clustered. Taken from the original instead, a
   * look that brightens a sky (glow, halation) had no colour for it, and the
   * whole sky collapsed onto the brightest one. Cached per image and look.
   */
  private photoColoursFor(input: RenderRequest, k: number): Rgb[] {
    const { pixelArt, palette, ...rest } = input.params.effects
    const key = `${k}|${JSON.stringify({ ...input.params, effects: rest })}`
    if (this.photoColours && this.photoColours.base === input.base && this.photoColours.key === key)
      return this.photoColours.colours
    const long = Math.max(input.baseSize.width, input.baseSize.height)
    const scale = Math.min(1, 72 / long)
    const print = printSizeOf(input.baseSize, input.params)
    const small = this.render({
      ...input,
      region: undefined,
      outputSize: {
        width: Math.max(1, Math.round(print.width * scale)),
        height: Math.max(1, Math.round(print.height * scale)),
      },
      params: {
        ...input.params,
        effects: { ...input.params.effects, pixelArt: { ...pixelArt, pixelate: 1 }, palette: { ...(palette ?? DEFAULT_PALETTE), amount: 0 } },
      },
    })
    const data = samplePixels(small, small.width, small.height, 72)
    const colours = data ? photoPalette(data, k) : FIXED_PALETTES.dusk.colours
    this.photoColours = { base: input.base, key, colours }
    return colours
  }
  private disposed = false

  /**
   * opts.background: shaders build in the background (the render worker).
   * opts.streaksFirst: the common streak programs start building with the
   * look's shader, not after it (the lab compares the two).
   */
  constructor(canvas?: AnyCanvas, opts?: { background?: boolean; streaksFirst?: boolean }) {
    this.background = !!opts?.background
    this.streaksFirst = !!opts?.streaksFirst
    this.canvas = canvas ?? createCanvas(1, 1)
    const gl = (this.canvas as HTMLCanvasElement).getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    } as WebGLContextAttributes) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 is not available in this browser.')
    this.gl = gl
    // A GPU reset, or the system taking the GPU back: reported (setEngineReporter).
    ;(this.canvas as EventTarget).addEventListener?.('webglcontextlost', () => !this.disposed && engineReport?.('warning', 'The GPU context was lost', { gpu: this.gpuName() }), false)
    // Must be requested on this context, not merely supported by the browser:
    // without it a half-float render target is incomplete and the glow pass
    // silently produces garbage.
    this.canRenderFloat = !!gl.getExtension('EXT_color_buffer_float')
    this.wrapUniforms()

    this.vao = gl.createVertexArray()!
    // The look's shader without streaks starts building now, so it is ready
    // or nearly by the first render; the one with streaks, once a render has
    // streaks. KHR_parallel_shader_compile lets the builds run on their own.
    this.parallel = gl.getExtension('KHR_parallel_shader_compile')
    this.startMain('light')
    if (this.streaksFirst) this.warmStreaks()
  }

  /**
   * The common streak programs, started building in the background: once the
   * look's shader is built (render), so they do not hold up the photo's
   * first picture. Started with it, the browser prepared them before the
   * look's first render could even say it was waiting (4 s on Windows).
   */
  private streaksFirst = false
  private streaksWarmed = false
  private warmStreaks(): void {
    if (this.streaksWarmed || !this.background || !this.canRenderFloat) return
    this.streaksWarmed = true
    for (const k of ['table', 'trail', 'fill', 'colour'] as const) this.startLean(k)
  }

  /**
   * The look's shader, with or without streaks: their search is nearly all
   * of its compile time (seconds, cold), so a render without streaks — the
   * palette fit, thumbnails, a look with none — never waits for it.
   */
  private parallel: { COMPLETION_STATUS_KHR: number } | null = null

  /**
   * The look's shaders for this GPU. Many phone GPUs (Adreno's report 256)
   * hold fewer uniforms than the look's shader declares (about 260 rows,
   * against 1024 on a computer), and a shader over the limit fails to build,
   * so nothing draws. On one with fewer than 400, the arrays only the
   * desktop's streak colour fixes and drawn lights' paths use are made small
   * (shaders.ts FIXES, LEAK_PATH_SAMPLES): one fix and half the path samples.
   */
  private fitToGpu(source: string): string {
    if (!this.hasFewUniforms()) return source
    // Still over 256 rows on an Adreno 650 (Android, Nov 21): one streak (the web playground has one),
    // two masks (its subject is one), and fewer leaks and samples along a trail's end line.
    return source.replace(
      '#version 300 es\n',
      `#version 300 es\n#define FIXES 1\n#define LEAK_PATH_SAMPLES ${FEW.leakPath}\n#define MASKS ${FEW.masks}\n#define LEAK_SPOTS ${FEW.leaks}\n#define END_SAMPLES_N ${FEW.endSamples}\n#define STREAKS ${FEW.streaks}\n`,
    )
  }
  /** Whether this GPU gets the small look shader (fitToGpu), worked out once. */
  private hasFewUniforms(): boolean {
    if (this.fewUniforms === null) {
      const gl = this.gl
      const limit = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number
      this.fewUniforms = limit < 400 || (globalThis as { __copyshopFewUniforms?: boolean }).__copyshopFewUniforms === true
      if (this.fewUniforms) engineReport?.('info', 'Few shader uniforms: building the small look shader', { limit, gpu: this.gpuName() })
    }
    return this.fewUniforms
  }
  /** How many masks the look's shader holds on this GPU. */
  private maskLimit(): number {
    return this.hasFewUniforms() ? FEW.masks : MAX_MASKS
  }
  private fewUniforms: boolean | null = null
  /** On a GPU with few uniforms, the streaks its shader holds (FEW.streaks), the first ones. */
  private fitStreaks(p: BlendParams): BlendParams {
    const shapes = p.effects.streaks.shapes
    if (shapes.length <= FEW.streaks || !this.hasFewUniforms()) return p
    return { ...p, effects: { ...p.effects, streaks: { ...p.effects.streaks, shapes: shapes.slice(0, FEW.streaks) } } }
  }

  /** Starts building the look's shader, with streaks (full) or without (light), unless it is built or building. */
  private startMain(key: MainKey): void {
    if (this.mains[key] || this.building[key] || this.mainFailed[key]) return
    const gl = this.gl
    const make = (type: number, src: string) => newShader(gl, type, src)
    const started = performance.now()
    const vs = make(gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = make(gl.FRAGMENT_SHADER, this.fitToGpu(key === 'full' ? FRAGMENT_SHADER : FRAGMENT_SHADER_LIGHT))
    const program = gl.createProgram()!
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    // Sent to the GPU now, so the build starts (see startLean).
    gl.flush()
    this.building[key] = this.watchBuild({ program, vs, fs, started })
  }

  /**
   * Whether the look's shader is built and ready to use. In the background,
   * false while it is still building (asking never waits); otherwise it waits
   * for the build. False too once a build has failed (reported, once).
   */
  private mainReady(key: MainKey): boolean {
    if (this.mains[key]) return true
    if (this.mainFailed[key]) return false
    this.startMain(key)
    const b = this.building[key]!
    const gl = this.gl
    if (this.background && this.parallel && !gl.getProgramParameter(b.program, this.parallel.COMPLETION_STATUS_KHR)) return false
    delete this.building[key]
    const ms = builtIn(b)
    const what = key === 'full' ? 'look with streaks' : 'look'
    if (!gl.getProgramParameter(b.program, gl.LINK_STATUS)) {
      const log = (gl.getShaderInfoLog(b.fs) || gl.getProgramInfoLog(b.program) || '').slice(0, 500)
      this.mainFailed[key] = log || 'no reason given'
      // On a lost context every build fails: that is the lost GPU (reported on its own), not this shader.
      engineReport?.(gl.isContextLost() ? 'info' : 'error', `Shader failed to build: ${what}`, { seconds: Math.round(ms / 100) / 10, log, lost: gl.isContextLost(), gpu: this.gpuName() })
      gl.deleteProgram(b.program)
      gl.deleteShader(b.vs)
      gl.deleteShader(b.fs)
      return false
    }
    gl.deleteShader(b.vs)
    gl.deleteShader(b.fs)
    if (ms > SLOW_COMPILE_MS) engineReport?.(compileLevel(ms), `Slow shader compile: ${what}`, { seconds: Math.round(ms / 100) / 10, background: this.background && !!this.parallel, gpu: this.gpuName() })
    engineTiming?.(key === 'full' ? 'look_full_build' : 'look_build', this.gpuName(), ms)
    this.setUpMain(key, b.program)
    return true
  }

  /** The look's shader once built: its uniforms found and its texture units set. */
  private setUpMain(key: MainKey, program: WebGLProgram): void {
    const gl = this.gl
    {
      const uniforms: Record<string, WebGLUniformLocation | null> = {}
      gl.useProgram(program)
      for (const name of [
      'uBase',
      'uGrain',
      'uBaseSize',
      'uGrainSize',
      'uRegionOrigin',
      'uRegionSize',
      'uBlendMode',
      'uTiling',
      'uAmount',
      'uGrainScale',
      'uLinearBlend',
      'uGrainMean',
      'uGrainRotation',
      'uGrainShift',
      'uChroma',
      'uResponseLut',
      'uSoftness',
      'uGrainCentre',
      'uGrainGain',
      'uFlatten',
      'uFlattenLod',
      'uCrisp',
      'uGlow',
      'uHalation',
      'uBloom',
      'uShoulder',
      'uFade',
      'uExposure',
      'uVignette',
      'uDefects',
      'uDefectStrength',
      'uPrintSize',
      'uImageOffset',
      'uShapeOrigin',
      'uShapeUnit',
      'uShapeFrame',
      'uPaperColour',
      'uPaperTexture',
      'uEdgeIrregularity',
      'uEdgeSoftness',
      'uBorderSeed',
      'uBorderGrain',
      'uHasBorder',
      'uPaperColour2',
      'uPaperFill',
      'uPaperRadialFrom',
      'uPaperKind',
      'uEdgeKind',
      'uEdgePixel',
      'uEdgeBlock',
      'uPaperDir',
      'uCornerRadius',
      'uShadow',
      'uShadowBlur',
      'uShadowOffset',
      'uBevelWidth',
      'uBevelLight',
      'uLineWidth',
      'uLineGap',
      'uLineColour',
      'uInset',
      'uInsetSize',
      'uScanLines',
      'uScanStreaks',
      'uScanSeed',
      'uPixelScale',
      'uSurgeStrength',
      'uSurgeCount',
      'uSurgeWidth',
      'uSurgeAngle',
      'uSurgeSeed',
      'uPerChannelResponse',
      'uLayerShift',
      'uDetail',
      'uHalo',
      'uStructure',
      'uStructureAmount',
      'uCalm',
      'uStreakGlow',
      'uStreakGlowAmount',
      'uStreakMask',
      'uStreakKey',
      'uStreakLights',
      'uStreakKeyed',
      'uPrism',
      'uPrismTurn',
      'uGlass',
      'uLensK',
      'uGlassAxis',
      'uGlassPanel',
      'uDitherTransitions',
      'uDitherSpreadOnly',
      'uDitherSparePop',
      'uDitherTone',
      'uHaloAmount',
      'uSolarize',
      'uSolarizeFrom',
      'uMaskShape',
      'uMaskShape2',
      'uMonoAmount',
      'uMonoMix',
      'uMonoContrast',
      'uMonoTone',
      'uMonoToneAmount',
      'uHalftoneStyle',
      'uHalftoneAmount',
      'uHalftoneCell',
      'uHalftoneAngle',
      'uInkA',
      'uInkB',
      'uHalftonePaper',
      'uHalftoneSlip',
      'uHalftoneOwn',
      'uFollowColour',
      'uDitherAmount',
      'uDitherSteps',
      'uDitherSpread',
      'uDitherNoise',
      'uDitherFollow',
      'uDitherFrom',
      'uDitherTo',
      'uDitherOval',
      'uDitherStretch',
      'uBandGuides',
      'uBandGuideCount',
      'uDitherPixel',
      'uDitherClumps',
      'uDitherOrdered',
      'uDitherOwn',
      'uDitherPalette',
      'uPixelate',
      'uPixelKeep',
      'uStreakShapes',
      'uStreakRect',
      'uStreakInfo',
      'uStreakExtra',
      'uStreakPaths',
      'uCrossRange',
      'uStreakPathReach',
      'uStreakSweep',
      'uStreakEnds',
      'uStreakEdge',
      'uStreakPathInfo',
      'uStreakVanish',
      'uStreakEndS',
      'uStreakEndInfo',
      'uStreakFlags',
      'uStreakUnder',
      'uStreakFadeIn',
      'uStreakFadeAmount',
      'uStreakRepeat',
      'uStreakBend',
      'uStreakRepeat2',
      'uStreakRepeat3',
      'uStreakRepeatMask',
      'uStreakEndSoft',
      'uStreakStripe',
      'uStreakMirror',
      'uStreakToneStart',
      'uStreakToneEnd',
      'uStreakCount',
      'uFixSpan',
      'uFixFrom',
      'uFixInfo',
      'uFixColours',
      'uFixTone',
      'uFixCount',
      'uLinePass',
      'uLineTable',
      'uLineInfo',
      'uLineSpan',
      'uMaskShapes',
      'uMaskRect',
      'uMaskFlags',
      'uMaskGrow',
      'uMaskKey',
      'uMaskCount',
      'uShowMask',
      'uSectionMask',
      'uStreakAmount',
      'uPalette',
      'uPaletteCount',
      'uPaletteAmount',
      'uPaletteDither',
      'uPaletteSpacing',
      'uPaletteMatch',
      'uRim',
      'uCrunch',
      'uStockStrength',
      'uStreakUngraded',
      'uHueMoves',
      'uHueMoveCount',
      'uStockLift',
      'uStockGain',
      'uStockSat',
      'uStockContrast',
      'uLeak',
      'uLeakCount',
      'uLeakSeed',
      'uLeakGeo',
      'uLeakAxis',
      'uLeakTint',
      'uLeakHold',
      'uLightBehind',
      'uLeakPath',
      'uLeakRect',
      'uLeakLight',
      'uLeakPoints',
      'uGlowTint',
      'uStockKeepTone',
      'uVibrance',
      'uWarmth',
      'uTint',
      'uShadowTint',
      'uShadowAmount',
      'uHighlightTint',
      'uHighlightAmount',
      'uHasGrade',
      'uMapAmount',
      'uMapShadow',
      'uMapMid',
      'uMapHigh',
      'uMapRange',
      'uMapShape',
      'uBlobCount',
      'uPickCount',
      'uPickHsv',
      'uPickTo',
      'uPickSet',
      'uBlobA',
      'uBlobB',
      'uIsolateAmount',
      'uIsolateHue',
      'uIsolateWidth',
      'uPopAmount',
      'uAcrossFrom',
      'uAcrossTo',
      'uAcrossStart',
      'uAcrossEnd',
      'uPopKeep',
      'uPopColour',
      'uRestColour',
      'uCollageOwn',
      'uPassesStreaked',
      'uMatteBack',
      'uMatteFore',
      'uMatteOn',
      'uMatteLod',
      'uStreakCacheOn',
      'uCacheOffset',
      'uUnderOut',
    ]) {
        uniforms[name] = this.tokenFor(name, gl.getUniformLocation(program, name))
      }
      gl.uniform1i(uniforms.uBase, 0)
      gl.uniform1i(uniforms.uGrain, 1)
      gl.uniform1i(uniforms.uResponseLut, 2)
      gl.uniform1i(uniforms.uGlow, 3)
      gl.uniform1i(uniforms.uDefects, 4)
      gl.uniform1i(uniforms.uDetail, 5)
      gl.uniform1i(uniforms.uHalo, 6)
      gl.uniform1i(uniforms.uStructure, 7)
      gl.uniform1i(uniforms.uCalm, 8)
      gl.uniform1i(uniforms.uStreakGlow, 9)
      gl.uniform1i(uniforms.uStreakShapes, 10)
      gl.uniform1i(uniforms.uMaskShapes, 11)
      gl.uniform1i(uniforms.uLineTable, 12)
      gl.uniform1i(uniforms.uStreakPaths, 13)
      gl.uniform1i(uniforms.uMatteBack, 14)
      gl.uniform1i(uniforms.uMatteFore, 15)
      this.mains[key] = { program, uniforms }
    }
  }

  /** The streaks' shader failed to build: streaks cannot be drawn by this GPU. */
  get streaksFailed(): boolean {
    return !!this.mainFailed.full || this.leanWanted.some((w) => !!this.leanFailed[leanName(w.kind, w.v)])
  }

  /**
   * The look shader's uniforms by name: a token stands for each location, so
   * what is set through it is kept (setUniformsKept) and can be given to the
   * lean program, whose locations are its own. Tokens are passed to WebGL in
   * place of locations; the wrapped uniform calls take them back off.
   */
  private kept = new Map<string, { fn: string; args: unknown[] }>()
  private tokenFor(name: string, loc: WebGLUniformLocation | null): WebGLUniformLocation {
    return { __name: name, __loc: loc } as unknown as WebGLUniformLocation
  }
  private wrapUniforms(): void {
    const gl = this.gl as unknown as Record<string, (...a: unknown[]) => unknown>
    for (const fn of ['uniform1f', 'uniform2f', 'uniform3f', 'uniform4f', 'uniform1i', 'uniform2i', 'uniform3i', 'uniform4i', 'uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv', 'uniform1iv', 'uniform2iv', 'uniform3iv', 'uniform4iv', 'uniformMatrix3fv', 'uniformMatrix4fv']) {
      const orig = gl[fn].bind(this.gl)
      gl[fn] = (loc: unknown, ...args: unknown[]) => {
        const t = loc as { __name?: string; __loc?: WebGLUniformLocation | null } | null
        if (t && t.__name !== undefined) {
          this.kept.set(t.__name, { fn, args: args.map((a) => (ArrayBuffer.isView(a) ? (a as Float32Array).slice() : Array.isArray(a) ? [...a] : a)) })
          if (t.__loc) orig(t.__loc, ...args)
          return
        }
        return orig(loc, ...args)
      }
    }
  }

  /**
   * A lean program (streakLean.ts), current, with every uniform the look's
   * shader has been given for this pass: each program keeps its own, and
   * the engine sets them on the look's as it goes (kept by wrapUniforms).
   */
  /**
   * The straight lean programs, started building now (with
   * KHR_parallel_shader_compile, alongside everything else) so they are
   * ready, or nearly, when the first streak is drawn: on Windows they take
   * a few seconds between them.
   */
  private leanStarted: Partial<Record<string, Build>> = {}
  /**
   * When a build going on alongside (KHR_parallel_shader_compile) said it was
   * finished, asked every quarter second without waiting. Its time was taken
   * when a render first asked for it: the streak programs start at launch, so
   * a first streak drawn 18 minutes in reported an 18-minute build (Sentry,
   * Dec 6: 1067 s; three programs "taking" the same 281.9 s).
   */
  private watchBuild(b: Build): Build {
    const ext = this.parallel
    if (!ext) return b
    const tick = () => {
      if (b.doneAt !== undefined || this.disposed) return
      try {
        if (this.gl.isContextLost()) return
        if (this.gl.getProgramParameter(b.program, ext.COMPLETION_STATUS_KHR)) b.doneAt = performance.now()
        else setTimeout(tick, 250)
      } catch {
        /* deleted, or the context gone: no time to tell */
      }
    }
    setTimeout(tick, 250)
    return b
  }
  private startLean(kind: LeanKind, v: LeanVariant = {}): void {
    const name = leanName(kind, v)
    if (this.leans[name] || this.leanStarted[name]) return
    const gl = this.gl
    const make = (type: number, src: string) => newShader(gl, type, src)
    const vs = make(gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = make(gl.FRAGMENT_SHADER, this.fitToGpu(leanStreakShader(FRAGMENT_SHADER, kind, v)))
    const program = gl.createProgram()!
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    // Sent to the GPU now: from a worker, commands can otherwise wait until something is drawn.
    gl.flush()
    this.leanStarted[name] = this.watchBuild({ program, vs, fs, started: performance.now() })
  }

  /** Lean programs that failed to build, by name, with why (reported once each). */
  private leanFailed: Record<string, string> = {}
  /** The lean programs the last render with streaks needed (leanNeeded). */
  private leanWanted: { kind: LeanKind; v: LeanVariant }[] = []

  /**
   * A lean program's state: built (and set up), still building (only in the
   * background; asking never waits there), or failed. Elsewhere asking waits
   * for the build. The main program stays current.
   */
  private leanState(kind: LeanKind, v: LeanVariant = {}): 'ready' | 'building' | 'failed' {
    const gl = this.gl
    const name = leanName(kind, v)
    if (this.leans[name]) return 'ready'
    if (this.leanFailed[name]) return 'failed'
    this.startLean(kind, v)
    const b = this.leanStarted[name]!
    const waited = performance.now() - b.started
    if (this.background && this.parallel && !gl.getProgramParameter(b.program, this.parallel.COMPLETION_STATUS_KHR)) {
      if (waited < LEAN_SIGNAL_MS) return 'building'
      // No word it is finished: asked for directly below, which waits for the build.
      engineReport?.('warning', 'Streak program never said it was built', { program: name, seconds: Math.round(waited / 100) / 10, gpu: this.gpuName() })
    }
    delete this.leanStarted[name]
    const ms = builtIn(b)
    if (ms > SLOW_COMPILE_MS) engineReport?.(compileLevel(ms), `Slow shader compile: streaks (${name})`, { seconds: Math.round(ms / 100) / 10, background: this.background && !!this.parallel, gpu: this.gpuName() })
    if (!gl.getProgramParameter(b.program, gl.LINK_STATUS)) {
      const log = (gl.getShaderInfoLog(b.fs) || gl.getProgramInfoLog(b.program) || '').slice(0, 500)
      this.leanFailed[name] = log || 'no reason given'
      engineReport?.(gl.isContextLost() ? 'info' : 'error', `Shader failed to build: streaks (${name})`, { log, lost: gl.isContextLost(), gpu: this.gpuName() })
      gl.deleteProgram(b.program)
      gl.deleteShader(b.vs)
      gl.deleteShader(b.fs)
      return 'failed'
    }
    gl.deleteShader(b.vs)
    gl.deleteShader(b.fs)
    const program = b.program
    this.leans[name] = program
    gl.useProgram(program)
    const units: Record<string, number> = { uBase: 0, uGrain: 1, uResponseLut: 2, uGlow: 3, uDefects: 4, uDetail: 5, uHalo: 6, uStructure: 7, uCalm: 8, uStreakGlow: 9, uStreakShapes: 10, uMaskShapes: 11, uLineTable: 12, uStreakPaths: 13, uMatteBack: 14, uMatteFore: 15, uLeanMatteBack: 3, uLeanMatteFore: 5, uLeanLight: 6 }
    for (const [name, unit] of Object.entries(units)) {
      const loc = gl.getUniformLocation(program, name)
      if (loc) gl.uniform1i(loc, unit)
    }
    gl.useProgram(this.program)
    return 'ready'
  }

  /**
   * The programs this render's streaks need, from the settings it has given
   * so far: the crossing table and the colour draw, the line table where
   * masked colours are skipped, each streak's trail or fill, and the light
   * draws where a light is held behind the streaks.
   */
  private leanNeeded(): { kind: LeanKind; v: LeanVariant }[] {
    const count = Math.min((this.kept.get('uStreakCount')?.args[0] as number) ?? 0, MAX_STREAKS)
    const extra = this.kept.get('uStreakExtra')?.args[0] as Float32Array | undefined
    const lines = this.kept.get('uLineInfo')?.args[0] as Float32Array | undefined
    const path = this.leanPath()
    const out: { kind: LeanKind; v: LeanVariant }[] = [
      { kind: 'table', v: { path } },
      { kind: 'colour', v: { path } },
    ]
    if (this.leanHolds && lines?.some((x, k) => k % 4 === 2 && x > 0)) out.push({ kind: 'lines', v: { path } })
    const light = (this.kept.get('uLightBehind')?.args[0] as number) === 1
    for (let i = 0; i < count; i++) {
      const mode = extra ? extra[i * 4 + 3] : 0
      if (mode > 1.5) continue
      out.push({ kind: mode > 0.5 ? 'trail' : 'fill', v: { path: this.leanPath(i), skip: this.leanSkip(i) } })
      if (light && mode > 0.5) out.push({ kind: 'light', v: { path: this.leanPath(i) } })
    }
    const seen = new Set<string>()
    return out.filter((w) => !seen.has(leanName(w.kind, w.v)) && !!seen.add(leanName(w.kind, w.v)))
  }

  private useLean(kind: LeanKind, v: LeanVariant = {}): WebGLProgram {
    const gl = this.gl
    const name = leanName(kind, v)
    const state = this.leanState(kind, v)
    // Never building here: leanState waits unless in the background, and a
    // background render checks its programs before drawing (see render).
    if (state !== 'ready') throw new Error(`The streaks' ${name} shader ${state === 'failed' ? `failed to build: ${this.leanFailed[name]}` : 'is not built yet'}`)
    const program = this.leans[name]!
    gl.useProgram(program)
    const g = gl as unknown as Record<string, (...a: unknown[]) => unknown>
    for (const [name, { fn, args }] of this.kept) {
      const loc = gl.getUniformLocation(program, name)
      if (loc) g[fn](loc, ...args)
    }
    return program
  }

  /** Whether streak i (or, without i, any streak) follows a drawn path: its programs need the path search. */
  /**
   * Whether streak i's programs skip masked colours: when something holds
   * the streaks back (set with the uniforms) and its line table is drawn.
   */
  private leanHolds = false
  private leanSkip(i: number): boolean {
    const info = this.kept.get('uLineInfo')?.args[0] as Float32Array | undefined
    return this.leanHolds && !!info && info[i * 4 + 2] > 0
  }

  private leanPath(i?: number): boolean {
    const info = this.kept.get('uStreakPathInfo')?.args[0] as Float32Array | undefined
    const count = Math.min((this.kept.get('uStreakCount')?.args[0] as number) ?? 0, MAX_STREAKS)
    if (!info) return false
    if (i !== undefined) return info[i * 4 + 1] >= 2
    for (let k = 0; k < count; k++) if (info[k * 4 + 1] >= 2) return true
    return false
  }

  /** The lean draws' two float targets, at one size. */
  private leanTargets: { a: WebGLTexture; b: WebGLTexture; c: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number; used: number }[] = []
  private leanClock = 0
  private leanTargetsFor(width: number, height: number) {
    const gl = this.gl
    const have = this.leanTargets.find((t) => t.width === width && t.height === height)
    if (have) {
      have.used = ++this.leanClock
      return have
    }
    // Two sizes are in use at once (the view's and the wide passes'): the least lately used makes way.
    if (this.leanTargets.length >= 2) {
      const old = this.leanTargets.reduce((x, y) => (x.used < y.used ? x : y))
      gl.deleteTexture(old.a)
      gl.deleteTexture(old.b)
      gl.deleteTexture(old.c)
      gl.deleteFramebuffer(old.framebuffer)
      this.leanTargets.splice(this.leanTargets.indexOf(old), 1)
    }
    const make = () => {
      const texture = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      return texture
    }
    const a = make()
    const b = make()
    // The third: a borrowing colour fix's read and tone (streakLean.ts, outFix).
    const c = make()
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, c, 0)
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
    const made = { a, b, c, framebuffer, width, height, used: ++this.leanClock }
    this.leanTargets.push(made)
    this.bindMatte()
    return made
  }

  /**
   * The streaks into the bound target (the streak cache, or the streaked
   * photo for the wide passes), with the lean programs: each streak's trail
   * or fill draw into the two float targets, last to first, then the colour
   * draw from them into the target.
   */
  private drawLean(width: number, height: number): void {
    const gl = this.gl
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    // Units 3, 5 and 6 are the look's passes' (glow, detail, halo), already
    // bound for the main pass when the streak cache is drawn: put back after.
    const held = [3, 5, 6].map((unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      return gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null
    })
    const g = this.leanTargetsFor(width, height)
    this.bindMatte()
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.framebuffer)
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0])
    gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0])
    // Unit 12 (the third target's, for the colour draw) must not hold it
    // while it is drawn into: the line table there instead, for skipping
    // masked colours, or the blank.
    gl.activeTexture(gl.TEXTURE12)
    // (Colour lines read it too: uStreakRepeat3's y.)
    const lined = ((this.kept.get('uStreakRepeat3')?.args[0] as Float32Array | undefined) ?? []).some((v, k) => k % 4 === 1 && v > 0.5)
    gl.bindTexture(gl.TEXTURE_2D, (this.leanHolds || lined) && this.lineTable ? this.lineTable.texture : this.blankTexture())
    const count = Math.min((this.kept.get('uStreakCount')?.args[0] as number) ?? 0, MAX_STREAKS)
    const extra = this.kept.get('uStreakExtra')?.args[0] as Float32Array | undefined
    const pass = this.kept.get('uLinePass')?.args[0] as number | undefined
    for (let i = count - 1; i >= 0; i--) {
      const mode = extra ? extra[i * 4 + 3] : 0
      if (mode > 1.5) continue
      const program = this.useLean(mode > 0.5 ? 'trail' : 'fill', { path: this.leanPath(i), skip: this.leanSkip(i) })
      gl.uniform1i(gl.getUniformLocation(program, 'uLeanStreak'), i)
      this.drawStrips(width, height)
    }
    // A light held behind the streaks: where it is read past the trails'
    // bar ends, into a target of its own, the streak found here on unit 15.
    let light: WebGLTexture | null = null
    const trails = extra ? Array.from({ length: count }, (_, i) => i).filter((i) => extra[i * 4 + 3] > 0.5 && extra[i * 4 + 3] < 1.5) : []
    if ((this.kept.get('uLightBehind')?.args[0] as number) === 1 && pass !== 2 && trails.length) {
      const l = this.leanLightFor(width, height)
      light = l.texture
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.framebuffer)
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
      gl.activeTexture(gl.TEXTURE15)
      gl.bindTexture(gl.TEXTURE_2D, g.b)
      for (const i of trails.reverse()) {
        const program = this.useLean('light', { path: this.leanPath(i) })
        gl.uniform1i(gl.getUniformLocation(program, 'uLeanStreak'), i)
        this.drawStrips(width, height)
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.activeTexture(gl.TEXTURE14)
    gl.bindTexture(gl.TEXTURE_2D, g.a)
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, g.b)
    gl.activeTexture(gl.TEXTURE12)
    gl.bindTexture(gl.TEXTURE_2D, g.c)
    // The matte (Clean edges) and the light's reads on units of the look's
    // passes, which this draw does not read; theirs put back after.
    const matte = this.matteOn && this.matte
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, matte ? this.matte!.back : this.blankTexture())
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, matte ? this.matte!.fore : this.blankTexture())
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, light ?? this.blankTexture())
    this.useLean('colour', { path: this.leanPath() })
    this.drawStrips(width, height)
    gl.useProgram(this.program)
    ;[3, 5, 6].forEach((unit, k) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, held[k])
    })
    gl.activeTexture(gl.TEXTURE12)
    gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
    this.bindMatte()
  }

  /** Where a light behind the streaks is read (the light draws'), at one size: made when first wanted. */
  private leanLight: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  private leanLightFor(width: number, height: number) {
    const gl = this.gl
    if (this.leanLight && this.leanLight.width === width && this.leanLight.height === height) return this.leanLight
    this.freeLeanLight()
    const texture = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.bindTexture(gl.TEXTURE_2D, null)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.drawBuffers([gl.COLOR_ATTACHMENT0])
    this.leanLight = { texture, framebuffer, width, height }
    return this.leanLight
  }

  private freeLeanLight(): void {
    if (!this.leanLight) return
    this.gl.deleteTexture(this.leanLight.texture)
    this.gl.deleteFramebuffer(this.leanLight.framebuffer)
    this.leanLight = null
  }

  /** Whether the streaks' shader is built, or has failed and will not be (never waits in the background). */
  streaksReady(): boolean {
    if (this.streakImpl === 'lean' && this.canRenderFloat) {
      const states = this.leanWanted.map((w) => ({ name: leanName(w.kind, w.v), state: this.leanState(w.kind, w.v) }))
      const ready = states.every((st) => st.state !== 'building')
      if (ready) this.streaksAsked = null
      else {
        this.streaksAsked ??= performance.now()
        const waited = performance.now() - this.streaksAsked
        if (waited > STREAKS_STUCK_MS && !this.streaksStuckSaid) {
          this.streaksStuckSaid = true
          engineReport?.('error', 'Streaks still not drawn', {
            seconds: Math.round(waited / 1000),
            programs: states.map((st) => `${st.name}: ${st.state}${this.leanStarted[st.name] ? ` (${Math.round((performance.now() - this.leanStarted[st.name]!.started) / 1000)} s)` : ''}`).join(', '),
            lost: this.gl.isContextLost(),
            gpu: this.gpuName(),
          })
        }
      }
      return ready
    }
    return this.mainReady('full') || !!this.mainFailed.full
  }
  /** When streaks were first waited on, and whether that wait was reported (streaksReady). */
  private streaksAsked: number | null = null
  private streaksStuckSaid = false

  private useMain(streaks: boolean): void {
    const key: MainKey = streaks ? 'full' : 'light'
    if (!this.mainReady(key)) throw new Error(`The ${streaks ? 'streaks' : 'look'} shader is not built.`)
    const v = this.mains[key]!
    this.program = v.program
    this.uniforms = v.uniforms
    this.gl.useProgram(v.program)
  }

  /** The look is being drawn into Motion blur's and Prism's target (render). */
  private lookTwice = false

  /**
   * One draw of the look, where it goes. Into Motion blur's and Prism's
   * target it is drawn twice: the finished picture, then the same before its
   * grain and dust (uUnderOut). One draw writing both, to two outputs, was a
   * program of its own to Direct3D (ANGLE builds the look again for each set
   * of outputs it is drawn to), built as it was first drawn with the window
   * held: 18 s on the Windows check, Dec 19.
   */
  private drawLook(draw: () => void): void {
    draw()
    const t = this.prismTarget
    if (!this.lookTwice || !t) return
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.underFramebuffer)
    gl.uniform1i(this.uniforms.uUnderOut, 1)
    draw()
    gl.uniform1i(this.uniforms.uUnderOut, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer)
  }

  /**
   * A pass with the streak search drawn in strips, each sent to the GPU on
   * its own. As one draw it held the GPU for a third of a second, and the
   * window, drawn on the same GPU, stuttered for as long; between strips the
   * GPU can draw the window too.
   */
  private drawStrips(width: number, height: number): void {
    const gl = this.gl
    const strips = Math.min(24, Math.ceil((width * height) / STRIP_PX))
    if (strips <= 1) {
      this.drawLook(() => gl.drawArrays(gl.TRIANGLES, 0, 3))
      return
    }
    gl.enable(gl.SCISSOR_TEST)
    for (let k = 0; k < strips; k++) {
      const y0 = Math.floor((k * height) / strips)
      const y1 = Math.floor(((k + 1) * height) / strips)
      gl.scissor(0, y0, width, y1 - y0)
      this.drawLook(() => gl.drawArrays(gl.TRIANGLES, 0, 3))
      gl.flush()
    }
    gl.disable(gl.SCISSOR_TEST)
  }

  /** Waits until the GPU has finished the last render (a one-pixel read), for timing it. */
  waitForGpu(): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  }

  /** The GPU reset or the system took the context back: this engine cannot render again. */
  /** Whether the look's shader is built, or has failed and will not be (never waits in the background). */
  lookReady(): boolean {
    return this.mainReady('light') || !!this.mainFailed.light
  }

  /**
   * Whether a render with these settings would draw at once, without waiting
   * for a shader to build. Never waits, here or in the background. Off the
   * background a render waits for its builds, and on Windows the look's
   * first build took 30 s to 2.5 min (Sentry, Nov 30–Dec 1): the page froze
   * for all of it. True too where the browser can't say (no
   * KHR_parallel_shader_compile) or a build failed (render says why).
   */
  built(params?: BlendParams): boolean {
    // On the page, nothing started while the render worker builds the same look: two builds at once
    // share the CPU, and once it is built this one comes from the browser's cache (see setBuildGate).
    if (!this.background && buildGate && !buildGate()) return false
    if (!this.programBuilt(this.mains.light, this.mainFailed.light, () => this.startMain('light'), () => this.building.light?.program)) return false
    const streaks = !!params && params.effects.streaks.shapes.length > 0 && params.effects.streaks.amount > 0
    if (!streaks || this.streakImpl !== 'lean' || !this.canRenderFloat) return true
    // The common streak programs (warmStreaks); a path or skip variant is still waited for.
    return (['table', 'trail', 'fill', 'colour'] as const).every((k) =>
      this.programBuilt(this.leans[k], this.leanFailed[k], () => this.startLean(k), () => this.leanStarted[k]?.program),
    )
  }

  /** Resolves once built(params) is true (asked every quarter second), or the engine can't render again. */
  async whenBuilt(params?: BlendParams): Promise<void> {
    while (!this.disposed && !this.gl.isContextLost() && !this.built(params)) await new Promise((r) => setTimeout(r, 250))
  }

  private programBuilt(done: unknown, failed: string | undefined, start: () => void, program: () => WebGLProgram | undefined): boolean {
    if (done || failed || !this.parallel) return true
    start()
    const p = program()
    return !p || !!this.gl.getProgramParameter(p, this.parallel.COMPLETION_STATUS_KHR)
  }

  /**
   * A stand-in for a render while the look's shader is still building (it
   * takes seconds the first time on Windows): the photo as it is, on its
   * paper, where the render would put it. None of the look, so the preview
   * says it is preparing and draws again when the shader is ready.
   */
  provisional(req: RenderRequest): OffscreenCanvas {
    const print = printSizeOf(req.baseSize, req.params)
    const region = req.region ?? { x: 0, y: 0, ...print }
    const out = req.outputSize ?? { width: Math.round(region.width), height: Math.round(region.height) }
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(out.width)), Math.max(1, Math.round(out.height)))
    const ctx = canvas.getContext('2d')!
    const border = activeBorder(req.params)
    const paper = border.colour.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255))
    ctx.fillStyle = `rgb(${paper.join(',')})`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const at = photoFrame(req.baseSize, border)
    const sx = canvas.width / region.width
    const sy = canvas.height / region.height
    let src: CanvasImageSource = req.base as CanvasImageSource
    if (req.base instanceof ImageData) {
      const c = new OffscreenCanvas(req.base.width, req.base.height)
      c.getContext('2d')!.putImageData(req.base, 0, 0)
      src = c
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(src, (at.x - region.x) * sx, (at.y - region.y) * sy, at.width * sx, at.height * sy)
    return canvas
  }

  isContextLost(): boolean {
    return this.gl.isContextLost()
  }

  /** Largest render this context can produce along either axis. */
  get maxSize(): number {
    return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number
  }

  private buildProgram(vertexSource: string, fragmentSource: string): WebGLProgram {
    const gl = this.gl
    const compile = (type: number, src: string) => {
      const shader = newShader(gl, type, src)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader)
        gl.deleteShader(shader)
        throw new Error(`Shader compile failed: ${log}`)
      }
      return shader
    }
    const started = performance.now()
    const kind = `pass (${fragmentSource.length} chars)`
    const vs = compile(gl.VERTEX_SHADER, vertexSource)
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource)
    const program = gl.createProgram()!
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program)
      gl.deleteProgram(program)
      throw new Error(`Program link failed: ${log}`)
    }
    const ms = performance.now() - started
    if (ms > SLOW_COMPILE_MS) {
      engineReport?.(compileLevel(ms), `Slow shader compile: ${kind}`, { seconds: Math.round(ms / 100) / 10, gpu: this.gpuName() })
    }
    return program
  }

  /** A WebGL error while drawing streaks has been reported (once per engine). */
  private streakErrorReported = false
  private gpu: string | null = null
  /** The GPU and driver as WebGL names them (Windows: through ANGLE and Direct3D). */
  gpuName(): string {
    if (this.gpu === null) {
      try {
        const gl = this.gl
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        this.gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).slice(0, 200)
      } catch {
        this.gpu = 'unknown'
      }
    }
    return this.gpu
  }

  private upload(
    cache: CachedTexture | null,
    source: RenderRequest['base'],
    unit: number,
    wrap: number,
  ): CachedTexture {
    const gl = this.gl
    let entry = cache
    if (!entry) {
      entry = { texture: gl.createTexture()!, source: null, wrap: -1 }
    }
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, entry.texture)

    if (entry.source !== source) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      entry.source = source
    }
    if (entry.wrap !== wrap) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
      entry.wrap = wrap
    }
    return entry
  }

  private createTarget(width: number, height: number): RenderTarget {
    const gl = this.gl
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    // Half float keeps highlight energy above 1.0 for a natural-looking glow;
    // 8-bit clamps it, which is a visible but acceptable fallback.
    if (this.canRenderFloat) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null)
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      throw new Error('Could not create a render target for the glow pass.')
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { texture, framebuffer, width, height }
  }

  /**
   * Render the blurred highlights used for halation and bloom.
   *
   * Always computed from the whole base image at a fixed resolution — never
   * from the region being rendered. Halation draws light in from outside any
   * crop, so a per-crop glow would both cut off at the crop edge and break the
   * guarantee that a preview crop matches the full-resolution export.
   */
  private buildGlow(req: RenderRequest): void {
    const { halation, bloom, glowThreshold, glowRadius } = req.params.effects
    if (halation <= 0 && bloom <= 0) return
    // Rebuild only when something it depends on actually changed. The base is
    // identified by the object itself, which is what the texture cache keys on.
    if (this.glowBaseSource !== this.passId) this.glowGeneration++
    this.glowBaseSource = this.passId
    const size = workingSize(req.baseSize, GLOW_SIZE)
    const key = `${this.glowGeneration}|${size.width}x${size.height}|${glowThreshold}|${glowRadius}`
    if (key === this.glowKey && this.glowResult) return
    this.glowKey = key
    this.glowTargets = this.ensureTargets(this.glowTargets, size)
    this.glowResult = this.blurInto(this.glowTargets, req, GLOW_SIZE, glowThreshold, false, glowRadius)
  }

  /**
   * The whole picture, blurred at a few pixels' reach: what edge glow compares
   * each pixel against, and what crunch sharpens away from.
   */
  private buildDetail(req: RenderRequest): void {
    const { rim, crunch, rimRadius } = req.params.effects
    if (rim <= 0 && crunch <= 0) return
    if (this.glowBaseSource !== this.passId) this.glowGeneration++
    this.glowBaseSource = this.passId
    // Never finer than the photo itself: upsampling a small image buys nothing.
    const longSide = Math.min(DETAIL_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = `${this.glowGeneration}|${size.width}x${size.height}|${rimRadius}`
    if (key === this.detailKey && this.detailResult) return
    this.detailKey = key
    this.detailTargets = this.ensureTargets(this.detailTargets, size)
    this.detailResult = this.blurInto(this.detailTargets, req, longSide, 0, true, rimRadius)
  }

  /** The whole picture blurred wide: what the halo compares each pixel with. */
  private buildHalo(req: RenderRequest): void {
    const { halo, haloRadius } = req.params.effects
    if (halo <= 0) return
    if (this.glowBaseSource !== this.passId) this.glowGeneration++
    this.glowBaseSource = this.passId
    const longSide = Math.min(HALO_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = `${this.glowGeneration}|${size.width}x${size.height}|${haloRadius}`
    if (key === this.haloKey && this.haloResult) return
    this.haloKey = key
    this.haloTargets = this.ensureTargets(this.haloTargets, size)
    this.haloResult = this.blurInto(this.haloTargets, req, longSide, 0, true, haloRadius)
  }

  /**
   * Two blurs of the picture, a little apart in scale. Their difference is a
   * smooth measure of how busy each area is — ripples, foliage — which the
   * dither uses to stay off texture.
   */
  private buildCalm(req: RenderRequest): void {
    if (!calmWanted(req.params.effects)) return
    if (this.glowBaseSource !== this.passId) this.glowGeneration++
    this.glowBaseSource = this.passId
    const longSide = Math.min(DETAIL_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = `${this.glowGeneration}|${size.width}x${size.height}`
    if (key === this.calmKey && this.calmResult) return
    this.calmKey = key
    const pair = (t: [RenderTarget, RenderTarget] | undefined) => this.ensureTargets(t ?? null, size)
    this.calmTargets = [pair(this.calmTargets?.[0]), pair(this.calmTargets?.[1])]
    this.calmResult = [
      this.blurInto(this.calmTargets[0], req, longSide, 0, true, 0.003),
      this.blurInto(this.calmTargets[1], req, longSide, 0, true, 0.016),
    ]
    // Packed into one texture, the brightness of each.
    const gl = this.gl
    if (!this.calmPacked || this.calmPacked.width !== size.width || this.calmPacked.height !== size.height) {
      if (this.calmPacked) {
        gl.deleteTexture(this.calmPacked.texture)
        gl.deleteFramebuffer(this.calmPacked.framebuffer)
      }
      this.calmPacked = this.createTarget(size.width, size.height)
    }
    if (!this.calmPackProgram) this.calmPackProgram = this.buildProgram(GLOW_VERTEX, CALM_PACK_FRAGMENT)
    gl.useProgram(this.calmPackProgram)
    gl.viewport(0, 0, size.width, size.height)
    gl.bindVertexArray(this.vao)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.calmPacked.framebuffer)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.calmResult[0].texture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.calmResult[1].texture)
    gl.uniform1i(gl.getUniformLocation(this.calmPackProgram, 'uFine'), 0)
    gl.uniform1i(gl.getUniformLocation(this.calmPackProgram, 'uWide'), 1)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture!)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache!.texture)
  }

  /**
   * Light off the streaks: the streaked photo's bars (its alpha says how much
   * of each pixel is bars), blurred, whole-frame at the glow's working size,
   * so a crop matches the export. Needs the streaked photo (buildStreaked).
   */
  private buildStreakGlow(req: RenderRequest): void {
    const glow = req.params.effects.streaks.glow ?? 0
    if (glow <= 0 || !this.streaked || this.passSource?.texture !== this.streaked.texture) {
      this.streakGlowResult = null
      return
    }
    const radius = req.params.effects.streaks.glowRadius ?? 0.03
    const longSide = 480
    const size = workingSize(req.baseSize, longSide)
    const key = `${this.streakedKey}|${size.width}x${size.height}|${radius}`
    if (key === this.streakGlowKey && this.streakGlowResult) return
    this.streakGlowKey = key
    this.streakGlowTargets = this.ensureTargets(this.streakGlowTargets, size)
    this.streakGlowResult = this.blurInto(this.streakGlowTargets, req, longSide, 0, true, radius, true)
  }

  /** The picture blurred at texture scale, for Structure. */
  private buildStructure(req: RenderRequest): void {
    const { structure, structureRadius } = req.params.effects
    if (structure <= 0) return
    if (this.glowBaseSource !== this.passId) this.glowGeneration++
    this.glowBaseSource = this.passId
    const longSide = Math.min(DETAIL_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = `${this.glowGeneration}|${size.width}x${size.height}|${structureRadius}`
    if (key === this.structureKey && this.structureResult) return
    this.structureKey = key
    this.structureTargets = this.ensureTargets(this.structureTargets, size)
    this.structureResult = this.blurInto(this.structureTargets, req, longSide, 0, true, structureRadius)
  }

  private ensureTargets(targets: [RenderTarget, RenderTarget] | null, size: Size): [RenderTarget, RenderTarget] {
    if (targets && targets[0].width === size.width && targets[0].height === size.height) return targets
    const gl = this.gl
    for (const t of targets ?? []) {
      gl.deleteTexture(t.texture)
      gl.deleteFramebuffer(t.framebuffer)
    }
    return [this.createTarget(size.width, size.height), this.createTarget(size.width, size.height)]
  }

  /**
   * Downsample the whole base into one of a pair of targets, optionally keeping
   * only the highlights, then blur it. Returns whichever target holds the result.
   */
  private blurInto(
    targets: [RenderTarget, RenderTarget],
    req: RenderRequest,
    longSide: number,
    threshold: number,
    passThrough: boolean,
    radius: number,
    alphaWeight = false,
  ): RenderTarget {
    const gl = this.gl
    const [a, b] = targets
    const { width, height } = a
    if (!this.glowProgram) this.glowProgram = this.buildProgram(GLOW_VERTEX, GLOW_THRESHOLD_FRAGMENT)
    if (!this.blurProgram) this.blurProgram = this.buildProgram(GLOW_VERTEX, GLOW_BLUR_FRAGMENT)
    gl.viewport(0, 0, width, height)
    gl.bindVertexArray(this.vao)

    // From a mip level close to the working resolution so the downsample does
    // not alias.
    gl.useProgram(this.glowProgram)
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.passSource?.texture ?? this.baseTexture!)
    gl.uniform1i(gl.getUniformLocation(this.glowProgram, 'uSource'), 0)
    gl.uniform1f(gl.getUniformLocation(this.glowProgram, 'uThreshold'), threshold)
    gl.uniform1i(gl.getUniformLocation(this.glowProgram, 'uPassThrough'), passThrough ? 1 : 0)
    gl.uniform1i(gl.getUniformLocation(this.glowProgram, 'uAlphaWeight'), alphaWeight ? 1 : 0)
    const sourceSize = this.passSource?.size ?? req.baseSize
    const lod = Math.max(0, Math.log2(Math.max(sourceSize.width, sourceSize.height) / longSide))
    gl.uniform1f(gl.getUniformLocation(this.glowProgram, 'uSourceLod'), lod)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Separable blur, two iterations for a smoother falloff than one gives.
    gl.useProgram(this.blurProgram)
    const sourceLoc = gl.getUniformLocation(this.blurProgram, 'uSource')
    const stepLoc = gl.getUniformLocation(this.blurProgram, 'uStep')
    const radiusTexels = Math.max(1, radius * longSide)
    let from = a
    let to = b
    for (let pass = 0; pass < 4; pass++) {
      const horizontal = pass % 2 === 0
      // Later passes step wider, which widens the kernel without more taps.
      const spread = (radiusTexels / 4) * (pass < 2 ? 1 : 2)
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, from.texture)
      gl.uniform1i(sourceLoc, 0)
      gl.uniform2f(stepLoc, horizontal ? spread / width : 0, horizontal ? 0 : spread / height)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      const swap = from
      from = to
      to = swap
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    // These passes borrow unit 0 for their own textures. Leaving it bound there
    // would make the main pass sample the blur as though it were the photo.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture!)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache!.texture)
    return from
  }

  /** A texture for a collage map or image, uploaded once per object. */
  private collageTexture(source: ImageData | ImageBitmap, mipmaps: boolean): WebGLTexture {
    const gl = this.gl
    let tex = this.collageTextures.get(source)
    if (tex) {
      gl.bindTexture(gl.TEXTURE_2D, tex)
      return tex
    }
    tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.collageTextures.set(source, tex)
    return tex
  }

  /** A full-size target for the prepare passes, with mipmaps, made again when the size changes. */
  private prepTarget(slot: 0 | 1, width: number, height: number) {
    const gl = this.gl
    const was = this.prepTargets[slot]
    // Half float keeps the corrections from being rounded to 8 bits again,
    // where the GPU can draw into it and the photo is not huge.
    const float = this.canRenderFloat && width * height <= 26e6
    if (was && was.width === width && was.height === height && was.float === float) return was
    if (was) {
      gl.deleteTexture(was.texture)
      gl.deleteFramebuffer(was.framebuffer)
    }
    // Made on unit 0, which the pass binds its source to next: made on the
    // unit a step's lookup texture is on (the curve, the stamp), the pass
    // would read the target it draws into.
    gl.activeTexture(gl.TEXTURE0)
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    const levels = Math.floor(Math.log2(Math.max(width, height))) + 1
    gl.texStorage2D(gl.TEXTURE_2D, levels, float ? gl.RGBA16F : gl.RGBA8, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    const t = { texture, framebuffer, width, height, float }
    this.prepTargets[slot] = t
    return t
  }

  /** A small texture of our own, filtered, clamped, its contents replaced. */
  private ownTexture(tex: WebGLTexture | null, source: TexImageSource | null, data?: { w: number; h: number; bytes: Uint8Array }, mipmaps = false): WebGLTexture {
    const gl = this.gl
    const t = tex ?? gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    if (data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, data.w, data.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data.bytes)
    else if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }

  /**
   * The photo as the camera took it, before the look: the Base corrections
   * (engine/base.ts), a second exposure on the same frame, then the lens
   * (engine/extras.ts). Each step is a pass over the whole photo into a
   * target with mipmaps; the result is kept until its settings or the photo
   * change, and is null when there is nothing to do, so an edited photo
   * costs nothing extra. (Motion blur, Prism and the date are drawn over
   * the finished picture instead: drawBlur, drawPrism, drawStamp.)
   */
  private buildDevelop(req: RenderRequest): WebGLTexture | null {
    const gl = this.gl
    const fx = req.params.effects
    const b = fx.base
    const on = baseActive(b)
    const developOn = on.light || on.colour || on.curve
    const second = doubleOn(fx.double) ? lookupCollageImage(fx.double.image!) : null
    const lens = lensOn(fx.lens)
    if (!developOn && !second && !lens) return null
    const { width, height } = req.baseSize
    const key = JSON.stringify([developOn ? b : 0, second ? fx.double : 0, lens ? fx.lens : 0, width, height, this.repeatTexture ? this.idOf(this.repeatGpu!.token) : 0])
    if (key === this.developKey && this.developBase === req.base && this.developResult) return this.developResult
    gl.bindVertexArray(this.vao)
    gl.viewport(0, 0, width, height)
    let source: WebGLTexture = this.photoTexture
    let slot: 0 | 1 = 0
    const into = (program: WebGLProgram) => {
      const target = this.prepTarget(slot, width, height)
      gl.useProgram(program)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, source)
      gl.uniform1i(gl.getUniformLocation(program, 'uSource'), 0)
      return (name: string) => gl.getUniformLocation(program, name)
    }
    const done = () => {
      const target = this.prepTargets[slot]!
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, target.texture)
      gl.generateMipmap(gl.TEXTURE_2D)
      source = target.texture
      slot = slot === 0 ? 1 : 0
    }
    if (developOn) {
      if (!this.developProgram) this.developProgram = this.buildProgram(GLOW_VERTEX, DEVELOP_FRAGMENT)
      gl.activeTexture(gl.TEXTURE1)
      this.developCurve = this.ownTexture(this.developCurve, null, { w: CURVE_LUT_SIZE, h: 1, bytes: toneCurveLut(b.curve) })
      const loc = into(this.developProgram)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.developCurve)
      const wb = on.colour ? whiteBalanceGains(b.temperature, b.tint) : [1, 1, 1]
      const ev = b.lightOn ? 2 ** b.exposure : 1
      gl.uniform1i(loc('uCurve'), 1)
      gl.uniform3f(loc('uGains'), wb[0] * ev, wb[1] * ev, wb[2] * ev)
      gl.uniform1i(loc('uToneOn'), on.light ? 1 : 0)
      gl.uniform1f(loc('uKnee'), b.lightOn && b.exposure > 0 ? Math.min(1, b.exposure) : 0)
      gl.uniform1f(loc('uContrast'), on.light ? b.contrast : 0)
      gl.uniform1f(loc('uHighlights'), on.light ? b.highlights : 0)
      gl.uniform1f(loc('uShadows'), on.light ? b.shadows : 0)
      gl.uniform1f(loc('uWhites'), on.light ? b.whites : 0)
      gl.uniform1f(loc('uBlacks'), on.light ? b.blacks : 0)
      gl.uniform1f(loc('uSaturation'), on.colour ? b.saturation : 0)
      gl.uniform1i(loc('uCurveOn'), on.curve ? 1 : 0)
      done()
    }
    if (second) {
      const d = fx.double
      if (!this.doubleProgram) this.doubleProgram = this.buildProgram(GLOW_VERTEX, DOUBLE_FRAGMENT)
      gl.activeTexture(gl.TEXTURE1)
      if (this.secondSource !== second.bitmap) {
        if (this.secondTexture) gl.deleteTexture(this.secondTexture)
        this.secondTexture = this.ownTexture(null, second.bitmap, undefined, true)
        this.secondSource = second.bitmap
      } else gl.bindTexture(gl.TEXTURE_2D, this.secondTexture)
      const loc = into(this.doubleProgram)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.secondTexture)
      // Cover the photo, as the second frame fills the same film.
      const photoAspect = width / height
      const imageAspect = second.bitmap.width / second.bitmap.height
      const span = imageAspect > photoAspect ? [imageAspect / photoAspect, 1] : [1, photoAspect / imageAspect]
      gl.uniform1i(loc('uSecond'), 1)
      gl.uniform2f(loc('uCentre'), d.x, d.y)
      gl.uniform2f(loc('uSpan'), span[0] * d.scale, span[1] * d.scale)
      gl.uniform1f(loc('uFlip'), d.flip ? 1 : 0)
      gl.uniform1i(loc('uMode'), ['screen', 'lighten', 'multiply', 'overlay'].indexOf(d.mode))
      gl.uniform1f(loc('uAmount'), d.amount)
      gl.uniform1f(loc('uMono'), d.mono)
      done()
    }
    if (lens) {
      const l = fx.lens
      if (!this.lensProgram) this.lensProgram = this.buildProgram(GLOW_VERTEX, LENS_FRAGMENT)
      const loc = into(this.lensProgram)
      gl.uniform2f(loc('uSize'), width, height)
      gl.uniform1i(loc('uLensOn'), lens ? 1 : 0)
      gl.uniform1f(loc('uFringe'), l.fringe)
      gl.uniform1f(loc('uDiffusion'), l.diffusion)
      gl.uniform1f(loc('uSoftEdges'), l.softEdges)
      gl.uniform1f(loc('uTilt'), l.tilt)
      gl.uniform1f(loc('uFocus'), l.focus)
      gl.uniform1f(loc('uFocusWidth'), l.focusWidth)
      done()
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache!.texture)
    this.developKey = key
    this.developBase = req.base
    this.developToken = {}
    this.developResult = source
    return source
  }

  /**
   * Where Motion blur's point and shapes are on this photo: the frame its
   * shapes are kept in and where the photo sits in the print (print pixels),
   * and the short side its lengths are measured on (the whole photo's, on a
   * crop: EffectParams.cropFrame), in the photo's pixels.
   */
  private blurPlace(req: RenderRequest): { frame: Rect; photoAt: Rect; unit: number } {
    const photoAt = photoFrame(req.baseSize, req.params.border)
    const fx = req.params.effects
    const frame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...printSize(req.baseSize, req.params.border) } : photoAt
    return { frame, photoAt, unit: Math.min(req.baseSize.width, req.baseSize.height) * (fx.cropFrame?.unit ?? 1) }
  }

  /**
   * Motion blur's cover for this render (engine/blur.ts blurCover): its own
   * area and its Mask row worked out on the photo, kept while the photo and
   * they are the same. Null when it has neither.
   */
  private keepBlurCover(base: RenderRequest['base'], photo: RenderRequest['base'], size: Size, params: BlendParams): void {
    const fx = params.effects
    if (!blurOn(fx.blur)) return
    const b = fx.blur
    const area = blurArea(b, fx.masks)
    const use = fx.maskUse?.blur
    const held = fx.masks.filter((m) => use?.ids.includes(m.id))
    if (!area && !held.length) {
      this.blurCoverKept = null
      return
    }
    const photoAt = photoFrame(size, params.border)
    const maskFrame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...printSize(size, params.border) } : photoAt
    const key = JSON.stringify([size, b.shape, b.sharp, area, use, held, maskFrame, photoAt])
    const kept = this.blurCoverKept
    if (kept && kept.base === base && kept.key === key) return
    const cutter = pieceCutter(base, size, maskFrame, photoAt, photo)
    this.blurCoverKept = { base, key, cover: blurCover(cutter, b, fx), token: ++this.blurCoverMade }
  }

  /**
   * The base with each collage piece laid in (engine/collage.ts), at the
   * base's own size and with mipmaps, as the photo itself has. Kept until the
   * collage or the base changes, so the rest of the edit costs nothing extra.
   */
  private buildCollage(req: RenderRequest, layers: CollageLayer[]): WebGLTexture {
    const gl = this.gl
    const { width, height } = req.baseSize
    const crop = req.photoCrop ?? { x: 0, y: 0, width: 1, height: 1 }
    const key = JSON.stringify([layers.map((l) => l.key), width, height, crop, this.developed ? this.developKey : ''])
    if (key === this.collageKey && this.collageBase === req.base && this.collageResult) return this.collageResult
    if (!this.collageProgram) this.collageProgram = this.buildProgram(GLOW_VERTEX, COLLAGE_FRAGMENT)
    // A (the result) and B (scratch): each piece is drawn into B over its own
    // rectangle only and copied back into A, so a piece costs its own area,
    // not the whole photo, however many there are.
    const need = 2
    if (this.collageTargets.length && (this.collageTargets[0].width !== width || this.collageTargets[0].height !== height)) {
      for (const t of this.collageTargets) {
        gl.deleteTexture(t.texture)
        gl.deleteFramebuffer(t.framebuffer)
      }
      this.collageTargets = []
    }
    while (this.collageTargets.length < need) {
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      const levels = Math.floor(Math.log2(Math.max(width, height))) + 1
      gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      this.collageTargets.push({ texture, framebuffer, width, height })
    }
    const program = this.collageProgram
    gl.useProgram(program)
    gl.bindVertexArray(this.vao)
    gl.viewport(0, 0, width, height)
    const loc = (name: string) => gl.getUniformLocation(program, name)
    gl.uniform1i(loc('uSource'), 0)
    gl.uniform1i(loc('uSky'), 1)
    gl.uniform1i(loc('uWire'), 2)
    gl.uniform1i(loc('uImage'), 3)
    gl.uniform1i(loc('uLine'), 4)
    gl.uniform4f(loc('uCrop'), crop.x, crop.y, crop.width, crop.height)
    const turn = ((req.photoCrop?.angle ?? 0) * Math.PI) / 180
    gl.uniform3f(loc('uCropTurn'), Math.cos(turn), Math.sin(turn), turn ? width / crop.width / (height / crop.height) : 0)
    const used = new Set<object>()
    const [A, B] = this.collageTargets
    const bindPiece = (layer: CollageLayer) => {
      gl.activeTexture(gl.TEXTURE1)
      this.collageTexture(layer.sky, false)
      gl.activeTexture(gl.TEXTURE2)
      this.collageTexture(layer.wire, false)
      gl.activeTexture(gl.TEXTURE3)
      this.collageTexture(layer.image, true)
      gl.activeTexture(gl.TEXTURE4)
      this.collageTexture(layer.line, false)
      used.add(layer.sky).add(layer.wire).add(layer.image).add(layer.line)
      gl.uniform4f(loc('uRect'), ...layer.rect)
      gl.uniform2f(loc('uCentre'), ...layer.centre)
      gl.uniform2f(loc('uSpan'), ...layer.span)
      gl.uniform2f(loc('uPhotoPx'), ...layer.photoPx)
      gl.uniform1f(loc('uRotation'), layer.rotation)
      gl.uniform1f(loc('uFlip'), layer.flip ? 1 : 0)
      gl.uniform1f(loc('uGain'), layer.gain)
      gl.uniform1f(loc('uOpacity'), layer.opacity)
      gl.uniform1f(loc('uResidual'), layer.residual)
      gl.uniform1f(loc('uTakeLook'), layer.takeLook)
      gl.uniform1f(loc('uDetail'), layer.detail)
      gl.uniform3f(loc('uTint'), ...layer.tint)
      gl.uniform4f(loc('uToward'), ...layer.toward)
      gl.uniform1f(loc('uKeepLight'), layer.keepLight)
      gl.uniform3f(loc('uRelight'), ...layer.relight)
      gl.uniform1f(loc('uSmooth'), layer.smooth)
    }
    // The photo into A first: the first piece's maps, with a rectangle no
    // pixel falls in, so the pass copies the base as it is.
    bindPiece(layers[0])
    gl.uniform4f(loc('uRect'), 2, 2, 3, 3)
    gl.uniform3f(loc('uRelight'), 1, 1, 1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.framebuffer)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.developed ?? this.photoTexture)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.enable(gl.SCISSOR_TEST)
    for (const layer of layers) {
      // The piece's rectangle in the base's pixels (through the crop), a pixel spare.
      const toPx = (fx: number, size: number, from: number, span: number) => ((fx - from) / span) * size
      // A piece that lights the photo reaches all of it.
      const whole = layer.relight.some((v) => v !== 1) || turn !== 0
      const x0 = whole ? 0 : Math.max(0, Math.floor(toPx(layer.rect[0], width, crop.x, crop.width)) - 2)
      const y0 = whole ? 0 : Math.max(0, Math.floor(toPx(layer.rect[1], height, crop.y, crop.height)) - 2)
      const x1 = whole ? width : Math.min(width, Math.ceil(toPx(layer.rect[2], width, crop.x, crop.width)) + 2)
      const y1 = whole ? height : Math.min(height, Math.ceil(toPx(layer.rect[3], height, crop.y, crop.height)) + 2)
      if (x1 <= x0 || y1 <= y0) continue
      bindPiece(layer)
      gl.scissor(x0, y0, x1 - x0, y1 - y0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.framebuffer)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, A.texture)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      // Back into A, that rectangle only.
      gl.bindTexture(gl.TEXTURE_2D, A.texture)
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x0, y0, x1 - x0, y1 - y0)
    }
    gl.disable(gl.SCISSOR_TEST)
    const source = A.texture
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    // Maps from earlier versions of a piece (a tolerance being dragged) are let go.
    for (const [obj, tex] of this.collageTextures)
      if (!used.has(obj)) {
        gl.deleteTexture(tex)
        this.collageTextures.delete(obj)
      }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache!.texture)
    this.collageKey = key
    this.collageBase = req.base
    this.collageResult = source
    this.collageToken = {}
    return source
  }

  /**
   * The defect layer, rebuilt only when its parameters or the frame size
   * change. Generated across the whole frame and sampled in image coordinates,
   * so a preview crop shows the same specks the export will have.
   */
  private bindDefects(req: RenderRequest, print: Size): void {
    const gl = this.gl
    const params = req.params.effects.defects
    gl.activeTexture(gl.TEXTURE4)
    if (params.strength <= 0) {
      gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
      return
    }
    // Generated across the whole print so dust falls on the border too; at
    // the size of the print the edit was made on (BlendParams.pixelScale),
    // so a better copy of the photo gets the same specks, only larger.
    // Never larger than the print: a thumbnail drawn small (pixelScale under 1) has them at its own size.
    const ps = Math.max(1, pixelScaleOf(req.params))
    const pw = Math.max(1, Math.round(print.width / ps))
    const ph = Math.max(1, Math.round(print.height / ps))
    const key = defectKey(pw, ph, params)
    if (key !== this.defectKey || !this.defectTexture) {
      const layer = generateDefectLayer(pw, ph, params)
      this.defectTexture ??= gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, this.defectTexture)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layer)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      this.defectKey = key
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.defectTexture)
    }
  }

  /** A 1x1 black texture, so the glow sampler is always bound to something. */
  /**
   * The streaks' line table, drawn by the main program with every uniform as
   * set for the picture, then bound for the picture to read.
   */
  /**
   * Each line's crossings of each streak's shape (crossTablePass), drawn
   * once per set of shapes and copied in below the paths on unit 13, where
   * the searches along lines look them up.
   */
  private crossTable: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; into: WebGLFramebuffer; key: string } | null = null
  private drawCrossTable(key: string): void {
    const gl = this.gl
    if (!this.canRenderFloat || !this.pathTexture) return
    if (!this.crossTable) {
      const texture = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, CROSS_LINES, MAX_STREAKS * CROSS_TEXELS)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      const into = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, into)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pathTexture, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      this.crossTable = { texture, framebuffer, into, key: '' }
      // Made on unit 14: the blank there while the table is drawn, so it is never read and written at once.
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
    }
    if (this.crossTable.key === key) return
    this.crossTable.key = key
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.crossTable.framebuffer)
    gl.viewport(0, 0, CROSS_LINES, MAX_STREAKS * CROSS_TEXELS)
    this.useLean('table', { path: this.leanPath() })
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.useProgram(this.program)
    this.bindMatte()
    // Copied (not drawn) into the paths' texture: the pass reads the paths.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.crossTable.framebuffer)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.crossTable.into)
    gl.blitFramebuffer(0, 0, CROSS_LINES, MAX_STREAKS * CROSS_TEXELS, 0, CROSS_ROW, CROSS_LINES, CROSS_ROW + MAX_STREAKS * CROSS_TEXELS, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
  }

  private drawLineTable(lean = false, colourRows?: Map<number, Uint8Array>): void {
    const gl = this.gl
    if (!this.lineTable) {
      gl.activeTexture(gl.TEXTURE12)
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LINE_TABLE_WIDTH, MAX_STREAKS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      this.lineTable = { texture, framebuffer }
      // Made on whatever unit was active, which is 12: put the blank back
      // there, or the first table is drawn into the texture it reads (a
      // feedback loop the draw refuses, leaving that render's table empty).
      gl.activeTexture(gl.TEXTURE12)
      gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
    }
    // Unit 12 holds the blank texture while the table is drawn, so it is
    // never read and written at once.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lineTable.framebuffer)
    gl.viewport(0, 0, LINE_TABLE_WIDTH, MAX_STREAKS)
    // Lean, with nothing holding the streaks back, only colour lines need the
    // table: their rows are written below, and its lines program isn't built.
    if (lean && !this.leanHolds) {
      // (Nothing drawn.)
    } else if (lean) {
      this.useLean('lines', { path: this.leanPath() })
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.useProgram(this.program)
    } else {
      gl.uniform1i(this.uniforms.uLinePass, 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.uniform1i(this.uniforms.uLinePass, 0)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE12)
    gl.bindTexture(gl.TEXTURE_2D, this.lineTable.texture)
    // Streaks with a colour line: their rows as worked out (colourLine.ts), over what the pass drew.
    if (colourRows?.size) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      for (const [row, data] of colourRows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, data.length / 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, data)
    }
  }

  /**
   * The photo's brightness at a point (fractions of it), from a small copy
   * kept per photo: what a colour line's table rows need of it.
   */
  private lumGrid: { base: unknown; w: number; h: number; px: Uint8ClampedArray } | null = null
  private lumOn(base: RenderRequest['base'], size: Size): (fx: number, fy: number) => number {
    if (!this.lumGrid || this.lumGrid.base !== base) {
      const k = Math.min(1, 512 / Math.max(size.width, size.height))
      const w = Math.max(2, Math.round(size.width * k))
      const h = Math.max(2, Math.round(size.height * k))
      const c = new OffscreenCanvas(w, h)
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      if (base instanceof ImageData) {
        const full = new OffscreenCanvas(base.width, base.height)
        full.getContext('2d')!.putImageData(base, 0, 0)
        ctx.drawImage(full, 0, 0, w, h)
      } else ctx.drawImage(base as CanvasImageSource, 0, 0, w, h)
      this.lumGrid = { base, w, h, px: ctx.getImageData(0, 0, w, h).data }
    }
    const g = this.lumGrid
    return (fx, fy) => {
      const x = Math.min(g.w - 1, Math.max(0, Math.floor(fx * g.w)))
      const y = Math.min(g.h - 1, Math.max(0, Math.floor(fy * g.h)))
      const q = (y * g.w + x) * 4
      return (0.2126 * g.px[q] + 0.7152 * g.px[q + 1] + 0.0722 * g.px[q + 2]) / 255
    }
  }

  /** The streaks' paths (see pathFlow) into their float texture, on unit 13. */
  private pathTexture: WebGLTexture | null = null
  private uploadPaths(data: Float32Array): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE13)
    if (!this.pathTexture) {
      this.pathTexture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, this.pathTexture)
      // The paths, and below them each line's crossings of each shape (drawCrossTable).
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, CROSS_LINES, CROSS_ROW + MAX_STREAKS * CROSS_TEXELS)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    } else gl.bindTexture(gl.TEXTURE_2D, this.pathTexture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SWEPT_PATH_SAMPLES, MAX_STREAKS * 2 * PATH_LEVELS, gl.RGBA, gl.FLOAT, data)
  }

  private blankTexture(): WebGLTexture {
    const gl = this.gl
    if (!this.blank) {
      this.blank = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, this.blank)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    }
    return this.blank
  }

  private disposeGlowTargets(): void {
    const gl = this.gl
    for (const t of [
      ...(this.glowTargets ?? []),
      ...(this.detailTargets ?? []),
      ...(this.haloTargets ?? []),
      ...(this.structureTargets ?? []),
      ...(this.calmTargets?.flat() ?? []),
      ...(this.streakGlowTargets ?? []),
      ...(this.calmPacked ? [this.calmPacked] : []),
    ]) {
      gl.deleteTexture(t.texture)
      gl.deleteFramebuffer(t.framebuffer)
    }
    this.glowTargets = null
    this.glowResult = null
    this.detailTargets = null
    this.detailResult = null
    this.haloTargets = null
    this.haloResult = null
    this.structureTargets = null
    this.structureResult = null
    this.calmTargets = null
    this.calmResult = null
    this.calmPacked = null
    this.streakGlowTargets = null
    this.streakGlowResult = null
    this.streakGlowKey = ''
  }

  /** Upload the response curve as a 1D lookup, rebuilt only when it changes. */
  private uploadCurve(curve: RenderRequest['params']['response']): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE2)
    if (!this.lutTexture) {
      this.lutTexture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, this.lutTexture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.lutTexture)
    }
    const key = curveKey(curve)
    if (key === this.lutKey) return
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LUT_SIZE, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveToLut(curve))
    this.lutKey = key
  }

  /**
   * Render one request and return the canvas holding the result. The canvas is
   * reused between calls — copy or encode it before rendering again.
   */
  /**
   * The photo's palette, read once per base image. Keyed on the image object,
   * which is what the texture cache keys on too.
   */
  paletteFor(base: RenderRequest['base'], size: Size): Palette {
    if (typeof base !== 'object' || base === null) return NEUTRAL_PALETTE
    let palette = this.palettes.get(base)
    if (!palette) {
      palette = extractPalette(base, size.width, size.height)
      this.palettes.set(base, palette)
    }
    return palette
  }

  /**
   * The photo with Repeat's copies in it (engine/repeat.ts), made again only
   * when the photo, the copies or their masks change; null when Repeat is
   * doing nothing.
   */
  private repeatedBase(base: RenderRequest['base'], size: Size, params: BlendParams, photo: RenderRequest['base'] = base): RenderRequest['base'] | null {
    const fx = params.effects
    this.repeatPlaced = null
    if ((!fx.repeat?.enabled && !fx.repeat?.copiesOn) || !fx.repeat.items.length) return null
    const print = printSize(size, params.border)
    const photoAt = photoFrame(size, params.border)
    const maskFrame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoAt
    const r = fx.repeat
    const use = fx.maskUse?.repeat
    const used = fx.masks.filter((m) => r.items.some((it) => it.source === m.id) || use?.ids.includes(m.id))
    // Recolour's parts that are copies of a repeat are drawn here (their colours resolved already).
    const parts = partsOfRepeats(fx.recolour)
    const key = JSON.stringify([size, r, use, used, maskFrame, photoAt, parts])
    const kept = this.repeatCache
    if (kept && kept.base === base && kept.key === key) {
      this.repeatPlaced = { placed: kept.placed, size, photoAt }
      return kept.canvas
    }
    const placed = new Map<string, RepeatPlacement>()
    const canvas = composeRepeat(base, size, fx, maskFrame, photoAt, photo, placed)
    this.repeatCache = canvas ? { base, key, canvas, placed } : null
    this.repeatPlaced = canvas ? { placed, size, photoAt } : null
    return canvas
  }
  private repeatCache: { base: RenderRequest['base']; key: string; canvas: OffscreenCanvas; placed: Map<string, RepeatPlacement> } | null = null
  /** Where this picture's repeats put their copies (repeatedBase), for streaks off them. */
  private repeatPlaced: { placed: Map<string, RepeatPlacement>; size: Size; photoAt: Rect } | null = null

  /**
   * Repeat's copies as pieces for the GPU to draw over the photo
   * (planRepeatDraws), or null to make them on a canvas (repeatedBase):
   * when Repeat is doing nothing, when a repeat needs the canvas's own
   * drawing, or when something after it reads the photo with its copies
   * on the CPU (the Kaleidoscope, Motion blur's areas, a collage, a
   * streak's colour taken along its line). A change to the copies then
   * sends the GPU only the pieces, not the whole photo again.
   */
  private repeatOnGpu(base: RenderRequest['base'], size: Size, params: BlendParams, photo: RenderRequest['base'], seed: number | undefined): RepeatGpuItem[] | null {
    const fx = params.effects
    if ((!fx.repeat?.enabled && !fx.repeat?.copiesOn) || !fx.repeat.items.length) return null
    if (fx.kaleido?.enabled || collageLayers(seed, fx.collage).length || fx.streaks.shapes.some((s) => s.colourLine)) return null
    const print = printSize(size, params.border)
    const photoAt = photoFrame(size, params.border)
    const maskFrame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoAt
    const r = fx.repeat
    const use = fx.maskUse?.repeat
    const used = fx.masks.filter((m) => r.items.some((it) => it.source === m.id) || use?.ids.includes(m.id))
    const parts = partsOfRepeats(fx.recolour)
    const key = JSON.stringify([size, r, use, used, maskFrame, photoAt, parts])
    const kept = this.repeatGpu
    if (kept && kept.base === base && kept.key === key) {
      this.repeatPlaced = { placed: kept.placed, size, photoAt }
      return kept.items
    }
    const placed = new Map<string, RepeatPlacement>()
    const items = planRepeatDraws(base, size, fx, maskFrame, photoAt, photo, placed)
    if (!items || items === 'canvas') return null
    this.repeatGpu = { base, key, items, placed, token: {}, drawn: false }
    this.repeatPlaced = { placed, size, photoAt }
    return items
  }
  private repeatGpu: { base: RenderRequest['base']; key: string; items: RepeatGpuItem[]; placed: Map<string, RepeatPlacement>; token: object; drawn: boolean } | null = null
  /** The photo with Repeat's copies drawn on the GPU (drawRepeatCopies), or null. */
  private repeatTexture: WebGLTexture | null = null
  private repeatTarget: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  /** Repeat's pieces on the GPU, by their mask, for the photo they were cut from. */
  private repeatPieces: { base: RenderRequest['base']; byMask: Map<string, { texture: WebGLTexture; w: number; h: number }> } | null = null
  private copyProgram: WebGLProgram | null = null
  private pieceProgram: WebGLProgram | null = null

  /** What the passes start from: the photo as sent, or with Repeat's copies drawn on it. */
  private get photoTexture(): WebGLTexture {
    return this.repeatTexture ?? this.baseCache!.texture
  }

  /**
   * The photo (its texture, just uploaded) with Repeat's copies drawn over
   * it on the GPU, the same as composeRepeat draws them; drawn again only
   * when the copies change. Each piece is cut and sent once per photo and mask.
   */
  private drawRepeatCopies(items: RepeatGpuItem[], base: RenderRequest['base'], size: Size): WebGLTexture {
    const gl = this.gl
    const { width, height } = size
    const kept = this.repeatGpu!
    let target = this.repeatTarget
    if (target && kept.drawn && target.width === width && target.height === height) return target.texture
    if (!target || target.width !== width || target.height !== height) {
      this.freeRepeatTarget()
      gl.activeTexture(gl.TEXTURE0)
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      target = this.repeatTarget = { texture, framebuffer, width, height }
    }
    // The pieces: cut from this photo once each, kept while their masks are the same.
    if (!this.repeatPieces || this.repeatPieces.base !== base) {
      for (const p of this.repeatPieces?.byMask.values() ?? []) gl.deleteTexture(p.texture)
      this.repeatPieces = { base, byMask: new Map() }
    }
    const byMask = this.repeatPieces.byMask
    const wanted = new Set<string>()
    if (!this.copyProgram) this.copyProgram = this.buildProgram(GLOW_VERTEX, COPY_FRAGMENT)
    if (!this.pieceProgram) this.pieceProgram = this.buildProgram(PIECE_VERTEX, PIECE_FRAGMENT)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.copyProgram)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseCache!.texture)
    gl.uniform1i(gl.getUniformLocation(this.copyProgram, 'uSource'), 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    const prog = this.pieceProgram
    gl.useProgram(prog)
    const loc = (n: string) => gl.getUniformLocation(prog, n)
    gl.uniform1i(loc('uPiece'), 0)
    gl.uniform2f(loc('uTarget'), width, height)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    for (const it of items) {
      const mk = JSON.stringify(it.mask)
      wanted.add(mk)
      let p = byMask.get(mk)
      if (!p) {
        const cut = it.cut()
        if (!cut) continue
        const texture = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cut.piece)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        byMask.set(mk, (p = { texture, w: cut.bw, h: cut.bh }))
      }
      gl.bindTexture(gl.TEXTURE_2D, p.texture)
      gl.uniform2f(loc('uHalf'), p.w / 2, p.h / 2)
      for (const d of it.draws) {
        gl.uniform2f(loc('uCentre'), d.x, d.y)
        gl.uniform2f(loc('uScale'), d.sx, d.sy)
        gl.uniform1f(loc('uTurn'), d.turn)
        gl.uniform1f(loc('uOpacity'), d.opacity)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
      }
    }
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    // Pieces no repeat uses now (its mask changed): let go.
    for (const [mk, p] of byMask)
      if (!wanted.has(mk)) {
        gl.deleteTexture(p.texture)
        byMask.delete(mk)
      }
    gl.bindTexture(gl.TEXTURE_2D, target.texture)
    gl.generateMipmap(gl.TEXTURE_2D)
    kept.drawn = true
    return target.texture
  }

  /** No copies drawn on the GPU now: its photo-sized target let go. */
  private freeRepeatTarget(): null {
    const gl = this.gl
    if (this.repeatTarget) {
      gl.deleteTexture(this.repeatTarget.texture)
      gl.deleteFramebuffer(this.repeatTarget.framebuffer)
      this.repeatTarget = null
    }
    if (this.repeatPieces) {
      for (const p of this.repeatPieces.byMask.values()) gl.deleteTexture(p.texture)
      this.repeatPieces = null
    }
    if (this.repeatGpu) this.repeatGpu.drawn = false
    return null
  }

  /**
   * Repeats whose copies keep the Glow off them (RepeatParams.glowOff): for
   * each with copies in this picture, its piece's mask under an id of its
   * own, drawn at each copy, for Glow to leave (withCopiesOffGlow).
   */
  private copiesOffGlow(params: BlendParams, masks: MaskShape[]): { mask: MaskShape; repeat: string }[] {
    const fx = params.effects
    if (!params.modules.light || !this.repeatPlaced) return []
    const out: { mask: MaskShape; repeat: string }[] = []
    for (const [id, at] of this.repeatPlaced.placed) {
      const r = fx.repeat?.items.find((x) => x.id === id)
      if (!r?.glowOff || !at.copies.length) continue
      const source = masks.find((m) => m.id === r.source)
      if (source && maskOn(source)) out.push({ mask: { ...source, id: `${GLOW_COPIES_ID}${id}` }, repeat: id })
    }
    return out
  }

  /**
   * Repeat's copies kept in front of the streaks: for each repeat with copies
   * in this picture (repeatPlaced), its piece's mask under an id of its own,
   * drawn at each copy (buildLayers), for the streaks to keep off and not
   * take colour from (withCopiesInFront). None without streaks, and none for
   * a repeat a streak comes off (StreakShape.copiesOf).
   */
  private copiesInFront(fx: EffectParams, masks: MaskShape[], streaks: StreakShape[]): { mask: MaskShape; repeat: string }[] {
    if (!streaks.length || !fx.streaks.amount || !this.repeatPlaced) return []
    const out: { mask: MaskShape; repeat: string }[] = []
    for (const [id, at] of this.repeatPlaced.placed) {
      if (!at.copies.length || streaks.some((sh) => sh.copiesOf === id)) continue
      const source = masks.find((m) => m.id === fx.repeat?.items.find((r) => r.id === id)?.source)
      if (source && maskOn(source)) out.push({ mask: { ...source, id: `${COPIES_ID}${id}` }, repeat: id })
    }
    return out
  }

  /**
   * Lights whose subject Repeat has copied (a tower made taller): for each
   * light from a mask (LeakSpot.mask) that a repeat's piece overlaps, its
   * mask under an id of its own with the part of it inside each such piece
   * drawn again at that piece's copies (LayerShape.clippedCopies), so the
   * copies stand in front of the light and its glow goes round them too.
   * A light behind a subject held behind the streaks (LeakSpot.hold
   * behindStreaks, with a glow): the streaks' bars in its mask as well
   * (withStreakBars, once they are drawn), so it glows round them.
   */
  private lightsOnCopies(fx: EffectParams, masks: MaskShape[], streaked: boolean): LitCopies[] {
    if (!fx.leaks.amount) return []
    const out: LitCopies[] = []
    fx.leaks.spots.slice(0, MAX_LEAK_SPOTS).forEach((s, i) => {
      const own = s.mask ? masks.find((m) => m.id === s.mask && maskOn(m)) : undefined
      if (!own || own.outline.length < 3) return
      const groups: { repeat: string; clip: MaskShape['outline'] }[] = []
      const pieces: { repeat: string; piece: MaskShape }[] = []
      for (const { id, whole } of lightRepeats(s, fx)) {
        const at = this.repeatPlaced?.placed.get(id)
        const piece = masks.find((m) => m.id === fx.repeat?.items.find((r) => r.id === id)?.source && maskOn(m))
        if (!at || !piece || piece.outline.length < 3) continue
        if (whole) pieces.push({ repeat: id, piece })
        else if (at.copies.length) groups.push({ repeat: id, clip: piece.outline })
      }
      const bars = streaked && (s.glow ?? 0) > 0 && !!s.hold?.behindStreaks && (maskKind(own) === 'outline' || maskKind(own) === 'subject')
      const fill = maskKind(own) === 'outline' || maskKind(own) === 'subject' ? Math.max(0, s.fillGaps ?? 0) : 0
      if (groups.length || pieces.length || bars || fill > 0) out.push({ spot: i, mask: { ...own, id: `${LIGHT_COPIES_ID}${i}` }, groups, pieces, bars, fill })
    })
    return out
  }

  /**
   * A repeat's copies as LayerShape copies, in shape units (see
   * shapeMeasure): each the piece's place moved, sized and turned as the
   * copy is. Null when it has none in this picture.
   */
  private layerCopiesOf(id: string | undefined, measure: { x: number; y: number; unit: number }, only?: number[]): Pick<LayerShape, 'copies' | 'skipSelf'> | null {
    const at = id ? this.repeatPlaced?.placed.get(id) : undefined
    if (!at || !this.repeatPlaced) return null
    const { size, photoAt } = this.repeatPlaced
    const kx = photoAt.width / size.width
    const ky = photoAt.height / size.height
    const toUnits = (p: { x: number; y: number }) => ({ x: (photoAt.x + p.x * kx - measure.x) / measure.unit, y: (photoAt.y + p.y * ky - measure.y) / measure.unit })
    const from = toUnits(at.centre)
    // Only some of them (a Recolour part's copies), by their place in the list.
    const copies = only ? only.flatMap((k) => (at.copies[k] ? [at.copies[k]] : [])) : at.copies
    return {
      copies: copies.map((c) => {
        const sx = c.scale * (c.flipX ? -1 : 1)
        const sy = c.scale * (c.flipY ? -1 : 1)
        const cos = Math.cos(c.turn)
        const sin = Math.sin(c.turn)
        return { from, to: toUnits(c), m: [cos * sx, sin * sx, -sin * sy, cos * sy] as [number, number, number, number] }
      }),
      skipSelf: at.hidden,
    }
  }

  /**
   * The photo with the Kaleidoscope's copies in it (engine/kaleido.ts), from
   * the photo as Repeat left it; made again only when that, the settings or
   * its piece change; null when it is doing nothing.
   */
  private kaleidoBase(base: RenderRequest['base'], size: Size, params: BlendParams, photo: RenderRequest['base'] = base): RenderRequest['base'] | null {
    const fx = params.effects
    if (!fx.kaleido?.enabled) return null
    const print = printSize(size, params.border)
    const photoAt = photoFrame(size, params.border)
    const maskFrame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoAt
    const k = fx.kaleido
    const piece = k.source ? fx.masks.find((m) => m.id === k.source) : undefined
    // Its Mask row: where the copies show.
    const use = fx.maskUse?.kaleido
    const held = fx.masks.filter((m) => use?.ids.includes(m.id))
    const key = JSON.stringify([size, k, piece, use, held, maskFrame, photoAt])
    const kept = this.kaleidoCache
    if (kept && kept.base === base && kept.key === key) return kept.canvas
    const canvas = composeKaleido(base, size, fx, maskFrame, photoAt, photo)
    this.kaleidoCache = canvas ? { base, key, canvas } : null
    return canvas
  }
  private kaleidoCache: { base: RenderRequest['base']; key: string; canvas: OffscreenCanvas } | null = null

  /**
   * The photo with Recolour's parts in their new colours (engine/recolour.ts),
   * first of all; made again only when the photo, the parts or their colours
   * change; null when it changes no colours.
   */
  private recolourBase(base: RenderRequest['base'], size: Size, params: BlendParams): RenderRequest['base'] | null {
    const fx = params.effects
    if (!fx.recolour?.enabled) return null
    const print = printSize(size, params.border)
    const photoAt = photoFrame(size, params.border)
    const maskFrame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoAt
    const used = fx.masks.filter((m) => fx.recolour!.items.some((it) => it.source === m.id) || !!fx.maskUse?.recolour?.ids.includes(m.id))
    const key = JSON.stringify([size, fx.recolour, fx.maskUse?.recolour, used, maskFrame, photoAt])
    const kept = this.recolourCache
    if (kept && kept.base === base && kept.key === key) return kept.canvas
    const canvas = composeRecolour(base, size, fx, maskFrame, photoAt)
    this.recolourCache = canvas ? { base, key, canvas } : null
    return canvas
  }
  private recolourCache: { base: RenderRequest['base']; key: string; canvas: OffscreenCanvas } | null = null

  render(given: RenderRequest): AnyCanvas {
    if (this.disposed) throw new Error('GrainEngine has been disposed.')
    // Lighting's lights are drawn as leaks are (engine/lighting.ts). A
    // photo replaced under its edit: what is sized in pixels in the pixels
    // of the photo the edit was made on, and that photo's seed.
    const input: RenderRequest = {
      ...given,
      params: this.fitStreaks(inReferencePixels(withoutOffStreaks(withLighting(given.params)))),
      imageSeed: given.params.photoSeed ?? given.imageSeed,
    }
    // Worked out before anything is set up for this pass: it renders too.
    const photoColours =
      input.params.effects.palette?.kind === 'photo' && input.params.effects.palette.enabled && input.params.effects.palette.amount > 0
        ? this.photoColoursFor(input, Math.round(input.params.effects.palette.colours))
        : null
    const gl = this.gl
    // Key controls and "from the photo" colours resolve here, once, so every
    // caller — preview, export, batch — renders a look identically.
    const palette = usesPalette(input.params) ? (input.palette ?? this.paletteFor(input.base, input.baseSize)) : NEUTRAL_PALETTE
    const resolved = withPhotoSeed(resolveParams(input.params, palette), input.imageSeed)
    // Which shader: with streaks if this render has any and theirs is built.
    // Until it is (or if it failed), everything else is drawn without them;
    // until the one without is built, nothing is (ShaderPending).
    const wantStreaks = input.params.effects.streaks.shapes.length > 0 && input.params.effects.streaks.amount > 0
    this.leanOn = wantStreaks && this.streakImpl === 'lean' && this.canRenderFloat
    const withStreaks = wantStreaks && !this.leanOn && this.mainReady('full')
    if (!withStreaks && !this.mainReady('light')) {
      if (this.mainFailed.light) throw new Error(`The look's shader failed to build: ${this.mainFailed.light}`)
      throw new ShaderPending()
    }
    this.warmStreaks()
    this.renderStreaks = withStreaks
    this.streaksLeftOut = wantStreaks && !withStreaks && !this.leanOn
    // Recolour's colours go into the photo itself, before everything else; then Repeat's copies; then the Kaleidoscope's.
    // Masks matched to the photo at their edge read it as recoloured, before any copies: copies coming and going leave masks as they were.
    const recoloured = this.recolourBase(input.base, input.baseSize, resolved) ?? input.base
    // Repeat's copies drawn on the GPU where they can be (repeatOnGpu): the photo then stays as it was sent.
    const gpuRepeat = this.repeatOnGpu(recoloured, input.baseSize, resolved, input.base, input.imageSeed)
    const req: RenderRequest = {
      ...input,
      base: (() => {
        // What their pieces cover is worked out on the photo itself (input.base), kept while it is the same photo.
        const repeated = gpuRepeat ? recoloured : (this.repeatedBase(recoloured, input.baseSize, resolved, input.base) ?? recoloured)
        return this.kaleidoBase(repeated, input.baseSize, resolved, input.base) ?? repeated
      })(),
      params: resolved,
    }
    this.keepBlurCover(req.base, input.base, input.baseSize, resolved)
    // The print is the photo plus its border; with no border they are the same
    // and every existing caller is unaffected.
    const print = printSize(req.baseSize, req.params.border) // already the active border
    // The picture asked for: the print pixels it shows and its size.
    const view = req.region ?? { x: 0, y: 0, ...print }
    const shown: Size = req.outputSize ?? { width: Math.round(view.width), height: Math.round(view.height) }
    const viewW = Math.max(1, Math.round(shown.width))
    const viewH = Math.max(1, Math.round(shown.height))
    const limit = this.maxSize
    if (viewW > limit || viewH > limit) {
      throw new Error(`Requested render is ${viewW}×${viewH}px but this GPU caps out at ${limit}px per side.`)
    }

    if (this.canvas.width !== viewW || this.canvas.height !== viewH) {
      this.canvas.width = viewW
      this.canvas.height = viewH
    }
    // With Motion blur or Prism on, the look is drawn into a target of its
    // own and blurred, then split, onto the canvas after it (drawBlur,
    // drawPrism), so they are over everything the look does. Where the
    // picture's edge is inside the photo (a zoomed preview), the look is
    // drawn a little past it, so they read there what the whole photo's
    // render would.
    const prism = prismOn(req.params.effects.prism) ? req.params.effects.prism : null
    const blur = blurOn(req.params.effects.blur) ? req.params.effects.blur : null
    const photoAt = photoFrame(req.baseSize, req.params.border)
    const blurPlace = blur ? this.blurPlace(req) : null
    const blurU = blur && blurPlace ? blurUniforms(blur, req.baseSize, blurPlace.frame, blurPlace.photoAt, blurPlace.unit, 0, !!blurArea(blur, req.params.effects.masks)) : null
    const post = !!prism || !!blurU
    const reach = Math.max(prism ? prismReach(prism, photoAt) + 1 : 0, blurU ? blurReach(blurU, photoAt, view) : 0)
    const pad = readPad(reach, photoAt, view, viewW, viewH, limit)
    const region = post
      ? {
          x: view.x - (pad.l * view.width) / viewW,
          y: view.y - (pad.t * view.height) / viewH,
          width: (view.width * (viewW + pad.l + pad.r)) / viewW,
          height: (view.height * (viewH + pad.t + pad.b)) / viewH,
        }
      : view
    const width = viewW + pad.l + pad.r
    const height = viewH + pad.t + pad.b
    const out: Size = post ? { width, height } : shown
    if (post) this.prismTargetFor(width, height)
    else this.freePrismTarget()
    if (!blurU) this.freeBlurTargets()

    const wrap = req.params.tiling === 'mirror' ? gl.MIRRORED_REPEAT : gl.REPEAT
    gl.bindVertexArray(this.vao)
    this.baseCache = this.upload(this.baseCache, req.base, 0, gl.CLAMP_TO_EDGE)
    this.grainCache = this.upload(this.grainCache, req.grain, 1, wrap)
    this.repeatTexture = gpuRepeat ? this.drawRepeatCopies(gpuRepeat, req.base, req.baseSize) : this.freeRepeatTarget()
    // The base photo's corrections first, then the collage, so every later
    // pass sees one photo.
    this.developed = this.buildDevelop(req)
    // This render's own size of the photo's analysis, not the last one set (a thumbnail's).
    chooseCollagePhoto(req.imageSeed, req.baseSize)
    const collage = collageLayers(req.imageSeed, req.params.effects.collage)
    if (collage.length) {
      this.baseTexture = this.buildCollage(req, collage)
      this.sourceId = this.collageToken
    } else if (this.developed) {
      this.baseTexture = this.developed
      this.sourceId = this.developToken
    } else {
      this.baseTexture = this.photoTexture
      this.sourceId = this.repeatTexture ? this.repeatGpu!.token : req.base
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture)
    // Collage pieces keep their own colour (the base's alpha says where).
    this.collageOwn = collage.length > 0

    // The wide passes are built once the main pass's settings are in place
    // (see the end): with streaks on, they are blurred from the streaked photo.
    // Without any, the shader built without their search (see useMain).
    this.useMain(this.renderStreaks)

    const u = this.uniforms
    gl.uniform2f(u.uBaseSize, req.baseSize.width, req.baseSize.height)
    gl.uniform2f(u.uGrainSize, req.grainSize.width, req.grainSize.height)
    gl.uniform2f(u.uRegionOrigin, region.x, region.y)
    gl.uniform2f(u.uRegionSize, region.width, region.height)
    gl.uniform1i(u.uBlendMode, BLEND_MODE_BY_ID[req.params.blendMode].index)
    gl.uniform1i(u.uTiling, TILING_INDEX[req.params.tiling])
    gl.uniform1f(u.uAmount, req.params.amount)
    gl.uniform1f(u.uGrainScale, Math.max(0.01, req.params.grainScale))
    gl.uniform1i(u.uLinearBlend, req.params.colorSpace === 'linear' ? 1 : 0)
    gl.uniform1f(u.uGrainMean, req.grainMean ?? 0.5)
    gl.uniform1f(u.uGrainRotation, (req.params.grainRotation * Math.PI) / 180)
    gl.uniform2fv(u.uGrainShift, grainShift(req))
    gl.uniform1f(u.uChroma, req.params.chroma)
    gl.uniform1f(u.uSoftness, req.params.softness)

    // Plate normalisation. 'off' leaves the values alone by centring on 0.5
    // with unit gain, so the same shader path serves every mode.
    const plateMean = req.grainMean ?? 0.5
    const plateSd = req.grainSd ?? REFERENCE_PLATE_SD
    const normalise = req.params.plateNormalise
    gl.uniform1f(u.uGrainCentre, normalise === 'off' ? 0.5 : plateMean)
    gl.uniform1f(u.uGrainGain, normalise === 'match' ? REFERENCE_PLATE_SD / Math.max(plateSd, 1e-4) : 1)
    gl.uniform1f(u.uFlatten, req.params.plateFlatten)
    gl.uniform1i(u.uCrisp, req.params.plateSampling === 'crisp' ? 1 : 0)
    const fx = req.params.effects
    gl.uniform1f(u.uHalation, fx.halation)
    gl.uniform1f(u.uBloom, fx.bloom)
    gl.uniform1f(u.uShoulder, fx.shoulder)
    gl.uniform1f(u.uFade, fx.fade)
    gl.uniform1f(u.uExposure, fx.exposure)
    gl.uniform1f(u.uRim, fx.rim)
    gl.uniform1f(u.uCrunch, fx.crunch)
    gl.uniform1f(u.uHaloAmount, fx.halo)
    gl.uniform1f(u.uStructureAmount, fx.structure)
    gl.uniform1f(u.uSolarize, fx.solarize)
    gl.uniform1f(u.uSolarizeFrom, fx.solarizeFrom)
    gl.uniform1f(u.uMonoAmount, fx.mono.enabled ? fx.mono.amount : 0)
    gl.uniform3f(u.uMonoMix, ...monoMix(fx.mono.filter))
    gl.uniform3f(u.uMonoTone, ...monoTone(fx.mono.tone))
    gl.uniform1f(u.uMonoToneAmount, fx.mono.tone === 'none' ? 0 : fx.mono.toneAmount)
    gl.uniform1f(u.uMonoContrast, fx.mono.contrast)
    {
      const h = fx.halftone
      const short = Math.min(req.baseSize.width, req.baseSize.height)
      gl.uniform1i(u.uHalftoneStyle, h.enabled && h.amount > 0 ? ['dots', 'lines', 'riso'].indexOf(h.style) : -1)
      gl.uniform1f(u.uHalftoneAmount, h.amount)
      gl.uniform1f(u.uHalftoneCell, Math.max(2, h.cell * short))
      gl.uniform1f(u.uHalftoneAngle, (h.angle * Math.PI) / 180)
      gl.uniform3f(u.uInkA, ...h.inkA)
      gl.uniform3f(u.uInkB, ...h.inkB)
      gl.uniform3f(u.uHalftonePaper, ...h.paper)
      gl.uniform1f(u.uHalftoneSlip, h.slip * short)
      gl.uniform1i(u.uHalftoneOwn, h.inks === 'own' ? 1 : 0)
    }
    gl.uniform1f(u.uFollowColour, req.params.grainFollowsColour)
    gl.uniform1f(u.uDitherAmount, fx.dither.amount)
    // Colours: Palette: the dither's threshold goes to the palette's pick (with Palette on: resolve.ts),
    // and where it blends is judged in the palette's steps.
    const ditherPalette = fx.dither.colours === 'palette' && fx.palette.amount > 0
    gl.uniform1i(u.uDitherPalette, ditherPalette ? 1 : 0)
    gl.uniform1f(u.uDitherSteps, ditherPalette ? Math.max(2, Math.min(MAX_PALETTE, paletteColours(fx.palette, photoColours).length)) : Math.max(2, fx.dither.steps))
    gl.uniform1f(u.uDitherSpread, fx.dither.spread)
    gl.uniform1f(u.uDitherFollow, fx.dither.follow)
    gl.uniform2f(u.uDitherFrom, fx.dither.from.x * print.width, fx.dither.from.y * print.height)
    gl.uniform2f(u.uDitherTo, fx.dither.to.x * print.width, fx.dither.to.y * print.height)
    gl.uniform1i(u.uDitherOval, fx.dither.shape === 'oval' ? 1 : 0)
    gl.uniform1f(u.uDitherStretch, fx.dither.stretch)
    const guides = fx.dither.guides.slice(0, MAX_BAND_GUIDES)
    const guideData = new Float32Array(MAX_BAND_GUIDES * 4)
    const short = Math.min(print.width, print.height)
    guides.forEach((g, i) =>
      guideData.set([(g.x * print.width) / short, (g.y * print.height) / short, g.radius, g.strength], i * 4),
    )
    gl.uniform4fv(u.uBandGuides, guideData)
    gl.uniform1i(u.uBandGuideCount, guides.length)
    // Not rounded: drawn at an export's size (PreviewCanvas asExported) a dot can be 2.5 photo pixels.
    gl.uniform1f(u.uDitherPixel, Math.max(1, fx.dither.pixel))
    gl.uniform1i(u.uDitherOrdered, fx.dither.pattern === 'ordered' ? 1 : 0)
    // The dither's own dots, unless the edit takes them from the grain (made before they were its own).
    const ownSeed = req.imageSeed ? Math.abs(req.imageSeed) % 65521 : 0
    gl.uniform4f(u.uDitherOwn, fx.dither.followGrain ? 0 : 1, DITHER_DOT * pixelScaleOf(req.params), ownSeed, region.width / Math.max(1, out.width))
    gl.uniform1f(u.uDitherClumps, fx.dither.pattern === 'grain' && fx.dither.pixel <= 1 ? Math.max(1, fx.dither.clumps ?? 1) : 1)
    gl.uniform1f(u.uDitherTransitions, this.calmResult ? fx.dither.transitionsOnly : 0)
    gl.uniform1i(u.uDitherSpreadOnly, fx.dither.pixel <= 1 || !fx.dither.blendOnly ? 0 : this.calmResult && calmWanted(fx) ? 2 : 1)
    gl.uniform1f(u.uDitherSparePop, fx.dither.sparePop)
    gl.uniform2f(u.uDitherTone, fx.dither.toneLo, fx.dither.toneHi)
    // Streaks: each shape drawn into its own texture layer (see
    // buildStreakShapes), every path sampled into one shared array, all in
    // short-side units.
    // Shapes are placed on the photo, wherever it sits in the print, and
    // measured on it, so a border neither moves nor resizes them.
    const frame = fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoFrame(req.baseSize, req.params.border)
    const measure = shapeMeasure(req.baseSize, req.params.border, fx.shapeUnits, fx.cropFrame)
    gl.uniform2f(u.uShapeOrigin, measure.x, measure.y)
    gl.uniform1f(u.uShapeUnit, measure.unit)
    const toShort = (p: { x: number; y: number }) => ({
      x: (frame.x + p.x * frame.width - measure.x) / measure.unit,
      y: (frame.y + p.y * frame.height - measure.y) / measure.unit,
    })
    const fromShort = (q: { x: number; y: number }) => ({
      x: (q.x * measure.unit + measure.x - frame.x) / frame.width,
      y: (q.y * measure.unit + measure.y - frame.y) / frame.height,
    })
    // A radial streak with a radius is a true circle round its outline's middle.
    const streaks = fx.streaks.shapes
      .slice(0, MAX_STREAKS)
      .map((sh) => (sh.radial && (sh.radialRadius ?? 0) > 0 && !sh.path ? { ...sh, outline: radialCircle(sh.outline.map(toShort), sh.radialRadius, sh.radialCentre && toShort(sh.radialCentre)).map(fromShort) } : sh))
    const f0 = toShort({ x: 0, y: 0 })
    const f1 = toShort({ x: 1, y: 1 })
    gl.uniform4f(u.uShapeFrame, f0.x, f0.y, f1.x, f1.y)
    const sShapes = this.buildLayers(
      this.streakLayers,
      streaks.map((shape) => ({
        outline: shape.outline,
        feather: shape.feather ?? 0,
        mode: shape.mode,
        trailLength: shape.length,
        // Off a repeat's copies too: its shape at each of them.
        ...(shape.copiesOf ? this.layerCopiesOf(shape.copiesOf, measure) : null),
      })),
      measure,
      frame,
    )
    // Each path-following streak's path, in PATH_LEVELS versions (see pathFlow):
    // a row of samples each, point and tangent, in a float texture (rows
    // as wide as a swept path's samples, the most any has).
    const sPaths = new Float32Array(SWEPT_PATH_SAMPLES * MAX_STREAKS * 2 * PATH_LEVELS * 4)
    const sPathReach = new Float32Array(MAX_STREAKS * 8)
    const sSweep = new Float32Array(MAX_STREAKS * 4)
    const sInfo = new Float32Array(MAX_STREAKS * 4)
    const sExtra = new Float32Array(MAX_STREAKS * 4)
    const sEnds = new Float32Array(MAX_STREAKS * 4)
    const sEdge = new Float32Array(MAX_STREAKS * 4)
    const sPathInfo = new Float32Array(MAX_STREAKS * 4)
    const sVanish = new Float32Array(MAX_STREAKS * 4)
    // A trail's end line: across-the-streak samples of where each line meets it.
    const sEndS = new Float32Array(MAX_STREAKS * END_SAMPLES)
    const sEndInfo = new Float32Array(MAX_STREAKS * 4)
    const sFlags = new Float32Array(MAX_STREAKS * 4)
    // How far a subject's trail starts under its outline (LEAN_UNDER): the outline is traced from a
    // coarse grid, and the subject held in front hides the start.
    const sUnder = new Float32Array(4)
    const sFadeIn = new Float32Array(4)
    const sFadeAmount = new Float32Array(4)
    // Each streak's lens bend: k, and the photo's middle and half-diagonal in short-side units.
    const sBend = new Float32Array(MAX_STREAKS * 4)
    const pfLens = photoFrame(req.baseSize, req.params.border)
    // On a crop, the whole photo's middle and half-diagonal (EffectParams.cropFrame): a lens bends about the photo, not the crop.
    const cf = fx.shapeUnits !== 'print' ? fx.cropFrame : undefined
    const lensFrame = cf
      ? {
          cx: (pfLens.x + cf.cx * pfLens.width - measure.x) / measure.unit,
          cy: (pfLens.y + cf.cy * pfLens.height - measure.y) / measure.unit,
          R: (cf.r * Math.min(pfLens.width, pfLens.height)) / measure.unit,
        }
      : {
          cx: (pfLens.x + pfLens.width / 2 - measure.x) / measure.unit,
          cy: (pfLens.y + pfLens.height / 2 - measure.y) / measure.unit,
          R: Math.hypot(pfLens.width, pfLens.height) / 2 / measure.unit,
        }
    // Repeat: on, each copy's depth (short-side units), mirrored, each copy's size against the last.
    const sRepeat = new Float32Array(MAX_STREAKS * 4)
    // And its detail, scatter and the blur level its detail is measured against.
    const sRepeat2 = new Float32Array(MAX_STREAKS * 4)
    // And in perspective, how far the copies' own point is moved from the streak's (see repeatRead).
    const sRepeat3 = new Float32Array(MAX_STREAKS * 4)
    const sEndSoft = new Float32Array(MAX_STREAKS)
    // Colour stripes: their middle width, how far each edge may move and how
    // much of the edge's detail each keeps (see stripeRead).
    const sStripe = new Float32Array(MAX_STREAKS * 4)
    // Mirrored bars: the middle line across the flow (t), how far each side goes its own way, on.
    const sMirror = new Float32Array(MAX_STREAKS * 4)
    const sToneStart = new Float32Array(MAX_STREAKS * 4)
    const sToneEnd = new Float32Array(MAX_STREAKS * 4)
    const fSpan = new Float32Array(MAX_STREAK_FIXES * 4)
    const fFrom = new Float32Array(MAX_STREAK_FIXES * 4)
    const fInfo = new Float32Array(MAX_STREAK_FIXES * 4)
    const fColours = new Float32Array(MAX_STREAK_FIXES * MAX_FIX_COLOURS * 3)
    // Each fix's tone on its bars.
    const fTone = new Float32Array(MAX_STREAK_FIXES * 4)
    let fixCount = 0
    const lInfo = new Float32Array(MAX_STREAKS * 4)
    const lSpan = new Float32Array(MAX_STREAKS)
    // Streaks with a colour line: their line table rows, worked out here and
    // written over the drawn table (see colourLine.ts), by row.
    const colourRows = new Map<number, Uint8Array>()
    const sCross = new Float32Array(MAX_STREAKS * 4)
    const follows = (shape: StreakShape) => shape.mode !== 'mask' && (shape.path?.length ?? 0) >= 2
    const rad = Math.PI / 180
    streaks.forEach((shape, i) => {
      // Its lens bend (StreakShape.bend): its lines worked out as through a
      // perfect lens, so its outline, ends and fixes are measured there too.
      const lens = shape.bend && !follows(shape) && !shape.radial ? { k: shape.bend, ...lensFrame } : null
      const toS = (p: { x: number; y: number }) => unbend(toShort(p), lens)
      sBend.set([lens ? lens.k : 0, lensFrame.cx, lensFrame.cy, lensFrame.R], i * 4)
      let reach = sShapes.reach[i]
      const a = shape.angle * rad
      const mode = shape.mode === 'mask' ? 2 : shape.mode === 'trail' ? 1 : 0
      const lined = shape.mode !== 'mask' && hasColourLine(shape.colourLine)
      // A colour line reads exactly where it is drawn: no skipping past what is held back.
      sInfo.set([shape.mode !== 'mask' && shape.skipMasked !== false && !lined ? 1 : 0, follows(shape) ? (shape.pathWidth ?? 0) : 0, Math.cos(a), Math.sin(a)], i * 4)
      sEnds.set([shape.lengthMax ?? 1, shape.lengthMin ?? 1, shape.variation ?? 1, shape.anchor === 'far' ? 0 : 1], i * 4)
      const clipped = shape.mode === 'fill' && shape.clip !== false
      sEndSoft[i] = shape.endSoftness ?? shape.feather ?? 0
      const thick = shape.stripeMax ?? 0
      const thin = Math.min(shape.stripeMin ?? 0, thick)
      if (thick > 0) sStripe.set([(thin + thick) / 2, (thick - thin) / (thin + thick), Math.min(Math.max(shape.stripeTexture ?? 0, 0), 1), 0], i * 4)
      // Uneven bar widths ride in the stripes' spare slot (see streakAt).
      sStripe[i * 4 + 3] = Math.min(Math.max(shape.barVary ?? 0, 0), 0.95)
      sToneStart.set([shape.brightness ?? 0, shape.contrast ?? 0, shape.opacity ?? 1, shape.changeAt ?? 0], i * 4)
      sToneEnd.set(
        [
          shape.endBrightness ?? shape.brightness ?? 0,
          shape.endContrast ?? shape.contrast ?? 0,
          shape.endOpacity ?? shape.opacity ?? 1,
          shape.changeLength ?? 1,
        ],
        i * 4,
      )
      const featherAt = shape.featherAt === 'outside' ? 2 : shape.featherAt === 'centre' ? 1 : 0
      sFlags.set([clipped ? 1 : 0, clipped && shape.measure !== 'distance' ? 1 : 0, featherAt, shape.featherEdge === 'grain' ? 1 : 0], i * 4)
      if (i < 4) sUnder[i] = subjectUnder(shape, fx.masks)
      if (i < 4) {
        const f = subjectFadeIn(shape, fx.masks)
        sFadeIn[i] = f && f.amount > 0 ? f.reach : 0
        sFadeAmount[i] = f?.amount ?? 0
      }
      sEdge.set([shape.feather ?? 0, shape.pull ?? 0, shape.length, (shape.tipAngle ?? 0) * rad], i * 4)
      // Repeat's settings go in for a streak that repeats, or one only some of whose fixes do.
      if (shape.carry === 'repeat' || (shape.fixes ?? []).some((f) => f.carry === 'repeat')) {
        const length = Math.max(shape.repeatLength ?? 0.08, 0.002)
        // z: mirrored (1) and varied (2), together.
        sRepeat.set([1, length, (shape.repeatMirror ? 1 : 0) + (shape.repeatVary === false ? 0 : 2), shape.repeatScale ?? 1], i * 4)
        // Detail is what is finer than about a tenth of a copy, in the photo's own pixels.
        const blurPx = Math.max(2, length * measure.unit * 0.1)
        sRepeat2.set([shape.repeatDetail ?? 0.8, shape.repeatFrom ?? 0, Math.log2(blurPx), shape.repeatHold ?? 0.5], i * 4)
        // A share of the streak's distance to its point (streakVanish: 1 / converge).
        const k = Math.min(MAX_CONVERGE, Math.abs(shape.converge ?? 0))
        if (k > 1e-4 && shape.repeatVanish) sRepeat3.set([shape.repeatVanish / k, 0, 0, 0], i * 4)
      }
      // Drawn from a curve alone, the bars keep their width the whole way along it (never swept).
      const followed = follows(shape) ? pathFlow(shape.path!.map(toShort), shape.outline.map(toShort), shape.pathEase ?? 1, !shape.curveOnly, undefined, !shape.curveOnly && !!shape.fitOutline) : null
      if (followed) {
        followed.rows.forEach((versions, side) =>
          versions.forEach((row, level) =>
            row.forEach((p, k) =>
              sPaths.set([p.x, p.y, p.tx, p.ty], (((i * 2 + side) * PATH_LEVELS + level) * SWEPT_PATH_SAMPLES + k) * 4),
            ),
          ),
        )
        sPathReach.set(followed.reach, i * 8)
        // Narrowing to its outline: its table in the last version on the first side, never reached (narrowAt).
        if (followed.narrow) {
          sSweep.set([0, 0, -1, -1], i * 4)
          followed.narrow.w.forEach((w, k) => sPaths.set([w, 0, 0, 0], ((i * 2 * PATH_LEVELS + PATH_LEVELS - 1) * SWEPT_PATH_SAMPLES + k) * 4))
        }
        // How far the searches along a line look: along a winding path the
        // lines run further than the shape is across, and capped at that a
        // bar on the outside of a bend stopped short of the far side.
        const along = shape.outline.map((p) => streakCoords(toS(p), { x: 1, y: 0 }, followed).s)
        reach = Math.max(reach, Math.max(...along) - Math.min(...along) + 0.05)
      }
      sExtra.set([shape.band, shape.seed % 997, reach, mode], i * 4)
      // In perspective (no path): the lines run through a vanishing point.
      const flowDir = { x: Math.cos(a), y: Math.sin(a) }
      const vanish =
        shape.mode === 'mask' || followed ? null : streakVanish(shape.outline.map(toS), flowDir, shape.converge ?? 0, shape.radial ? Math.max(shape.band, 1e-3) : 0, shape.radialCentre && toS(shape.radialCentre))
      if (vanish) sVanish.set([vanish.x, vanish.y, vanish.r, vanish.g], i * 4)
      // Mirrored, about the line along the flow through its middle (streakMirrorAt).
      if (shape.mirror && shape.mode !== 'mask' && !shape.radial) {
        const t = streakCoords(toS(streakMirrorAt(shape)), flowDir, followed, vanish).t
        if (Number.isFinite(t)) sMirror.set([t, Math.min(Math.max(shape.mirrorVary ?? 0, 0), 1), 1, 0], i * 4)
      }
      // Radial Around: the edge circle's radius, in the sweep's spare slots (radial has no path).
      if (vanish && shape.radial && shape.radialAround) {
        const o = shape.outline.map(toS)
        const meanFrom = (pts: { x: number; y: number }[]) =>
          pts.reduce((sum, p) => sum + Math.hypot(p.x - vanish.x, p.y - vanish.y), 0) / Math.max(pts.length, 1)
        const radius = meanFrom(o)
        // With a Circle, the outline drawn is free: the rings stop at it.
        // How far the rings go: a set Reach past the edge; else, with a Circle, the outline drawn.
        const drawn = (shape.radialRadius ?? 0) > 0 ? meanFrom(fx.streaks.shapes[i].outline.map(toS)) : 0
        const outer = (shape.radialReach ?? 0) > 0 ? radius + shape.radialReach : drawn > radius ? drawn : 0
        sSweep.set([0, outer, radius, 1], i * 4)
      } else if (vanish && shape.radial && (shape.radialSpread ?? 360) < 360) {
        // Radial in a fan: half its spread (radians) in the sweep's spare z, round the flow's direction.
        sSweep.set([0, 0, ((Math.max(shape.radialSpread, 10) / 2) * Math.PI) / 180, 0], i * 4)
      }
      if (shape.mode === 'trail' && shape.ends && shape.ends.length >= 2) {
        const own = shape.outline.map((p) => streakCoords(toS(p), flowDir, followed, vanish))
        const t0 = Math.min(...own.map((c) => c.t))
        const t1 = Math.max(...own.map((c) => c.t))
        const line = shape.ends.map((p) => streakCoords(toS(p), flowDir, followed, vanish))
        // On a GPU with few uniforms, fewer samples across, read from the full table (fitToGpu).
        const n = this.hasFewUniforms() ? FEW.endSamples : END_SAMPLES
        const table = endTable(line, t0, t1)
        const samples = n === END_SAMPLES ? table : Array.from({ length: n }, (_, k) => {
          const x = (k * (END_SAMPLES - 1)) / (n - 1)
          const a = Math.floor(x)
          const b = Math.min(a + 1, END_SAMPLES - 1)
          return table[a] + (table[b] - table[a]) * (x - a)
        })
        sEndS.set(samples, i * n)
        // Across from t0 in steps; the shape's nearest along, for the search back to it.
        sEndInfo.set([t0, Math.max((t1 - t0) / (n - 1), 1e-6), Math.min(...own.map((c) => c.s)), 1], i * 4)
      }
      // The line table's extent: the shape's lines across (t) and along (s),
      // from its outline, which holds the extremes of both — but for the
      // nearest point to a vanishing point, which may be along a side.
      if (shape.mode !== 'mask' && (shape.skipMasked !== false || (shape.fixes?.length ?? 0) > 0 || lined)) {
        const dir = flowDir
        const st = shape.outline.map((p) => streakCoords(toS(p), dir, followed, vanish))
        const t0 = Math.min(...st.map((c) => c.t))
        const t1 = Math.max(...st.map((c) => c.t))
        // A fill skipping masked colours looks back past them (STREAK_MARCH).
        let s0 = Math.min(...st.map((c) => c.s)) - 0.01 - (shape.mode !== 'trail' && shape.skipMasked !== false ? STREAK_MARCH : 0)
        let s1 = Math.max(...st.map((c) => c.s)) + 0.01
        if (vanish) {
          const pts = shape.outline.map(toS)
          let near = Infinity
          pts.forEach((p, k) => {
            const q = pts[(k + 1) % pts.length]
            const ex = q.x - p.x
            const ey = q.y - p.y
            const f = Math.max(0, Math.min(1, ((vanish.x - p.x) * ex + (vanish.y - p.y) * ey) / Math.max(ex * ex + ey * ey, 1e-12)))
            near = Math.min(near, Math.hypot(p.x + ex * f - vanish.x, p.y + ey * f - vanish.y))
          })
          // Toward the point s is minus the distance: the near side is its top end.
          if (vanish.g > 0) s0 = Math.min(s0, near - 0.01)
          else s1 = Math.max(s1, -near + 0.01)
        }
        // The colour line's own reach along, so every place it reads is in the table's range.
        const lineST = lined ? shape.colourLine!.map((p) => streakCoords(toS(p), dir, followed, vanish)) : []
        for (const c of lineST) {
          s0 = Math.min(s0, c.s - 0.01)
          s1 = Math.max(s1, c.s + 0.01)
        }
        const count = Math.min(LINE_TABLE_WIDTH, Math.max(1, Math.ceil(((t1 - t0) / shape.band) * 4)))
        lInfo.set([t0, Math.max((t1 - t0) / count, 1e-6), count, s0], i * 4)
        lSpan[i] = s1 - s0
        if (lined) {
          sRepeat3[i * 4 + 1] = 1
          const lum = this.lumOn(req.base, req.baseSize)
          const at = photoFrame(req.baseSize, req.params.border)
          colourRows.set(
            i,
            colourLineRow(shape.colourLine!, (p) => streakCoords(toS(p), dir, followed, vanish), t0, Math.max((t1 - t0) / count, 1e-6), count, s0, s1 - s0, (p) =>
              lum((frame.x + p.x * frame.width - at.x) / req.baseSize.width, (frame.y + p.y * frame.height - at.y) / req.baseSize.height),
            ),
          )
        }
      }
      // Colour fixes: each span's ends placed across the flow, and the
      // stretches beside it a borrowing span takes its colours from.
      if (shape.mode !== 'mask')
        for (const fix of shape.fixes ?? []) {
          if (fixCount >= MAX_STREAK_FIXES) break
          const dir = { x: Math.cos(a), y: Math.sin(a) }
          const ta = streakCoords(toS(fix.a), dir, followed, vanish).t
          const tb = streakCoords(toS(fix.b), dir, followed, vanish).t
          const lo = Math.min(ta, tb)
          const hi = Math.max(ta, tb)
          fTone.set([fix.brightness, fix.contrast, fix.opacity, fix.feather], fixCount * 4)
          const before = fix.side !== 'after'
          const after = fix.side !== 'before'
          const n = fix.mode === 'colours' ? Math.min(fix.colours.length, MAX_FIX_COLOURS) : 0
          fSpan.set([i, lo, hi, fix.mode === 'colours' ? 1 : fix.mode === 'keep' ? 2 : 0], fixCount * 4)
          // Where it copies from (streakLean.ts, leanStretch): a part picked
          // on the photo, its lines from one side to the other (w 2), or
          // beside it, mirrored across its sides (z before, w after).
          if (fix.source) {
            const sa = streakCoords(toS(fix.source.a), dir, followed, vanish).t
            const sb = streakCoords(toS(fix.source.b), dir, followed, vanish).t
            fFrom.set([sa, sb, 0, 2], fixCount * 4)
          } else fFrom.set([0, 0, before ? 1 : 0, after ? 1 : 0], fixCount * 4)
          fInfo.set([(((fix.seed * 2654435761) >>> 0) / 4294967296) % 1, fix.variation, n, (fix.masked ? 1 : 0) + (fix.carry === 'repeat' ? 2 : fix.carry === 'colour' ? 4 : 0)], fixCount * 4)
          // Darkest first: the source's light and dark pick among them in order.
          const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
          ;[...fix.colours.slice(0, n)].sort((p, q) => lum(p) - lum(q)).forEach((c, k) => fColours.set(c, (fixCount * MAX_FIX_COLOURS + k) * 3))
          fixCount++
        }
      sPathInfo.set([followed?.sweep ? 1 : 0, followed ? followed.rows[0][0].length : 0, followed?.ds ?? 0, (shape.tipRange ?? 0) * rad], i * 4)
      if (followed?.sweep) sSweep.set([followed.sweep.x, followed.sweep.y, 0, 0], i * 4)
      // The lines the crossing table covers: the shape's layer and the frame,
      // and a margin, in the streak's own (s, t).
      if (shape.mode !== 'mask' && !(shape.radial && shape.radialAround)) {
        const r = sShapes.rects.slice(i * 4, i * 4 + 4)
        const x0 = Math.min(r[0], f0.x)
        const y0 = Math.min(r[1], f0.y)
        const x1 = Math.max(r[0] + r[2], f1.x)
        const y1 = Math.max(r[1] + r[3], f1.y)
        const mx = (x1 - x0) * 0.25
        const my = (y1 - y0) * 0.25
        let s0 = Infinity
        let s1 = -Infinity
        let t0 = Infinity
        let t1 = -Infinity
        const N = 24
        for (let a = 0; a <= N; a++)
          for (let b = 0; b <= N; b++) {
            const q = { x: x0 - mx + ((x1 - x0 + 2 * mx) * a) / N, y: y0 - my + ((y1 - y0 + 2 * my) * b) / N }
            const st = streakCoords(unbend(q, lens), flowDir, followed, vanish)
            if (!Number.isFinite(st.s) || !Number.isFinite(st.t)) continue
            s0 = Math.min(s0, st.s)
            s1 = Math.max(s1, st.s)
            t0 = Math.min(t0, st.t)
            t1 = Math.max(t1, st.t)
          }
        if (s1 > s0 && t1 > t0) sCross.set([s0, s1, t0, t1], i * 4)
      }
    })
    this.uploadPaths(sPaths)
    gl.uniform4fv(u.uCrossRange, sCross)
    gl.activeTexture(gl.TEXTURE10)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.streakLayers.texture)
    gl.uniform4fv(u.uStreakRect, sShapes.rects)
    gl.uniform4fv(u.uStreakPathReach, sPathReach)
    gl.uniform4fv(u.uStreakSweep, sSweep)
    gl.uniform4fv(u.uStreakInfo, sInfo)
    gl.uniform4fv(u.uStreakExtra, sExtra)
    gl.uniform4fv(u.uStreakEnds, sEnds)
    gl.uniform4fv(u.uStreakEdge, sEdge)
    gl.uniform4fv(u.uStreakPathInfo, sPathInfo)
    gl.uniform4fv(u.uStreakVanish, sVanish)
    gl.uniform4fv(u.uStreakEndS, sEndS)
    gl.uniform4fv(u.uStreakEndInfo, sEndInfo)
    gl.uniform4fv(u.uStreakFlags, sFlags)
    gl.uniform4fv(u.uStreakUnder, sUnder)
    gl.uniform4fv(u.uStreakFadeIn, sFadeIn)
    gl.uniform4fv(u.uStreakFadeAmount, sFadeAmount)
    gl.uniform4fv(u.uStreakRepeat, sRepeat)
    gl.uniform4fv(u.uStreakBend, sBend)
    gl.uniform4fv(u.uStreakRepeat2, sRepeat2)
    gl.uniform4fv(u.uStreakRepeat3, sRepeat3)
    gl.uniform1fv(u.uStreakEndSoft, sEndSoft)
    gl.uniform4fv(u.uStreakStripe, sStripe)
    gl.uniform4fv(u.uStreakMirror, sMirror)
    gl.uniform4fv(u.uStreakToneStart, sToneStart)
    gl.uniform4fv(u.uStreakToneEnd, sToneEnd)
    gl.uniform1i(u.uStreakCount, streaks.length)
    gl.uniform4fv(u.uFixSpan, fSpan)
    gl.uniform4fv(u.uFixFrom, fFrom)
    gl.uniform4fv(u.uFixInfo, fInfo)
    gl.uniform3fv(u.uFixColours, fColours)
    gl.uniform1i(u.uFixCount, fixCount)
    gl.uniform4fv(u.uFixTone, fTone)
    gl.uniform1i(u.uLinePass, 0)

    // Masks: their own layers, how each is softened and keyed, and for each
    // section which masks it uses (a bit per mask) and how.
    // A mask switched off is kept but used by nothing: a section or streak
    // that only used it goes back to the whole photo.
    // Repeat's copies stay in front of the streaks: what each repeat's copies
    // cover, its piece's mask drawn at each copy, is one more mask the streaks
    // keep off (copiesInFront), after yours. Not a repeat whose copies a
    // streak comes off (StreakShape.copiesOf): those are streaked on purpose.
    const ownMasks = (fx.masks ?? []).slice(0, this.maskLimit()).map((m) => withOutline(m, frame))
    const copyMasks = this.copiesInFront(fx, ownMasks, streaks).slice(0, Math.max(0, this.maskLimit() - ownMasks.length))
    // Recolour's parts that are a repeat's copies, shown as picked or kept as shot: their piece's mask at
    // those copies, kept out of Colour and Black & white as its parts in the photo are. After the rest.
    const partCopyMasks = recolourCopyMasks(fx.recolour, fx.repeat?.items ?? [], ownMasks, this.repeatPlaced?.placed).slice(
      0,
      Math.max(0, this.maskLimit() - ownMasks.length - copyMasks.length),
    )
    // Repeats whose copies keep the Glow off (RepeatParams.glowOff): their piece's mask at each copy, kept out of Glow.
    const glowMasks = this.copiesOffGlow(req.params, ownMasks).slice(0, Math.max(0, this.maskLimit() - ownMasks.length - copyMasks.length - partCopyMasks.length))
    // Lights whose subject a repeat copied: their mask with the copies in it, after the rest.
    const streaksDrawn = (this.renderStreaks || this.leanOn) && streaks.length > 0 && fx.streaks.amount > 0
    const litCopies = this.lightsOnCopies(fx, ownMasks, streaksDrawn).slice(
      0,
      Math.max(0, this.maskLimit() - ownMasks.length - copyMasks.length - partCopyMasks.length - glowMasks.length),
    )
    const masks = [...ownMasks, ...copyMasks.map((c) => c.mask), ...partCopyMasks.map((c) => c.mask), ...glowMasks.map((c) => c.mask), ...litCopies.map((c) => c.mask)]
    // The mask light i is shaped by: its own, or its own with the copies (litCopies).
    const lightMask = (i: number, id: string) => litCopies.find((c) => c.spot === i)?.mask.id ?? id
    const live = (id: string) => masks.some((m) => m.id === id && maskOn(m))
    // Recolour's parts kept as shot are kept out of Colour and Black & white too (withAsShot).
    const partCopyIds = partCopyMasks.map((c) => c.mask.id)
    // How much each of those parts is kept out (RecolourItem.graded): its mask's strength there (uMaskKey.w).
    const keptOutBy = new Map([...recolourKeptOut(fx), ...partCopyMasks.map((c) => [c.mask.id, c.strength] as const)])
    const sectionUse = MASK_SECTIONS.map((section) => withCopiesOffGlow(section, withCopiesInFront(section, withAsShot(section, fx.maskUse?.[section], fx, partCopyIds), copyMasks), glowMasks))
    const cleanOwn = streakCleanMasks(streaks, masks)
    const streakUse = streaks.map((sh) =>
      sh.maskMode && sh.maskMode !== 'off' ? masks.reduce((bits, m, i) => ((sh.maskIds ?? []).includes(m.id) && maskOn(m) ? bits | (1 << i) : bits), 0) : 0,
    )
    // Lights (LeakSpot.mask) are shaped by masks too.
    const lightsUse =
      req.params.modules.leaks !== false && fx.leaks.amount > 0 && fx.leaks.spots.some((s) => (s.mask && live(s.mask)) || (s.hold?.mask && live(s.hold.mask)))
    // A streak's Repeat kept to part of the subject by a mask: which mask, per streak (-1 none).
    // -2: the streak carries its colour, and only some of its fixes repeat.
    const repeatOn = streaks.map((sh) =>
      sh.carry !== 'repeat'
        ? (sh.fixes ?? []).some((f) => f.carry === 'repeat')
          ? -2
          : -1
        : sh.repeatMask && live(sh.repeatMask)
          ? masks.findIndex((m) => m.id === sh.repeatMask)
          : -1,
    )
    // A mask shown on the photo (RenderRequest.showMask) needs the masks too.
    // A light's subject as the light takes it (LIGHT_COPIES_ID + its place among the lights): with what is joined to it, or its own mask when nothing is.
    const showId = req.showMask?.id
    const ownOfLight = showId?.startsWith(LIGHT_COPIES_ID) ? fx.leaks.spots[Number(showId.slice(LIGHT_COPIES_ID.length))]?.mask : undefined
    const shownMask = showId
      ? Math.max(
          masks.findIndex((m) => m.id === showId && maskOn(m)),
          ownOfLight && !masks.some((m) => m.id === showId) ? masks.findIndex((m) => m.id === ownOfLight && maskOn(m)) : -1,
        )
      : -1
    const anyUsed =
      sectionUse.some((u) => u && u.ids.some(live)) || streakUse.some((bits) => bits !== 0) || lightsUse || repeatOn.some((k) => k >= 0) || shownMask >= 0
    // Under a collage, keyed masks keep the photo's own key (LayerShape.keyOn).
    const underCollage = collageLayers(req.imageSeed, fx.collage).length > 0
    // Trail subjects feathered Outside: held hard (subjectFadeIn).
    const fadedIn = new Set(fx.streaks.enabled ? fx.streaks.shapes.slice(0, 4).flatMap((sh) => subjectFadeIn(sh, fx.masks)?.mask ?? []) : [])
    // Recolour's parts: matched at their edge to the photo as shot (LayerShape.asShot).
    const recolourParts = new Set((fx.recolour?.items ?? []).map((it) => it.source).filter((id): id is string => !!id))
    // Leak shapes ride in the same layers, after the masks: each a distance
    // field of its outline (LayerShape.sdf), read once per pixel however many
    // points it has.
    const leakShapeSpots = fx.leaks.amount > 0
      ? fx.leaks.spots.slice(0, MAX_LEAK_SPOTS).flatMap((s, i) => (!s.mask && s.outline && s.outline.length >= MIN_OUTLINE_POINTS ? [i] : []))
      : []
    const leakBase = anyUsed ? masks.length : 0
    // Lights with an even glow (LightShape.even): each a field of how far from its subject, after the leak shapes.
    const glowSpots = anyUsed && fx.leaks.amount > 0
      ? fx.leaks.spots.slice(0, MAX_LEAK_SPOTS).flatMap((s, i) => {
          const m = s.mask && (s.glow ?? 0) > 0 && (s.even ?? 0) > 0 ? masks.findIndex((mk) => mk.id === lightMask(i, s.mask!) && maskOn(mk)) : -1
          return m >= 0 ? [{ spot: i, mask: m }] : []
        })
      : []
    const glowBase = leakBase + leakShapeSpots.length
    const printShort = Math.min(print.width, print.height)
    const mLayers = this.buildLayers(
      this.maskLayers,
      [
        ...(anyUsed
          ? masks.map((m) => ({
              outline: m.outline,
              // Keyed at the edge: the ramp spans the band the key works in. A trail's subject feathered
              // Outside is held hard, its streak eased in along its bars instead (subjectFadeIn).
              feather: edgeKeyed(m) ? m.keyBand ?? KEY_BAND : fadedIn.has(m.id) ? 0 : m.feather,
              ...(m.raster && maskKind(m) === 'subject' ? { raster: m.raster } : {}),
              ...(underCollage && m.key && m.key !== 'off' ? { keyOn: m.keyOn ?? 'brightness', ...(m.keyOn !== 'brightness' && m.keyColour ? { keyColour: m.keyColour } : {}) } : {}),
              ...(edgeKeyed(m) && !underCollage ? { colourKey: true, ...(recolourParts.has(m.id) ? { asShot: true } : {}) } : {}),
              // What a repeat's copies cover: its piece's mask at each copy, not where the piece is.
              ...(() => {
                const c = copyMasks.find((x) => x.mask === m)
                const at = c && this.layerCopiesOf(c.repeat, measure)
                return at ? { copies: at.copies, skipSelf: true } : null
              })(),
              // A Recolour part's copies: its piece's mask at those copies (and the original's place if it takes it).
              ...(() => {
                const c = partCopyMasks.find((x) => x.mask === m)
                const at = c && this.layerCopiesOf(c.repeat, measure, c.copies)
                return c && at ? { copies: at.copies, skipSelf: c.skipSelf } : null
              })(),
              // A repeat's copies kept out of the Glow: its piece's mask at each copy.
              ...(() => {
                const c = glowMasks.find((x) => x.mask === m)
                const at = c && this.layerCopiesOf(c.repeat, measure)
                return at ? { copies: at.copies, skipSelf: true } : null
              })(),
              // A light's subject that a repeat copied: the part of it in each piece, at that piece's copies.
              ...(() => {
                const c = litCopies.find((x) => x.mask === m)
                const clippedCopies = c?.groups.flatMap((g) => {
                  const at = this.layerCopiesOf(g.repeat, measure)
                  return at?.copies?.length ? [{ clip: g.clip, copies: at.copies }] : []
                })
                const withLayers = c?.pieces.flatMap(({ repeat, piece }) => {
                  const at = this.layerCopiesOf(repeat, measure)
                  const layer = masks.indexOf(piece)
                  return at && layer >= 0 ? [{ layer, outline: piece.outline, copies: at.copies ?? [], skipSelf: !!at.skipSelf }] : []
                })
                return {
                  ...(clippedCopies?.length ? { clippedCopies } : {}),
                  ...(withLayers?.length ? { withLayers } : {}),
                  ...(c?.bars ? { boxAll: true as const } : {}),
                  ...(c ? { solid: { fill: c.fill / (measure.unit / Math.min(print.width, print.height)) } } : {}),
                }
              })(),
              // A streak's subject, when the streak comes off a repeat's copies: in front of them too.
              ...(() => {
                const sh = streaks.find((x) => x.copiesOf && x.subject?.mask === m.id)
                return sh ? this.layerCopiesOf(sh.copiesOf, measure) : null
              })(),
            }))
          : []),
        ...leakShapeSpots.map((i) => ({
          outline: isRounded(fx.leaks.spots[i]) ? roundedOutline(fx.leaks.spots[i].outline!, print) : fx.leaks.spots[i].outline!,
          // Room past the outline for the leak's own falloff.
          feather: (0.3 * printShort) / measure.unit,
          sdf: { frame: { x: 0, y: 0, width: print.width, height: print.height }, scale: measure.unit / printShort },
        })),
        ...glowSpots.map(({ spot, mask }) => {
          const reach = fx.leaks.spots[spot].glow!
          // Over its subject's box with room for the whole reach round it (layerBox pads by 1.5 × feather).
          // With its subject's repeated copies, the box round them too.
          const lit = litCopies.find((c) => c.spot === spot)
          const copies = lit?.groups.flatMap((g) => this.layerCopiesOf(g.repeat, measure)?.copies ?? [])
          return {
            outline: masks[mask].outline,
            feather: reach / 1.4,
            ...(copies?.length ? { copies } : {}),
            // Round the streaks' bars too: anywhere on the photo.
            ...(lit?.bars || lit?.pieces.length ? { boxAll: true as const } : {}),
            glowFrom: { layer: mask, reach, tail: !!fx.leaks.spots[spot].glowTail },
          }
        }),
      ],
      measure,
      fx.shapeSpace === 'print' ? { x: 0, y: 0, ...print } : photoFrame(req.baseSize, req.params.border),
      underCollage ? { image: req.base, size: req.baseSize, frame: photoFrame(req.baseSize, req.params.border) } : undefined,
      { image: recoloured, size: req.baseSize, frame: photoFrame(req.baseSize, req.params.border) },
      { image: input.base, size: req.baseSize, frame: photoFrame(req.baseSize, req.params.border) },
    )
    const mFlags = new Float32Array(MAX_MASKS * 4)
    const mKey = new Float32Array(MAX_MASKS * 4)
    const mGrow = new Float32Array(MAX_MASKS)
    const mShape = new Float32Array(MAX_MASKS * 4)
    const mShape2 = new Float32Array(MAX_MASKS * 4)
    masks.forEach((m, i) => {
      mGrow[i] = m.grow ?? 0
      mFlags.set(
        [
          m.featherAt === 'outside' ? 2 : m.featherAt === 'centre' ? 1 : 0,
          m.keyOn === 'blue' ? 1 : m.keyOn === 'colour' ? 2 : m.keyOn === 'around' ? 3 : 0,
          m.key === 'darker' ? 1 : m.key === 'lighter' ? 2 : 0,
          m.key === 'off' ? 0 : (m.cleanEdges ?? 1),
        ],
        i * 4,
      )
      const keyPack = m.keyOn === 'colour' ? packKeyColour(m.keyColour) : m.keyOn === 'blue' && m.keyColour ? packKeyColour(channelWeights(m.keyColour)) : 0
      // w: how much it counts where a module keeps off it (a Recolour part partly graded); 1 every other mask.
      mKey.set([m.keyLevel, Math.max(m.keySoftness, 0.002), keyPack, keptOutBy.get(m.id) ?? 1], i * 4)
      // A radial or gradient mask, in shape units, worked out exactly (maskCover).
      const kind = maskKind(m)
      // y: keyed at the edge; z: a selection, with painting in its layer's red;
      // w: keyed at the edge by colour, the key worked out in its layer's blue.
      // A light's mask with the streaks' bars in it reads its red as a selection's painting does: the bars painted in (withStreakBars).
      const barred = litCopies.some((c) => c.mask === m)
      if (kind === 'outline' || kind === 'subject') mShape.set([0, edgeKeyed(m) ? 1 : 0, kind === 'subject' || barred ? 1 : 0, edgeKeyed(m) && !underCollage ? 1 : 0], i * 4)
      const at = (x: number, y: number) => [(frame.x + x * frame.width - measure.x) / measure.unit, (frame.y + y * frame.height - measure.y) / measure.unit]
      if (kind === 'radial') {
        const r = m.radial!
        const [cx, cy] = at(r.x, r.y)
        const k = Math.min(frame.width, frame.height) / measure.unit
        mShape.set([1, cx, cy, (r.angle * Math.PI) / 180], i * 4)
        mShape2.set([r.rx * k, r.ry * k, r.soft, 0], i * 4)
      } else if (kind === 'gradient') {
        const g = m.gradient!
        mShape.set([2, ...at(g.x0, g.y0), 0], i * 4)
        mShape2.set([...at(g.x1, g.y1), 0, 0], i * 4)
      }
    })
    const sectionMask = new Int32Array(MASK_SECTIONS.length * 2)
    sectionUse.forEach((u, k) => {
      if (!u || !anyUsed) return
      let bits = 0
      masks.forEach((m, i) => {
        if (u.ids.includes(m.id) && maskOn(m)) bits |= 1 << i
      })
      sectionMask.set([bits, bits ? (u.mode === 'only' ? 2 : 1) : 0], k * 2)
    })
    gl.activeTexture(gl.TEXTURE11)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.maskLayers.texture)
    gl.uniform4fv(u.uMaskRect, mLayers.rects.subarray(0, MAX_MASKS * 4))
    gl.uniform4fv(u.uMaskFlags, mFlags)
    gl.uniform4fv(u.uMaskKey, mKey)
    gl.uniform1fv(u.uMaskGrow, mGrow)
    gl.uniform4fv(u.uMaskShape, mShape)
    gl.uniform4fv(u.uMaskShape2, mShape2)
    gl.uniform1i(u.uMaskCount, anyUsed ? masks.length : 0)
    gl.uniform2f(u.uShowMask, shownMask, req.showMask?.view === 'matte' ? 2 : req.showMask?.view === 'green' ? 1 : 0)
    const sRepeatMask = new Float32Array(MAX_STREAKS).fill(-1)
    repeatOn.forEach((k, i) => i < MAX_STREAKS && (sRepeatMask[i] = k))
    gl.uniform1fv(u.uStreakRepeatMask, sRepeatMask)
    gl.uniform2iv(u.uSectionMask, sectionMask)
    // Each streak's own masks and key.
    const sMask = new Int32Array(MAX_STREAKS * 2)
    const sKey = new Float32Array(MAX_STREAKS * 4)
    const sLights = new Float32Array(MAX_STREAKS)
    streaks.forEach((sh, i) => {
      if (i < MAX_STREAKS) sLights[i] = sh.lightsThrough ?? 0
      if (i >= MAX_STREAKS) return
      // Kept off them (1), or only on them (2). Kept off them with some cleaning their edges
      // (streakCleanMasks): 3 + 4 × those masks' bits, so they are kept apart, as the section's are.
      const cleanBits = sh.maskMode === 'only' ? 0 : masks.reduce((bits, m, b) => ((streakUse[i] >> b) & 1 && cleanOwn.has(m.id) ? bits | (1 << b) : bits), 0)
      if (streakUse[i]) sMask.set([streakUse[i], sh.maskMode === 'only' ? 2 : cleanBits ? 3 + 4 * cleanBits : 1], i * 2)
      if (sh.key && sh.key !== 'off')
        sKey.set([sh.key === 'darker' ? 1 : 2, sh.keyOn === 'blue' ? 1 : 0, sh.keyLevel ?? 0.5, Math.max(sh.keySoftness ?? 0.08, 0.002)], i * 4)
    })
    gl.uniform2iv(u.uStreakMask, sMask)
    gl.uniform4fv(u.uStreakKey, sKey)
    gl.uniform1fv(u.uStreakLights, sLights)
    gl.uniform1i(u.uStreakKeyed, sKey.some((v, k) => k % 4 === 0 && v > 0) || sLights.some((v) => v > 0) ? 1 : 0)
    {
      const shortPx = Math.min(req.baseSize.width, req.baseSize.height)
      gl.uniform1f(u.uPrism, streaks.length ? (fx.streaks.prism ?? 0) * shortPx : 0)
      const turn = ((fx.streaks.prismAngle ?? 0) * Math.PI) / 180
      gl.uniform2f(u.uPrismTurn, Math.cos(turn), Math.sin(turn))
      const glass = fx.glass ?? DEFAULT_GLASS
      const a = (glass.angle * Math.PI) / 180
      gl.uniform4f(u.uGlass, glassAmount(glass), glass.kind === 'facets' ? 1 : glass.kind === 'ripple' ? 2 : 0, glass.width * shortPx, glass.dispersion)
      // Out of focus: blurred by about this share of the photo's short side, as mip levels.
      const blurPx = (glass.soft ?? 0) * 0.016 * shortPx
      gl.uniform4f(u.uGlassAxis, Math.cos(a), Math.sin(a), glass.edges, blurPx > 1 ? Math.log2(blurPx) : 0)
      // A pane: in the frame's shares (as the Kaleidoscope's centre), in print px.
      if (glass.panel) {
        const f = shapeFrame(req.baseSize, req.params)
        const unit = Math.min(f.width, f.height)
        gl.uniform4f(u.uGlassPanel, f.x + glass.panel.x * f.width, f.y + glass.panel.y * f.height, (glass.panel.w * unit) / 2, (glass.panel.h * unit) / 2)
      } else gl.uniform4f(u.uGlassPanel, 0, 0, 0, 0)
    }
    // The lens's distortion, here rather than in the develop pass, so all
    // that is on the photo (streaks, masks, lights, copies) bends with it.
    gl.uniform1f(u.uLensK, lensOn(fx.lens) ? fx.lens.distortion * LENS_K : 0)
    gl.uniform1f(u.uStreakAmount, streaks.length ? fx.streaks.amount : 0)
    // The line table is only wanted where something holds the streaks back:
    // a streak mask, or a mask the streaks section keeps off.
    const holds = streaks.some((sh) => sh.mode === 'mask') || (sectionMask[5 * 2] !== 0 && sectionMask[5 * 2 + 1] === 1)
    this.leanHolds = holds
    // Fixes read their sources from the table too.
    streaks.forEach((sh, i) => {
      // (So does a colour line: its rows are where its bars read.)
      if (!holds && !(sh.mode !== 'mask' && (sh.fixes?.length ?? 0) > 0) && !colourRows.has(i)) lInfo.fill(0, i * 4, i * 4 + 4)
    })
    gl.uniform4fv(u.uLineInfo, lInfo)
    gl.uniform1fv(u.uLineSpan, lSpan)
    gl.uniform1f(u.uPixelate, blockSize(fx))
    gl.uniform1f(u.uPixelKeep, keepLinesOf(fx))
    const pal = fx.palette
    // By brightness reads the palette darkest first.
    const byLight = pal.match === 'brightness'
    const listed = pal.amount > 0 ? paletteColours(pal, photoColours).slice(0, MAX_PALETTE) : []
    const colours = byLight ? [...listed].sort((a, b) => paletteLuma(a) - paletteLuma(b)) : listed
    const paletteData = new Float32Array(MAX_PALETTE * 3)
    colours.slice(0, MAX_PALETTE).forEach((c, i) => paletteData.set(c, i * 3))
    gl.uniform3fv(u.uPalette, paletteData)
    gl.uniform1i(u.uPaletteCount, Math.min(MAX_PALETTE, colours.length))
    gl.uniform1f(u.uPaletteAmount, pal.amount)
    gl.uniform1f(u.uPaletteDither, pal.legacyDither ?? 0)
    gl.uniform1i(u.uPaletteMatch, byLight ? 1 : 0)
    gl.uniform1f(u.uPaletteSpacing, paletteSpacing(colours))
    // The dither reads the grain as unit noise: divide by the plate's
    // contrast after normalisation, so Spread means the same on any grain.
    const effectiveSd = normalise === 'match' ? REFERENCE_PLATE_SD : plateSd
    gl.uniform1f(u.uDitherNoise, 1 / Math.max(effectiveSd, 0.01))
    const stock = stockById(fx.stock.id)
    gl.uniform1f(u.uStockStrength, stock.id === 'none' ? 0 : fx.stock.strength)
    gl.uniform1f(u.uStreakUngraded, fx.streaks.enabled && fx.streaks.graded === false ? 1 : 0)
    gl.uniform4fv(u.uHueMoves, packHueMoves(stock))
    gl.uniform1i(u.uHueMoveCount, Math.min(MAX_HUE_MOVES, stock.moves.length))
    gl.uniform3f(u.uStockLift, ...stock.lift)
    gl.uniform3f(u.uStockGain, ...stock.gain)
    gl.uniform1f(u.uStockSat, stock.saturation)
    gl.uniform1f(u.uStockContrast, stock.contrast)
    gl.uniform1f(u.uStockKeepTone, fx.stock.keepTone)
    const leaks = fx.leaks
    const spots = leaks.spots.slice(0, this.hasFewUniforms() ? FEW.leaks : MAX_LEAK_SPOTS)
    const shortSide = Math.min(print.width, print.height)
    const geo = new Float32Array(MAX_LEAK_SPOTS * 4)
    const axis = new Float32Array(MAX_LEAK_SPOTS * 4)
    const tints = new Float32Array(MAX_LEAK_SPOTS * 3)
    const pathInfo = new Float32Array(MAX_LEAK_SPOTS * 2)
    const leakRects = new Float32Array(MAX_LEAK_SPOTS * 4)
    // A shape's lighting: falloff, direction it comes from (radians), key
    // (0 off; 1 + level darker; -(1 + level) lighter; blue measured: +4 / -4
    // more), key softness.
    const leakLight = new Float32Array(MAX_LEAK_SPOTS * 4)
    const pathPoints = new Float32Array(PATH_SAMPLES * 2)
    const outlineCount = spots.filter((s) => !s.mask && s.outline && s.outline.length >= MIN_OUTLINE_POINTS).length
    let used = 0
    spots.forEach((spot, i) => {
      tints.set(tintOf((spot.colour ?? leaks.colour).colour), i * 3)
      const a = (spot.angle * Math.PI) / 180
      if (spot.mask) {
        // A light: its mask's layer (x), marked by a count of -1; how much it
        // falls off, toward the side away from where it comes from. A mask
        // that is gone lights nothing.
        const m = masks.findIndex((mk) => mk.id === lightMask(i, spot.mask!) && maskOn(mk))
        pathInfo.set([Math.max(m, 0), -1], i * 2)
        // y: a glow round the mask, how far it reaches; 0 lights the mask itself.
        // z: Lighting's light softened (LightShape.soft), in shape units.
        // w: how much darker what the mask covers is made (LeakSpot.shade), with a glow.
        geo.set([spot.falloff ?? 0, spot.glow ?? 0, spot.lightMode ? Math.max(spot.edge ?? 0, 0) : 0, spot.glow ? Math.min(Math.max(spot.shade ?? 0, 0), 1) : 0], i * 4)
        axis.set([Math.cos(a), Math.sin(a), m < 0 ? 0 : spot.strength, leakCode(spot)], i * 4)
        // x: its glow falls off quickly into a long tail (LeakSpot.glowTail), not evenly.
        // y: how even it is (LeakSpot.even), z: its glow field's layer (-1 none), its box in uLeakRect.
        const field = glowSpots.findIndex((g) => g.spot === i)
        leakLight.set([spot.glow && spot.glowTail ? 1 : 0, field >= 0 ? spot.even ?? 0 : 0, field >= 0 ? glowBase + field : -1, 0], i * 4)
        if (field >= 0) leakRects.set(mLayers.rects.subarray((glowBase + field) * 4, (glowBase + field) * 4 + 4), i * 4)
        return
      }
      const layerAt = leakShapeSpots.indexOf(i)
      if (layerAt >= 0) {
        // Its layer (a distance field, see LayerShape.sdf), marked by a count of -2.
        const layer = leakBase + layerAt
        const pts = (isRounded(spot) ? roundedOutline(spot.outline!, print) : spot.outline!).map((p) => ({ x: (p.x * print.width) / shortSide, y: (p.y * print.height) / shortSide }))
        const { axis: dir } = shapeMetrics(pts)
        const depth = this.maskLayers.deepest?.[layer] ?? 0.05
        pathInfo.set([layer, -2], i * 2)
        const lvl = spot.keyLevel ?? 0.4
        const blue = spot.keyOn === 'blue' ? 4 : 0
        const keyCode = spot.key === 'darker' ? 1 + lvl + blue : spot.key === 'lighter' ? -(1 + lvl + blue) : 0
        leakLight.set([spot.falloff ?? 0, (spot.angle * Math.PI) / 180, keyCode, Math.max(spot.keySoftness ?? 0.08, 0.002)], i * 4)
        leakRects.set(mLayers.rects.subarray(layer * 4, layer * 4 + 4), i * 4)
        geo.set([depth, (spot.seed ?? i * 7.3) % 997, spot.texture ?? 1, spot.edge ?? 0.03], i * 4)
        axis.set([dir[0], dir[1], spot.strength, leakCode(spot)], i * 4)
        return
      }
      if (spot.outline && spot.outline.length >= MIN_OUTLINE_POINTS) {
        // Sampled in short-side units, where distances are isotropic.
        const control = spot.outline.map((p) => ({
          x: (p.x * print.width) / shortSide,
          y: (p.y * print.height) / shortSide,
        }))
        const samples = sampleOutline(control, samplesPerSpan(control.length, outlineCount)).slice(
          0,
          (this.hasFewUniforms() ? FEW.leakPath : PATH_SAMPLES) - used,
        )
        samples.forEach((p, k) => pathPoints.set([p.x, p.y], (used + k) * 2))
        pathInfo.set([used, samples.length], i * 2)
        used += samples.length
        const { depth, axis: dir } = shapeMetrics(samples)
        // z, w: its breakup and soft edge (LeakSpot.texture, edge).
        geo.set([depth, (spot.seed ?? i * 7.3) % 997, spot.texture ?? 1, spot.edge ?? 0.03], i * 4)
        axis.set([dir[0], dir[1], spot.strength, leakCode(spot)], i * 4)
        return
      }
      geo.set([(spot.x * print.width) / shortSide, (spot.y * print.height) / shortSide, spot.size, spot.stretch], i * 4)
      axis.set([Math.cos(a), Math.sin(a), spot.strength, leakCode(spot)], i * 4)
    })
    gl.uniform1f(u.uLeak, spots.length ? leaks.amount : 0)
    gl.uniform1i(u.uLeakCount, spots.length)
    gl.uniform1f(u.uLeakSeed, leaks.seed % 983)
    gl.uniform4fv(u.uLeakGeo, geo)
    gl.uniform4fv(u.uLeakAxis, axis)
    gl.uniform3fv(u.uLeakTint, tints)
    // A light's mask and whether it is behind the streaks (LeakSpot.hold).
    const lightHolds = new Float32Array(MAX_LEAK_SPOTS * 4)
    spots.forEach((spot, i) => {
      const mi = spot.hold?.mask ? (fx.masks ?? []).slice(0, this.maskLimit()).findIndex((m) => m.id === spot.hold!.mask && maskOn(m)) : -1
      lightHolds.set([mi, spot.hold?.behindStreaks ? 1 : 0, spot.hold?.inside ? 1 : 0, 0], i * 4)
    })
    gl.uniform4fv(u.uLeakHold, lightHolds)
    gl.uniform1i(u.uLightBehind, lightBehind(spots) ? 1 : 0)
    gl.uniform2fv(u.uLeakPath, pathInfo)
    gl.uniform4fv(u.uLeakRect, leakRects)
    gl.uniform4fv(u.uLeakLight, leakLight)
    gl.uniform2fv(u.uLeakPoints, pathPoints)
    gl.uniform3f(u.uGlowTint, ...tintOf(fx.glowColour.colour))
    const grade = fx.grade
    gl.uniform1f(u.uVibrance, grade.vibrance)
    gl.uniform1f(u.uWarmth, grade.warmth)
    gl.uniform1f(u.uTint, grade.tint)
    gl.uniform3f(u.uShadowTint, ...grade.shadowTint.colour)
    gl.uniform1f(u.uShadowAmount, grade.shadowAmount)
    gl.uniform3f(u.uHighlightTint, ...grade.highlightTint.colour)
    gl.uniform1f(u.uHighlightAmount, grade.highlightAmount)
    gl.uniform1f(u.uMapAmount, grade.mapAmount)
    gl.uniform3f(u.uMapShadow, ...grade.mapShadow.colour)
    gl.uniform3f(u.uMapMid, ...grade.mapMid.colour)
    gl.uniform3f(u.uMapHigh, ...grade.mapHigh.colour)
    gl.uniform2f(u.uMapRange, palette.range[0], palette.range[1])
    gl.uniform3f(u.uMapShape, grade.mapContrast, grade.mapBalance, 0)
    const blobs = grade.blobs.filter((b) => b.strength > 0).slice(0, MAX_BLOBS)
    const blobA = new Float32Array(MAX_BLOBS * 4)
    const blobB = new Float32Array(MAX_BLOBS * 4)
    blobs.forEach((b, i) => {
      blobA.set([b.x, b.y, b.reach, b.strength], i * 4)
      blobB.set([b.tone, b.toneWidth, 0, 0], i * 4)
    })
    gl.uniform1i(u.uBlobCount, blobs.length)
    // Picked colours, with Colour (they are part of it); a kept one with Black & white too
    // (its Kept colours), so it stays in colour there with Colour switched off.
    const monoOn = fx.mono.enabled && fx.mono.amount > 0
    const picks = livePicks(grade.picks).filter((p) => req.params.modules.colour !== false || (monoOn && p.action === 'keep'))
    const pickHsv = new Float32Array(MAX_PICKS * 3)
    const pickTo = new Float32Array(MAX_PICKS * 3)
    const pickSet = new Float32Array(MAX_PICKS * 3)
    picks.forEach((p, i) => {
      pickHsv.set(hsvOf(p.colour), i * 3)
      pickTo.set(hsvOf(p.to), i * 3)
      pickSet.set([ACTION_INDEX[p.action], p.range, p.amount], i * 3)
    })
    gl.uniform1i(u.uPickCount, picks.length)
    gl.uniform3fv(u.uPickHsv, pickHsv)
    gl.uniform3fv(u.uPickTo, pickTo)
    gl.uniform3fv(u.uPickSet, pickSet)
    gl.uniform4fv(u.uBlobA, blobA)
    gl.uniform4fv(u.uBlobB, blobB)
    gl.uniform1f(u.uIsolateAmount, grade.isolateAmount)
    gl.uniform1f(u.uIsolateHue, hueOf(grade.isolateColour.colour))
    gl.uniform1f(u.uIsolateWidth, grade.isolateWidth)
    gl.uniform1f(u.uPopAmount, grade.popAmount)
    gl.uniform1f(u.uPopKeep, grade.mapAmount > 0 ? grade.popKeep : 0)
    gl.uniform3f(u.uPopColour, ...grade.popColour.colour)
    gl.uniform3f(u.uRestColour, ...grade.restColour.colour)
    // Split tone's Across: its line in shape units, as a Gradient mask's is.
    const across = grade.across
    const acrossOn = acrossSet(grade)
    if (across) {
      const at = (x: number, y: number) => [(frame.x + x * frame.width - measure.x) / measure.unit, (frame.y + y * frame.height - measure.y) / measure.unit] as const
      gl.uniform2f(u.uAcrossFrom, ...at(across.line.x0, across.line.y0))
      gl.uniform2f(u.uAcrossTo, ...at(across.line.x1, across.line.y1))
    }
    gl.uniform2f(u.uAcrossStart, acrossOn ? across!.start.warmth : 0, acrossOn ? across!.start.tint : 0)
    gl.uniform2f(u.uAcrossEnd, acrossOn ? across!.end.warmth : 0, acrossOn ? across!.end.tint : 0)
    gl.uniform1i(u.uCollageOwn, this.collageOwn ? 1 : 0)
    gl.uniform1i(
      u.uHasGrade,
      fx.dither.sparePop > 0 ||
        grade.vibrance !== 0 ||
        grade.warmth !== 0 ||
        grade.tint !== 0 ||
        grade.shadowAmount > 0 ||
        grade.highlightAmount > 0 ||
        grade.mapAmount > 0 ||
        grade.blobs.some((b) => b.strength > 0) ||
        grade.isolateAmount > 0 ||
        grade.popAmount > 0 ||
        acrossOn
        ? 1
        : 0,
    )
    gl.uniform1f(u.uVignette, fx.vignette)
    gl.uniform1f(u.uDefectStrength, fx.defects.strength)
    gl.uniform1f(u.uScanLines, fx.defects.scanLines)
    gl.uniform1f(u.uScanStreaks, fx.defects.scanStreaks)
    gl.uniform1f(u.uScanSeed, fx.defects.seed % 997)
    gl.uniform1f(u.uPixelScale, pixelScaleOf(req.params))
    const surge = fx.surge
    gl.uniform1f(u.uSurgeStrength, surge.strength)
    gl.uniform1i(u.uSurgeCount, Math.min(8, Math.round(surge.count)))
    gl.uniform1f(u.uSurgeWidth, surge.width)
    gl.uniform1f(u.uSurgeAngle, surge.angle)
    gl.uniform1f(u.uSurgeSeed, surge.seed % 991)

    // Shifts chosen so each channel's curve peaks where the reference measured:
    // blue at 0.19, green at 0.31 and red at 0.56 of their own densities,
    // against a curve peaking near 0.42.
    const spread = req.params.layerSpread
    gl.uniform1i(u.uPerChannelResponse, req.params.responseMode === 'channel' ? 1 : 0)
    gl.uniform3f(u.uLayerShift, 0.14 * spread, -0.11 * spread, -0.23 * spread)

    const border = req.params.border
    const edge = Math.round(border.width * Math.min(req.baseSize.width, req.baseSize.height))
    gl.uniform2f(u.uPrintSize, print.width, print.height)
    gl.uniform2f(u.uImageOffset, edge, edge)
    gl.uniform3f(u.uPaperColour, border.colour[0], border.colour[1], border.colour[2])
    gl.uniform1f(u.uPaperTexture, border.texture)
    // Wander scaled to the border: a 2px wobble is invisible against a wide
    // border and overwhelming against a thin one.
    // Wander and softness in print pixels, scaled to the photo, not the border
    // width: an edge is the same physical thing however much paper is around it.
    const shortPx = Math.min(req.baseSize.width, req.baseSize.height)
    gl.uniform1f(u.uEdgeIrregularity, border.irregularity * shortPx * 0.004)
    // Not rough at all, a clean cut: on a pixel's edge, as a digital border
    // is, so no pixel along it is part photo and part paper (with the
    // photo's grain on the paper). Rounded corners are still smoothed.
    gl.uniform1f(u.uEdgeSoftness, border.irregularity > 0 ? 0.6 + border.irregularity * shortPx * 0.0015 : 0.5)
    gl.uniform1f(u.uBorderSeed, border.seed % 1000)
    gl.uniform1f(u.uBorderGrain, border.grain)
    gl.uniform1i(u.uHasBorder, border.width > 0 || border.bottomExtra > 0 ? 1 : 0)
    // The rest of the border: a gradient, rounded corners, a shadow, a bevel, a line, an inset.
    const c2 = border.colour2 ?? border.colour
    gl.uniform3f(u.uPaperColour2, c2[0], c2[1], c2[2])
    gl.uniform1i(u.uPaperFill, border.fill === 'linear' ? 1 : border.fill === 'radial' ? 2 : 0)
    gl.uniform1f(u.uPaperRadialFrom, paperRadialFrom(req.baseSize, border))
    gl.uniform1i(u.uPaperKind, Math.max(0, PAPER_KINDS.indexOf(border.paper ?? 'paper')))
    gl.uniform1i(u.uEdgeKind, Math.max(0, EDGE_KINDS.indexOf(border.edge ?? 'printed')))
    // Pixel edge: its pixels' size (Pixel art's or the dither's, unless its
    // own), and how many of them deep the photo breaks up (Rough).
    // Unset, its starting size is the whole photo's (as the Border panel shows it), not the crop's.
    const wholePhoto = req.photoCrop ? { width: req.baseSize.width / Math.max(1e-6, req.photoCrop.width), height: req.baseSize.height / Math.max(1e-6, req.photoCrop.height) } : req.baseSize
    gl.uniform2f(u.uEdgePixel, Math.max(1, edgePixelSize(border, req.params.effects, wholePhoto)), 1 + border.irregularity * 10)
    // A rough edge over a photo in pixel blocks (Pixel art, the dither's pixel dots) cuts whole blocks (Dec 13: it
    // cut through them pixel by pixel, and slivers of the dither showed out on the paper).
    gl.uniform1f(u.uEdgeBlock, border.irregularity > 0 ? (matchedEdgePixel(req.params.effects) ?? 0) : 0)
    const fa = ((border.fillAngle ?? 90) * Math.PI) / 180
    gl.uniform2f(u.uPaperDir, Math.cos(fa), Math.sin(fa))
    gl.uniform1f(u.uCornerRadius, (border.corner ?? 0) * shortPx)
    gl.uniform1f(u.uShadow, border.shadow ?? 0)
    gl.uniform1f(u.uShadowBlur, Math.max(1, (border.shadowSize ?? 0.02) * shortPx))
    const sa = ((border.shadowAngle ?? 60) * Math.PI) / 180
    const sd = (border.shadowDistance ?? 0.008) * shortPx
    gl.uniform2f(u.uShadowOffset, Math.cos(sa) * sd, Math.sin(sa) * sd)
    gl.uniform1f(u.uBevelWidth, (border.bevel ?? 0) * shortPx)
    gl.uniform1f(u.uBevelLight, border.bevelLight ?? 0.6)
    const line = border.line ?? 0
    gl.uniform1f(u.uLineWidth, line > 0 ? Math.max(1, line * shortPx) : 0)
    gl.uniform1f(u.uLineGap, (border.lineGap ?? 0) * shortPx)
    const lc = border.lineColour ?? [0.1, 0.1, 0.1]
    gl.uniform3f(u.uLineColour, lc[0], lc[1], lc[2])
    gl.uniform1f(u.uInset, border.inset ?? 0)
    gl.uniform1f(u.uInsetSize, 0.025 * shortPx)

    this.bindDefects(req, print)
    // A mip level roughly a sixteenth of the plate across: large enough to be
    // only density, small enough not to eat the grain itself.
    const longest = Math.max(req.grainSize.width, req.grainSize.height)
    gl.uniform1f(u.uFlattenLod, Math.max(0, Math.log2(longest) - 4))
    this.uploadCurve(req.params.response)

    gl.activeTexture(gl.TEXTURE12)
    gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
    // The streaks' programs, before anything is drawn with them: in the
    // background, one still building (or failed) leaves the streaks out of
    // this render, drawn when it is ready (streaksReady, asked by the page).
    if (this.leanOn && streaks.length && fx.streaks.amount > 0) {
      this.leanWanted = this.leanNeeded()
      const states = this.leanWanted.map((w) => this.leanState(w.kind, w.v))
      if (states.includes('failed') && !this.background) {
        const failed = this.leanWanted.find((w) => this.leanFailed[leanName(w.kind, w.v)])!
        throw new Error(`The streaks' ${leanName(failed.kind, failed.v)} shader failed to build: ${this.leanFailed[leanName(failed.kind, failed.v)]}`)
      }
      if (states.some((st) => st !== 'ready')) {
        this.leanOn = false
        this.streaksLeftOut = true
      }
    }
    if (this.leanOn && streaks.length && fx.streaks.amount > 0) this.drawCrossTable(JSON.stringify([streaks, sCross, this.streakLayers.keys]))
    // Skipping masked colours: the line table, by a lean program of its own.
    if (this.leanOn && (this.leanHolds || colourRows.size) && streaks.length && fx.streaks.amount > 0 && lInfo.some((v, k) => k % 4 === 2 && v > 0)) this.drawLineTable(true, colourRows)
    if (this.renderStreaks && streaks.length && fx.streaks.amount > 0 && lInfo.some((v, k) => k % 4 === 2 && v > 0)) this.drawLineTable(false, colourRows)

    // The wide passes: their own targets, programs and viewports, so the main
    // program is put back after. With streaks, from the streaked photo.
    const streaksOn = (this.renderStreaks || this.leanOn) && streaks.length > 0 && fx.streaks.amount > 0
    const cleans =
      streaksOn &&
      ((sectionMask[5 * 2 + 1] !== 0 && masks.some((m, i) => (sectionMask[5 * 2] >> i) & 1 && m.key !== 'off' && (m.cleanEdges ?? 1) > 0)) ||
        masks.some((m, i) => cleanOwn.has(m.id) && streakUse.some((bits) => (bits >> i) & 1)))
    this.buildMatte(req, region, cleans)
    // Also for a light glowing round the streaks' bars (withStreakBars): they are read from it.
    this.buildStreaked(req, region, streaksOn, streaksOn && litCopies.some((c) => c.bars))
    this.withStreakBars(litCopies, masks, glowSpots, glowBase, mLayers.rects, fx.leaks.spots, measure, photoFrame(req.baseSize, req.params.border), req.baseSize)
    gl.uniform1i(u.uPassesStreaked, this.passSource ? 1 : 0)
    this.buildGlow(req)
    this.buildDetail(req)
    this.buildHalo(req)
    this.buildStructure(req)
    this.buildCalm(req)
    this.buildStreakGlow(req)
    gl.useProgram(this.program)
    gl.uniform1f(u.uStreakGlowAmount, this.streakGlowResult ? (fx.streaks.glow ?? 0) : 0)
    gl.uniform1f(u.uDitherTransitions, this.calmResult ? fx.dither.transitionsOnly : 0)
    gl.uniform1i(u.uDitherSpreadOnly, fx.dither.pixel <= 1 || !fx.dither.blendOnly ? 0 : this.calmResult && calmWanted(fx) ? 2 : 1)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, this.glowResult?.texture ?? this.blankTexture())
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, this.detailResult?.texture ?? this.blankTexture())
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, this.haloResult?.texture ?? this.blankTexture())
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, this.structureResult?.texture ?? this.blankTexture())
    gl.activeTexture(gl.TEXTURE8)
    gl.bindTexture(gl.TEXTURE_2D, (this.calmResult && this.calmPacked?.texture) || this.blankTexture())
    gl.activeTexture(gl.TEXTURE9)
    gl.bindTexture(gl.TEXTURE_2D, this.streakGlowResult?.texture ?? this.blankTexture())
    this.bindMatte()
    gl.viewport(0, 0, width, height)
    // Any WebGL error before the streaks are drawn is someone else's: cleared, so one after is theirs.
    if (streaksOn && !this.streakErrorReported) while (gl.getError() !== gl.NO_ERROR);
    gl.uniform2i(u.uCacheOffset, 0, 0)
    const cached = this.cacheStreaks(req, region, width, height, streaksOn)
    // The look into Motion blur's and Prism's target, or straight onto the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, post ? this.prismTarget!.framebuffer : null)
    this.lookTwice = post
    if (streaksOn && !cached && this.leanOn) this.drawLeanTiles(width, height)
    else if (streaksOn && !cached) this.drawStrips(width, height)
    else this.drawLook(() => gl.drawArrays(gl.TRIANGLES, 0, 3))
    this.lookTwice = false
    // Streaks have drawn nothing on some Windows machines (WebGL through
    // Direct3D) with no error thrown: a WebGL error here says where, once.
    if (streaksOn && !this.streakErrorReported) {
      const code = gl.getError()
      if (code !== gl.NO_ERROR) {
        this.streakErrorReported = true
        engineReport?.('error', 'WebGL error drawing streaks', { code, cached, width, height, floatTargets: this.canRenderFloat, gpu: this.gpuName() })
      }
    }
    // The matte back on its units: nothing may read the cache while the next
    // render draws into it.
    gl.uniform1i(u.uStreakCacheOn, 0)
    this.bindMatte()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    // Over the finished look: Prism, then the date, then what the print is
    // on, over all of it (engine/surface.ts). Each is its own small program.
    const blurred = blurU ? this.drawBlur(blurU, req, photoAt, viewW, viewH, region, pad, !!prism) : null
    if (prism) this.drawPrism(prism, req, view, viewW, viewH, region, pad, blurred ?? this.prismTarget!)
    this.drawStamp(req, view, viewW, viewH)
    this.drawSurface(req, view, viewW, viewH)
    // An export's target is not drawn again: its graphics memory back now.
    if (post && width * height > PRISM_KEEP_PX) {
      this.freePrismTarget()
      this.freeBlurTargets()
    }
    return this.canvas
  }

  /** Prism's target at this size (see render), made when first wanted, again when the size changes. */
  private prismTargetFor(width: number, height: number) {
    const gl = this.gl
    const was = this.prismTarget
    if (was && was.width === width && was.height === height) return was
    this.freePrismTarget()
    // Made on unit 0, which the base is bound to after this.
    gl.activeTexture(gl.TEXTURE0)
    const make = () => {
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return texture
    }
    // The finished picture, and the same before its grain and dust (the main shader's outUv).
    const texture = make()
    const under = make()
    // Each on a framebuffer of its own, drawn one after the other (drawLook).
    const target = (t: WebGLTexture) => {
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
      return framebuffer
    }
    const framebuffer = target(texture)
    const underFramebuffer = target(under)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.prismTarget = { texture, under, framebuffer, underFramebuffer, width, height }
    return this.prismTarget
  }

  private freePrismTarget(): void {
    if (!this.prismTarget) return
    this.gl.deleteTexture(this.prismTarget.texture)
    this.gl.deleteTexture(this.prismTarget.under)
    this.gl.deleteFramebuffer(this.prismTarget.framebuffer)
    this.gl.deleteFramebuffer(this.prismTarget.underFramebuffer)
    this.prismTarget = null
  }

  /** Motion blur's targets: its first pass's trail, and (with Prism after it) the blurred picture and look. */
  private blurTrail: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  private blurPair: { texture: WebGLTexture; under: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null

  private freeBlurTargets(): void {
    const gl = this.gl
    if (this.blurTrail) {
      gl.deleteTexture(this.blurTrail.texture)
      gl.deleteFramebuffer(this.blurTrail.framebuffer)
      this.blurTrail = null
    }
    if (this.blurPair) {
      gl.deleteTexture(this.blurPair.texture)
      gl.deleteTexture(this.blurPair.under)
      gl.deleteFramebuffer(this.blurPair.framebuffer)
      this.blurPair = null
    }
  }

  private blurTargetsFor(width: number, height: number, pair: boolean): void {
    const gl = this.gl
    const make = (filter: number) => {
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return texture
    }
    gl.activeTexture(gl.TEXTURE0)
    if (!this.blurTrail || this.blurTrail.width !== width || this.blurTrail.height !== height) {
      if (this.blurTrail) {
        gl.deleteTexture(this.blurTrail.texture)
        gl.deleteFramebuffer(this.blurTrail.framebuffer)
      }
      // Read between its texels by the second pass, which smooths the first's steps.
      const texture = make(gl.LINEAR)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      this.blurTrail = { texture, framebuffer, width, height }
    }
    if (!pair) {
      if (this.blurPair) {
        gl.deleteTexture(this.blurPair.texture)
        gl.deleteTexture(this.blurPair.under)
        gl.deleteFramebuffer(this.blurPair.framebuffer)
        this.blurPair = null
      }
    } else if (!this.blurPair || this.blurPair.width !== width || this.blurPair.height !== height) {
      if (this.blurPair) {
        gl.deleteTexture(this.blurPair.texture)
        gl.deleteTexture(this.blurPair.under)
        gl.deleteFramebuffer(this.blurPair.framebuffer)
      }
      const texture = make(gl.NEAREST)
      const under = make(gl.NEAREST)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, under, 0)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
      this.blurPair = { texture, under, framebuffer, width, height }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /**
   * Motion blur (engine/blur.ts), over the finished look in its target: the
   * look before its grain and dust blurred along the trail, then over the
   * gap between those reads, with the grain and dust put back on top. Onto
   * the canvas, or with Prism after it into a pair Prism reads (returned).
   * Everything in print pixels, so a preview at any zoom, a part of it and
   * an export blur alike.
   */
  private drawBlur(u: BlurUniforms, req: RenderRequest, photoAt: Rect, viewW: number, viewH: number, drawn: Rect, pad: PrismPad, forPrism: boolean): { texture: WebGLTexture; under: WebGLTexture } | null {
    const gl = this.gl
    const look = this.prismTarget!
    const { width, height } = look
    this.blurTargetsFor(width, height, forPrism)
    if (!this.motionProgram) this.motionProgram = this.buildProgram(VERTEX_SHADER, BLUR_FRAGMENT)
    const p = this.motionProgram
    const loc = (n: string) => gl.getUniformLocation(p, n)
    gl.useProgram(p)
    gl.bindVertexArray(this.vao)
    // Units 2 and 4 are the main program's: what they hold is put back after.
    const held = [2, 4].map((unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      return gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null
    })
    const cover = this.blurCoverKept?.cover ?? null
    if (cover && this.blurCoverUploaded !== cover) {
      gl.activeTexture(gl.TEXTURE4)
      this.blurCoverTexture = this.ownTexture(this.blurCoverTexture, null, { w: cover.w, h: cover.h, bytes: cover.bytes })
      this.blurCoverUploaded = cover
    }
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, cover ? this.blurCoverTexture : look.under)
    gl.uniform1i(loc('uCover'), 4)
    gl.uniform1i(loc('uCoverOn'), cover ? 1 : 0)
    gl.uniform2f(loc('uTarget'), width, height)
    gl.uniform4f(loc('uDraw'), drawn.x, drawn.y, drawn.width, drawn.height)
    gl.uniform4f(loc('uPhoto'), photoAt.x, photoAt.y, photoAt.width, photoAt.height)
    gl.uniform2f(loc('uPerPx'), drawn.width / width, drawn.height / height)
    gl.uniform2f(loc('uSize'), req.baseSize.width, req.baseSize.height)
    gl.uniform1i(loc('uKind'), u.kind)
    gl.uniform1f(loc('uLength'), u.length)
    gl.uniform2f(loc('uDir'), u.dir[0], u.dir[1])
    gl.uniform2f(loc('uCentre'), u.centre[0], u.centre[1])
    gl.uniform1f(loc('uSpin'), u.spin)
    gl.uniform1f(loc('uZoom'), u.zoom)
    gl.uniform1f(loc('uWaveLength'), u.waveLength)
    gl.uniform1f(loc('uWaveHeight'), u.waveHeight)
    gl.uniform1i(loc('uShape'), u.shape)
    gl.uniform2f(loc('uBandNormal'), u.bandNormal[0], u.bandNormal[1])
    gl.uniform1f(loc('uBandHalf'), u.bandHalf)
    gl.uniform1f(loc('uSpotRadius'), u.spotRadius)
    gl.uniform1f(loc('uSoft'), u.soft)
    gl.uniform1f(loc('uInvert'), u.invert)
    gl.uniform1f(loc('uKeepOut'), u.keepOut)
    gl.uniform1i(loc('uSource'), 0)
    gl.uniform1i(loc('uUnder'), 1)
    gl.uniform1i(loc('uFinished'), 2)
    // The whole trail, from the look before its grain, into the trail target.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, look.under)
    gl.uniform1i(loc('uLast'), 0)
    gl.uniform1f(loc('uPart'), 1)
    gl.uniform2i(loc('uMargin'), 0, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTrail!.framebuffer)
    gl.viewport(0, 0, width, height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // The gap between its reads, and the grain back on top: onto the canvas, or Prism's pair.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.blurTrail!.texture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, look.under)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, look.texture)
    gl.uniform1i(loc('uLast'), 1)
    gl.uniform1f(loc('uPart'), 1 / BLUR_TAPS)
    if (forPrism) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurPair!.framebuffer)
      gl.uniform2i(loc('uMargin'), 0, 0)
      gl.viewport(0, 0, width, height)
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      // Window rows run up the picture: its bottom margin is the first.
      gl.uniform2i(loc('uMargin'), pad.l, pad.b)
      gl.viewport(0, 0, viewW, viewH)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    // The units the main program reads, as it left them.
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, held[0])
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, held[1])
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache?.texture ?? null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture)
    gl.useProgram(this.program)
    return forPrism ? this.blurPair! : null
  }

  /**
   * Prism (engine/extras.ts): the look's picture, in its target, split onto
   * the canvas. Offsets in print pixels, so they are the same share of the
   * photo at any zoom; reads stay on the photo (the paper is left alone).
   */
  private drawPrism(prism: PrismParams, req: RenderRequest, view: Rect, viewW: number, viewH: number, drawn: Rect, pad: PrismPad, from: { texture: WebGLTexture; under: WebGLTexture }): void {
    const gl = this.gl
    if (!this.prismProgram) this.prismProgram = this.buildProgram(VERTEX_SHADER, PRISM_FRAGMENT)
    const p = this.prismProgram
    const loc = (n: string) => gl.getUniformLocation(p, n)
    gl.useProgram(p)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, from.texture)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, from.under)
    const photo = photoFrame(req.baseSize, req.params.border)
    const px = prism.split * PRISM_MAX * Math.min(req.baseSize.width, req.baseSize.height)
    const a = (prism.angle * Math.PI) / 180
    gl.uniform1i(loc('uSource'), 0)
    gl.uniform1i(loc('uFinished'), 1)
    // Window rows run up the picture: its bottom margin is the first.
    gl.uniform2i(loc('uMargin'), pad.l, pad.b)
    gl.uniform4f(loc('uView'), view.x, view.y, view.width, view.height)
    gl.uniform2f(loc('uPerPx'), view.width / viewW, view.height / viewH)
    gl.uniform4f(loc('uDraw'), drawn.x, drawn.y, drawn.width, drawn.height)
    gl.uniform4f(loc('uPhoto'), photo.x, photo.y, photo.width, photo.height)
    gl.uniform2f(loc('uOffset'), Math.cos(a) * px, Math.sin(a) * px)
    gl.uniform1i(loc('uRadial'), prism.shape === 'radial' ? 1 : 0)
    gl.uniform1f(loc('uSplitPx'), px)
    gl.uniform1i(loc('uSpectrum'), prism.colours === 'spectrum' ? 1 : 0)
    gl.uniform1f(loc('uLight'), prism.light)
    gl.uniform1f(loc('uAmount'), prism.amount)
    gl.viewport(0, 0, viewW, viewH)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache?.texture ?? null)
    gl.activeTexture(gl.TEXTURE0)
    gl.useProgram(this.program)
  }

  /**
   * The date (engine/extras.ts, STAMP_FRAGMENT), over the finished picture
   * and only over its own rectangle: what is under it is copied out first,
   * so a change to the stamp draws this alone (the look before it is kept
   * by the caller's cached passes, not drawn again for the stamp's sake).
   */
  private drawStamp(req: RenderRequest, view: Rect, viewW: number, viewH: number): void {
    const s = req.params.effects.stamp
    const text = s.enabled ? stampText(s) : ''
    if (!text) return
    const gl = this.gl
    const { width: pw, height: ph } = req.baseSize
    const short = Math.min(pw, ph)
    // Drawn at the next size up in quarter octaves and drawn smaller here,
    // so most steps of its Size slider redraw nothing (an upload to the GPU
    // is most of what a stamp costs).
    const px = Math.max(8, s.size * short)
    const ref = Math.round(2 ** (Math.ceil(Math.log2(px) * 4 - 1e-6) / 4))
    const stampKey = JSON.stringify([text, ref, s.theme])
    gl.activeTexture(gl.TEXTURE1)
    if (stampKey !== this.stampKey || !this.stampTexture) {
      const canvas = drawStamp(text, ref, s.theme)
      if (!canvas) {
        gl.bindTexture(gl.TEXTURE_2D, this.grainCache?.texture ?? null)
        return
      }
      // Mipmapped: a preview drawn smaller than the photo reads the stamp smaller too.
      this.stampTexture = this.ownTexture(this.stampTexture, canvas as TexImageSource, undefined, true)
      this.stampSize = [canvas.width, canvas.height]
      this.stampKey = stampKey
    } else gl.bindTexture(gl.TEXTURE_2D, this.stampTexture)
    const cw = (this.stampSize[0] * px) / ref
    const ch = (this.stampSize[1] * px) / ref
    const margin = 0.03 * short
    const right = s.corner === 'br' || s.corner === 'tr'
    const bottom = s.corner === 'br' || s.corner === 'bl'
    const photo = photoFrame(req.baseSize, req.params.border)
    const x = photo.x + (right ? pw - margin - cw : margin)
    const y = photo.y + (bottom ? ph - margin - ch : margin)
    // Its rectangle on the canvas, whose rows run up the picture.
    const kx = viewW / view.width
    const ky = viewH / view.height
    const x0 = Math.max(0, Math.floor((x - view.x) * kx) - 1)
    const x1 = Math.min(viewW, Math.ceil((x + cw - view.x) * kx) + 1)
    const y0 = Math.max(0, viewH - (Math.ceil((y + ch - view.y) * ky) + 1))
    const y1 = Math.min(viewH, viewH - (Math.floor((y - view.y) * ky) - 1))
    if (x1 <= x0 || y1 <= y0) {
      gl.bindTexture(gl.TEXTURE_2D, this.grainCache?.texture ?? null)
      return
    }
    const bw = x1 - x0
    const bh = y1 - y0
    if (!this.stampProgram) this.stampProgram = this.buildProgram(VERTEX_SHADER, STAMP_FRAGMENT)
    // What is under it, copied out of the picture.
    let back = this.stampBack
    if (!back || back.width < bw || back.height < bh) {
      if (back) {
        gl.deleteTexture(back.texture)
        gl.deleteFramebuffer(back.framebuffer)
      }
      const w = Math.max(bw, back?.width ?? 0)
      const h = Math.max(bh, back?.height ?? 0)
      gl.activeTexture(gl.TEXTURE0)
      const texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      back = this.stampBack = { texture, framebuffer, width: w, height: h }
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, back.framebuffer)
    gl.blitFramebuffer(x0, y0, x1, y1, 0, 0, bw, bh, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    const p = this.stampProgram
    const loc = (n: string) => gl.getUniformLocation(p, n)
    gl.useProgram(p)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, back.texture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.stampTexture)
    const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    gl.uniform1i(loc('uBack'), 0)
    gl.uniform2i(loc('uBackOrigin'), x0, y0)
    gl.uniform1i(loc('uStamp'), 1)
    gl.uniform4f(loc('uView'), view.x, view.y, view.width, view.height)
    gl.uniform4f(loc('uStampRect'), x, y, cw, ch)
    gl.uniform3f(loc('uStampColour'), lin(s.colour[0]), lin(s.colour[1]), lin(s.colour[2]))
    gl.uniform1f(loc('uStampGlow'), s.glow)
    gl.uniform1i(loc('uStampPaint'), s.theme === 'digicam' ? 1 : 0)
    gl.viewport(0, 0, viewW, viewH)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(x0, y0, bw, bh)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)
    gl.bindTexture(gl.TEXTURE_2D, this.grainCache?.texture ?? null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.baseTexture)
    gl.useProgram(this.program)
  }

  private surfaceProgram: WebGLProgram | null = null
  private surfaceCache: CachedTexture | null = null
  /** Each surface image's mean brightness and spread, worked out once. */
  private surfaceTones = new WeakMap<object, { mean: number; sd: number }>()

  /**
   * The surface (engine/surface.ts): its own small program after the look's
   * pass, blended onto the picture as twice multiply, so it takes no room in
   * the look's shader and an image of your own has a texture of its own.
   * Drawn in print pixels from the same region as the look, so a preview
   * crop and an export's bands line up with the whole.
   */
  private drawSurface(req: RenderRequest, region: Rect, width: number, height: number): void {
    const s = req.params.effects.surface
    if (!surfaceOn(s)) return
    const image = s.kind === 'image' ? (req.surfaceImage ?? surfaceImageOf(s.image)) : null
    if (s.kind === 'image' && !image) return
    const gl = this.gl
    if (!this.surfaceProgram) {
      try {
        this.surfaceProgram = this.buildProgram(VERTEX_SHADER, SURFACE_FRAGMENT)
      } catch (err) {
        engineReport?.('error', 'Surface program failed to build', { error: (err as Error).message, gpu: this.gpuName() })
        return
      }
    }
    const p = this.surfaceProgram
    const loc = (n: string) => gl.getUniformLocation(p, n)
    gl.useProgram(p)
    gl.activeTexture(gl.TEXTURE0)
    const was = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null
    let size = { width: 1, height: 1 }
    let tone = { mean: 0.5, sd: 0.2 }
    if (image) {
      this.surfaceCache = this.upload(this.surfaceCache, image, 0, gl.REPEAT)
      size = sizeOf(image)
      tone = this.surfaceToneOf(image, size)
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.blankTexture())
    }
    gl.uniform1i(loc('uImage'), 0)
    gl.uniform2f(loc('uImageSize'), size.width, size.height)
    gl.uniform1f(loc('uImageMean'), tone.mean)
    gl.uniform1f(loc('uImageSd'), tone.sd)
    gl.uniform2f(loc('uRegionOrigin'), region.x, region.y)
    gl.uniform2f(loc('uRegionSize'), region.width, region.height)
    const print = printSizeOf(req.baseSize, req.params)
    const unit = Math.max(print.width, print.height) / SURFACE_UNITS
    gl.uniform1f(loc('uUnit'), unit)
    gl.uniform1f(loc('uUnitPx'), (width / Math.max(1, region.width)) * unit * Math.max(0.05, s.scale))
    const [flat, lit] = SURFACE_GAINS[s.kind] ?? [1, 1]
    gl.uniform1f(loc('uFlatGain'), flat)
    gl.uniform1f(loc('uLitGain'), lit)
    gl.uniform1i(loc('uKind'), surfaceKindIndex(s.kind))
    gl.uniform1f(loc('uAmount'), s.amount)
    gl.uniform1f(loc('uScale'), Math.max(0.05, s.scale))
    gl.uniform1f(loc('uRelief'), s.relief)
    const a = (s.light * Math.PI) / 180
    gl.uniform2f(loc('uLight'), Math.cos(a), Math.sin(a))
    gl.uniform1f(loc('uTurn'), (s.turn * Math.PI) / 180)
    gl.uniform1f(loc('uSeed'), (s.seed % 997) * 0.731)
    gl.uniform1f(loc('uColour'), s.colour)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.enable(gl.BLEND)
    // Twice multiply on colour (the picture times twice the surface), the picture's alpha kept.
    gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D, was)
    gl.useProgram(this.program)
  }

  /** An image's mean brightness and its spread, from a small copy of it. */
  private surfaceToneOf(image: TextureSource, size: { width: number; height: number }): { mean: number; sd: number } {
    const key = image as unknown as object
    const known = this.surfaceTones.get(key)
    if (known) return known
    const tone = { mean: 0.5, sd: 0.2 }
    const px = samplePixels(image, size.width, size.height, 64)
    if (px) {
      let sum = 0
      let sq = 0
      const n = px.length / 4
      for (let i = 0; i < px.length; i += 4) {
        const y = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
        sum += y
        sq += y * y
      }
      tone.mean = sum / n
      tone.sd = Math.sqrt(Math.max(0, sq / n - tone.mean * tone.mean))
    }
    this.surfaceTones.set(key, tone)
    return tone
  }

  /**
   * The streak search is most of a render's cost, and its results depend
   * only on the streaks, the masks, the photo and the view: kept per output
   * pixel, a look edit (grain, colour, light) reads them instead of searching
   * again. Searched afresh into the cache when any of those change, then
   * bound for the main pass on the matte's units, which only the search
   * reads. Needs float targets; a render too large for one searches as before.
   */
  private cacheStreaks(req: RenderRequest, region: Rect, width: number, height: number, on: boolean): boolean {
    const gl = this.gl
    const u = this.uniforms
    gl.uniform1i(u.uStreakCacheOn, 0)
    if (!on || !this.canRenderFloat || width * height > STREAK_CACHE_MAX_PX) return false
    const fx = req.params.effects
    const key = JSON.stringify([
      this.idOf(this.sourceId),
      req.baseSize,
      borderShape(req.params.border),
      { ...fx.streaks, glow: 0, glowRadius: 0 },
      fx.masks,
      fx.maskUse,
      // Streaks' own masks (streakCleanMasks).
      fx.streaks.shapes.map((sh) => [sh.mode, sh.maskMode, sh.maskIds]),
      fx.shapeSpace,
      fx.shapeUnits,
      blockSize(fx),
      glassAmount(fx.glass) > 0 ? { ...fx.glass, enabled: true } : 0,
      lensOn(fx.lens) ? fx.lens.distortion : 0,
      // The search also finds how far a light behind the streaks moves.
      lightBehind(fx.leaks.spots.slice(0, MAX_LEAK_SPOTS)),
      region,
      width,
      height,
    ])
    let cache = this.streakCache.find((c) => c.width === width && c.height === height)
    if (!cache) {
      const bytes = (c: { width: number; height: number }) => c.width * c.height * 32
      while (
        this.streakCache.length &&
        (this.streakCache.length >= STREAK_CACHE_SLOTS ||
          this.streakCache.reduce((n, c) => n + bytes(c), 0) + bytes({ width, height }) > STREAK_CACHE_BUDGET)
      ) {
        const old = this.streakCache.reduce((a, c) => (c.used < a.used ? c : a))
        gl.deleteTexture(old.a)
        gl.deleteTexture(old.b)
        gl.deleteFramebuffer(old.framebuffer)
        this.streakCache.splice(this.streakCache.indexOf(old), 1)
      }
      const make = (format: number) => {
        const texture = gl.createTexture()!
        gl.activeTexture(gl.TEXTURE14)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        return texture
      }
      const a = make(gl.RGBA32F)
      const b = make(gl.RGBA32F)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      // The matte (or blanks) back where they were.
      this.bindMatte()
      if (!complete) {
        gl.deleteTexture(a)
        gl.deleteTexture(b)
        gl.deleteFramebuffer(framebuffer)
        return false
      }
      cache = { a, b, framebuffer, width, height, key: '', used: 0 }
      this.streakCache.push(cache)
    }
    cache.used = ++this.streakCacheClock
    if (cache.key !== key) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, cache.framebuffer)
      gl.uniform1i(u.uLinePass, 5)
      if (this.leanOn) this.drawLean(width, height)
      else this.drawStrips(width, height)
      gl.uniform1i(u.uLinePass, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      cache.key = key
    }
    gl.activeTexture(gl.TEXTURE14)
    gl.bindTexture(gl.TEXTURE_2D, cache.a)
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, cache.b)
    gl.uniform1i(u.uStreakCacheOn, 1)
    return true
  }

  /**
   * A picture too large for one streak cache (an export), with the lean
   * programs: a band of rows at a time, each band's streaks into a cache of
   * its own size, then the look's pass over that band reading it. Each band
   * is drawn with margins above and below, where the prism reads the
   * neighbouring pixels' streaks. Its targets are freed after.
   */
  private tileCache: { a: WebGLTexture; b: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null
  /** Pixels in one band with its margins (STREAK_TILE_PX; the lab makes it smaller to test the seams). */
  tilePx = STREAK_TILE_PX
  private drawLeanTiles(width: number, height: number): void {
    const gl = this.gl
    const u = this.uniforms
    // The prism splits by up to 1.5% of the short side (and the glass a little more).
    const margin = Math.ceil(0.025 * Math.min(width, height)) + 8
    const rows = Math.max(64, Math.floor(this.tilePx / width) - 2 * margin)
    const th = Math.min(height, rows) + 2 * margin
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    const tile = this.tileCacheFor(width, th)
    for (let y0 = 0; y0 < height; y0 += rows) {
      const h = Math.min(rows, height - y0)
      // The band's cache lies wholly on the picture where it fits: a short
      // last band (the top rows) with its cache running past the picture
      // read the band before's leftovers there, a strip of the picture again
      // above a seam. Reads past the picture's edge then stop at it, as in
      // a render in one piece.
      const top = height >= th ? Math.min(Math.max(y0 - margin, 0), height - th) : y0 - margin
      // This band's streaks: the whole picture's quad, moved down so the band and its margins land in the cache.
      gl.bindFramebuffer(gl.FRAMEBUFFER, tile.framebuffer)
      gl.viewport(0, -top, width, height)
      this.drawLean(width, th)
      // The look over the band, reading its cache from the band's first row.
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.viewport(0, 0, width, height)
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, tile.a)
      gl.activeTexture(gl.TEXTURE15)
      gl.bindTexture(gl.TEXTURE_2D, tile.b)
      gl.uniform1i(u.uStreakCacheOn, 1)
      gl.uniform2i(u.uCacheOffset, 0, top)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0, y0, width, h)
      this.drawLook(() => gl.drawArrays(gl.TRIANGLES, 0, 3))
      gl.disable(gl.SCISSOR_TEST)
      gl.flush()
      this.bindMatte()
    }
    gl.uniform2i(u.uCacheOffset, 0, 0)
    gl.uniform1i(u.uStreakCacheOn, 0)
    // An export's bands are not drawn again: their graphics memory back now.
    this.freeTileCache()
    this.freeLeanTargets(width, th)
    if (this.leanLight?.height === th) this.freeLeanLight()
  }

  private freeTileCache(): void {
    if (!this.tileCache) return
    const gl = this.gl
    gl.deleteTexture(this.tileCache.a)
    gl.deleteTexture(this.tileCache.b)
    gl.deleteFramebuffer(this.tileCache.framebuffer)
    this.tileCache = null
  }

  /** The lean draws' targets at one size (or every size) deleted. */
  private freeLeanTargets(width?: number, height?: number): void {
    const gl = this.gl
    for (const t of this.leanTargets.filter((t) => width === undefined || (t.width === width && t.height === height))) {
      gl.deleteTexture(t.a)
      gl.deleteTexture(t.b)
      gl.deleteTexture(t.c)
      gl.deleteFramebuffer(t.framebuffer)
      this.leanTargets.splice(this.leanTargets.indexOf(t), 1)
    }
  }

  private tileCacheFor(width: number, height: number) {
    const gl = this.gl
    if (this.tileCache && this.tileCache.width === width && this.tileCache.height === height) return this.tileCache
    if (this.tileCache) {
      gl.deleteTexture(this.tileCache.a)
      gl.deleteTexture(this.tileCache.b)
      gl.deleteFramebuffer(this.tileCache.framebuffer)
    }
    const make = (format: number) => {
      const texture = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      return texture
    }
    const a = make(gl.RGBA32F)
    const b = make(gl.RGBA32F)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0)
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.tileCache = { a, b, framebuffer, width, height }
    this.bindMatte()
    return this.tileCache
  }

  /** The matte's two textures on their units, or blanks without one. */
  private bindMatte(): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE14)
    gl.bindTexture(gl.TEXTURE_2D, this.matteOn && this.matte ? this.matte.back : this.blankTexture())
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, this.matteOn && this.matte ? this.matte.fore : this.blankTexture())
    gl.uniform1i(this.uniforms.uMatteOn, this.matteOn && this.matte ? 1 : 0)
  }

  /**
   * For masks that keep things in front of the streaks and clean their
   * edges: over the whole photo at the wide passes' working size, the photo
   * where it is surely streaked (behind) and where surely kept (in front),
   * each premultiplied by how surely, mipmapped, so the main pass can read
   * the colours of each nearby, as close as there are any (see edgeBehind).
   * Redrawn only when the masks or the photo change. The main pass's
   * settings must be in place.
   */
  private buildMatte(req: RenderRequest, region: Rect, on: boolean): void {
    this.matteOn = false
    if (!on) return
    const gl = this.gl
    const u = this.uniforms
    const fx = req.params.effects
    const longSide = Math.min(DETAIL_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = JSON.stringify([
      this.idOf(this.sourceId),
      req.baseSize,
      size,
      borderShape(req.params.border),
      fx.masks,
      fx.maskUse,
      fx.shapeSpace,
      fx.shapeUnits,
    ])
    if (!this.matte || this.matte.width !== size.width || this.matte.height !== size.height) {
      if (this.matte) {
        gl.deleteTexture(this.matte.back)
        gl.deleteTexture(this.matte.fore)
        this.matte.framebuffers.forEach((f) => gl.deleteFramebuffer(f))
      }
      const levels = Math.floor(Math.log2(Math.max(size.width, size.height))) + 1
      const make = () => {
        const texture = gl.createTexture()!
        gl.activeTexture(gl.TEXTURE14)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texStorage2D(gl.TEXTURE_2D, levels, this.canRenderFloat ? gl.RGBA16F : gl.RGBA8, size.width, size.height)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        const framebuffer = gl.createFramebuffer()!
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.bindTexture(gl.TEXTURE_2D, null)
        return { texture, framebuffer }
      }
      const back = make()
      const fore = make()
      this.matte = {
        back: back.texture,
        fore: fore.texture,
        framebuffers: [back.framebuffer, fore.framebuffer],
        width: size.width,
        height: size.height,
      }
      this.matteKey = ''
    }
    // The finest level read: about two of the photo's pixels across.
    gl.uniform1f(u.uMatteLod, Math.max(0, Math.log2((2 * longSide) / Math.max(req.baseSize.width, req.baseSize.height))))
    if (key !== this.matteKey) {
      const at = photoFrame(req.baseSize, req.params.border)
      // Nothing it draws into may be read while it draws: blanks, then the
      // colours behind once drawn, for drawing those in front.
      this.bindMatte()
      gl.viewport(0, 0, size.width, size.height)
      // Upside down, as the streaked photo is (see buildStreaked).
      gl.uniform2f(u.uRegionOrigin, at.x, at.y + req.baseSize.height)
      gl.uniform2f(u.uRegionSize, req.baseSize.width, -req.baseSize.height)
      gl.uniform1f(u.uPixelate, 1)
      const matte = this.matte
      matte.framebuffers.forEach((framebuffer, k) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
        gl.uniform1i(u.uLinePass, 3 + k)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        if (k === 0) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null)
          gl.activeTexture(gl.TEXTURE14)
          gl.bindTexture(gl.TEXTURE_2D, matte.back)
          gl.generateMipmap(gl.TEXTURE_2D)
        }
      })
      gl.uniform1i(u.uLinePass, 0)
      gl.uniform2f(u.uRegionOrigin, region.x, region.y)
      gl.uniform2f(u.uRegionSize, region.width, region.height)
      gl.uniform1f(u.uPixelate, blockSize(fx))
      gl.uniform1f(u.uPixelKeep, keepLinesOf(fx))
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.activeTexture(gl.TEXTURE15)
      gl.bindTexture(gl.TEXTURE_2D, matte.fore)
      gl.generateMipmap(gl.TEXTURE_2D)
      this.matteKey = key
    }
    this.matteOn = true
    this.bindMatte()
  }

  /** A stable number for an object, for cache keys. */
  private idOf(o: unknown): number {
    if (!o || typeof o !== 'object') return 0
    let id = this.objectIds.get(o)
    if (!id) {
      id = this.nextObjectId++
      this.objectIds.set(o, id)
    }
    return id
  }

  /**
   * With streaks on, the photo as streaked — the main pass stopped before the
   * look (uLinePass 2) — over the whole photo at the wide passes' working
   * size, mipmapped, for them to blur. Blurred from the photo itself, the
   * bright sky a streak covers glowed through it onto what is beside it, and
   * the streak read glow from what it hides. Redrawn only when the streaks,
   * the masks or the photo change. The main pass's settings must be in place.
   */
  private buildStreaked(req: RenderRequest, region: Rect, on: boolean, forLights = false): void {
    const fx = req.params.effects
    const wanted =
      on &&
      (forLights ||
        (fx.streaks.glow ?? 0) > 0 || fx.halation > 0 || fx.bloom > 0 || fx.rim > 0 || fx.crunch > 0 || fx.halo > 0 || fx.structure > 0 ||
        calmWanted(fx))
    if (!wanted) {
      this.passSource = null
      this.passId = this.sourceId
      return
    }
    const gl = this.gl
    const u = this.uniforms
    // Drawn small for a draft: it runs the whole streak search once per pixel.
    const longSide = Math.min(req.draft ? DRAFT_PASS_SIZE : DETAIL_SIZE, Math.max(req.baseSize.width, req.baseSize.height))
    const size = workingSize(req.baseSize, longSide)
    const key = JSON.stringify([
      this.idOf(this.sourceId),
      req.baseSize,
      size,
      borderShape(req.params.border),
      // Not the light off the bars or the prism: neither is in this pass.
      { ...fx.streaks, glow: 0, glowRadius: 0, prism: 0, prismAngle: 0 },
      fx.masks,
      fx.maskUse,
      fx.shapeSpace,
      fx.shapeUnits,
    ])
    if (!this.streaked || this.streaked.width !== size.width || this.streaked.height !== size.height) {
      if (this.streaked) {
        gl.deleteTexture(this.streaked.texture)
        gl.deleteFramebuffer(this.streaked.framebuffer)
      }
      const texture = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(size.width, size.height))) + 1, gl.RGBA8, size.width, size.height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const framebuffer = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindTexture(gl.TEXTURE_2D, null)
      this.streaked = { texture, framebuffer, width: size.width, height: size.height }
      this.streakedKey = ''
    }
    if (key !== this.streakedKey) {
      const at = photoFrame(req.baseSize, req.params.border)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.streaked.framebuffer)
      gl.viewport(0, 0, size.width, size.height)
      // Upside down: the main pass's rows run top to bottom on the canvas,
      // and this texture's must run as the photo's do, for the passes.
      gl.uniform2f(u.uRegionOrigin, at.x, at.y + req.baseSize.height)
      gl.uniform2f(u.uRegionSize, req.baseSize.width, -req.baseSize.height)
      gl.uniform1f(u.uPixelate, 1)
      this.bindMatte()
      gl.uniform1i(u.uLinePass, 2)
      if (this.leanOn) this.drawLean(size.width, size.height)
      else this.drawStrips(size.width, size.height)
      gl.uniform1i(u.uLinePass, 0)
      gl.uniform2f(u.uRegionOrigin, region.x, region.y)
      gl.uniform2f(u.uRegionSize, region.width, region.height)
      gl.uniform1f(u.uPixelate, blockSize(fx))
      gl.uniform1f(u.uPixelKeep, keepLinesOf(fx))
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.activeTexture(gl.TEXTURE14)
      gl.bindTexture(gl.TEXTURE_2D, this.streaked.texture)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.bindTexture(gl.TEXTURE_2D, null)
      this.streakedKey = key
    }
    this.passSource = { texture: this.streaked.texture, size }
    this.passId = key
  }

  /** The streaked photo's alpha (how much is bars) as last read back, for withStreakBars. */
  private streakBars: { key: string; data: Uint8Array; width: number; height: number } | null = null
  /** Per mask layer with the bars put in: what it was made from, its pixels before, and after. */
  private barred: ({ layer: string; key: string; before: Uint8ClampedArray; after: Uint8ClampedArray } | undefined)[] = []

  /**
   * Lights behind a subject held behind the streaks (LitCopies.bars): the
   * streaks' bars, from the streaked photo's alpha (buildStreaked), put into
   * the light's mask layer, painted in as a selection's painting is (so its
   * key leaves them alone), and its even glow's field worked out again from
   * that. The light glows round the bars as round its subject. After the
   * layers (the streaked photo needs the masks), redone only when the
   * layer, its glow or the streaks change.
   */
  private withStreakBars(
    lit: LitCopies[],
    masks: MaskShape[],
    glowSpots: { spot: number; mask: number }[],
    glowBase: number,
    rects: Float32Array,
    spots: LeakSpot[],
    measure: { x: number; y: number; unit: number },
    photoAt: Rect,
    baseSize: Size,
  ): void {
    const barred = lit.filter((c) => c.bars)
    const store = this.maskLayers
    if (!barred.length || !this.streaked || this.passSource?.texture !== this.streaked.texture || !store.texture || !store.size) return
    const gl = this.gl
    if (this.streakBars?.key !== this.streakedKey) {
      const { width, height, framebuffer } = this.streaked
      const data = new Uint8Array(width * height * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      this.streakBars = { key: this.streakedKey, data, width, height }
    }
    const read = this.streakBars
    const size = store.size
    const upload = (layer: number, px: Uint8ClampedArray) => {
      gl.activeTexture(gl.TEXTURE0 + store.unit)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    }
    for (const c of barred) {
      const i = masks.indexOf(c.mask)
      const now = store.pixels?.[i]
      if (i < 0 || !now) continue
      const g = glowSpots.findIndex((x) => x.spot === c.spot)
      const key = JSON.stringify([store.keys[i], g >= 0 ? store.keys[glowBase + g] : null, read.key])
      const was = this.barred[i]
      // Drawn again since (or another one's pixels put in its place): from those.
      const fresh = !was || now !== was.after || was.layer !== store.keys[i]
      if (!fresh && was.key === key) continue
      const before = fresh ? (now instanceof OffscreenCanvas ? now.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, size, size).data : now) : was.before
      const after = new Uint8ClampedArray(before)
      const [left, top, side] = [rects[i * 4], rects[i * 4 + 1], rects[i * 4 + 2]]
      const kx = baseSize.width / photoAt.width
      const ky = baseSize.height / photoAt.height
      for (let y = 0; y < size; y++) {
        const by = ((top + ((y + 0.5) / size) * side) * measure.unit + measure.y - photoAt.y) * ky
        const ty = Math.floor((by / baseSize.height) * read.height)
        for (let x = 0; x < size; x++) {
          const o = (y * size + x) * 4
          if (ty < 0 || ty >= read.height) continue
          const bx = ((left + ((x + 0.5) / size) * side) * measure.unit + measure.x - photoAt.x) * kx
          const tx = Math.floor((bx / baseSize.width) * read.width)
          if (tx < 0 || tx >= read.width) continue
          const bar = read.data[(ty * read.width + tx) * 4 + 3]
          if (bar > after[o]) after[o] = bar
          if (bar > after[o + 1]) after[o + 1] = bar
        }
      }
      upload(i, after)
      ;(store.pixels ??= [])[i] = after
      this.barred[i] = { layer: store.keys[i], key, before, after }
      if (g >= 0) {
        const at = glowBase + g
        const s = spots[c.spot]
        const field = glowField(after, size, rects.subarray(i * 4, i * 4 + 3), { left: rects[at * 4], top: rects[at * 4 + 1], side: rects[at * 4 + 2] }, s.glow ?? 0, !!s.glowTail)
        upload(at, field)
        store.pixels[at] = field
      }
    }
  }

  /**
   * Shapes as images, one texture layer each — streak shapes and masks, each
   * in their own store: red is the inside, antialiased, green the same
   * blurred by the shape's feather. The shader
   * looks a point up here instead of testing it against every edge of the
   * outline, so outlines can have as many points as they need and cost the
   * same per pixel. Each layer covers its own shape's bounds (square, so the
   * blur stays round), and only layers whose shape changed are redrawn.
   * Coordinates are in the shapes' units (see shapeMeasure), the same for
   * a preview and the export, so both read the same layers.
   */
  private buildLayers(
    store: LayerStore,
    shapes: LayerShape[],
    measure: { x: number; y: number; unit: number },
    frame: Rect,
    keySource?: KeySource,
    /** The photo, for masks matched at the edge by colour (LayerShape.colourKey). */
    photoSource?: KeySource,
    /** The photo as shot, for those matched against it (LayerShape.asShot). */
    shotSource?: KeySource,
  ): { rects: Float32Array; reach: number[] } {
    const gl = this.gl
    const short = measure.unit
    const size = layerSide(shapes, measure, frame, Math.min(STREAK_LAYER_SIZE, this.maxSize))
    const rects = new Float32Array(Math.max(MAX_STREAKS, MAX_MASKS, shapes.length) * 4)
    const reach: number[] = []
    const depth = Math.max(1, shapes.length)
    if (!store.texture || store.depth !== depth || store.size !== size) {
      if (store.texture) gl.deleteTexture(store.texture)
      store.texture = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE0 + store.unit)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, size, size, depth)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      store.depth = depth
      store.size = size
      store.keys = []
      store.pixels = []
    }
    shapes.forEach((shape, i) => {
      // Straight lines between the points, as the overlay draws them: a
      // smooth curve through clicked corners bulged well off the edges
      // you drew, and a traced outline is dense enough to be smooth anyway.
      // Outlines are fractions of the photo (a leak shape's, of the print);
      // the layers are in shape units.
      const of = shape.sdf?.frame ?? frame
      const samples = shape.outline.map((p) => ({
        x: (of.x + p.x * of.width - measure.x) / short,
        y: (of.y + p.y * of.height - measure.y) / short,
      }))
      // With copies, the box round all of them (the shape itself among them, drawn first).
      const toUnits = (p: { x: number; y: number }) => ({ x: (of.x + p.x * of.width - measure.x) / short, y: (of.y + p.y * of.height - measure.y) / short })
      const moved = (pts: { x: number; y: number }[], copies: NonNullable<LayerShape['copies']>) =>
        copies.flatMap((c) => pts.map((p) => ({ x: c.to.x + c.m[0] * (p.x - c.from.x) + c.m[2] * (p.y - c.from.y), y: c.to.y + c.m[1] * (p.x - c.from.x) + c.m[3] * (p.y - c.from.y) })))
      const all = [
        ...samples,
        ...moved(samples, shape.copies ?? []),
        // Clipped copies: only the piece's outline goes round, the most of the shape that can be there.
        ...(shape.clippedCopies ?? []).flatMap((g) => moved(g.clip.map(toUnits), g.copies)),
        ...(shape.boxAll ? [toUnits({ x: 0, y: 0 }), toUnits({ x: 1, y: 1 })] : []),
        ...(shape.withLayers ?? []).flatMap((g) => {
          const pts = g.outline.map(toUnits)
          return [...(g.skipSelf ? [] : pts), ...moved(pts, g.copies)]
        }),
      ]
      const xs = all.map((p) => p.x)
      const ys = all.map((p) => p.y)
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      reach.push(Math.hypot(x1 - x0, y1 - y0) + 0.01)
      const feather = shape.feather
      const { left, top, side } = layerBox(x0, x1, y0, y1, feather, size)
      rects.set([left, top, side, side], i * 4)
      // How near counts as near for the look-back's closer scan (blue): one
      // step of it, the shape's run (fill) or trail length (trail) over 64.
      const near = shape.mode === 'trail' ? (shape.trailLength ?? 0) / 64 : shape.mode === 'fill' ? (x1 - x0 + y1 - y0) / 64 : 0
      // In short-side units, so a preview and an export at another size share layers.
      const keyed = shape.keyOn && keySource ? [shape.keyOn, shape.keyColour ?? null, sourceIdOf(keySource.image as object), keySource.frame] : null
      const matchTo = shape.asShot && shotSource ? shotSource : photoSource
      const coloured = shape.colourKey && matchTo ? [sourceIdOf(matchTo.image as object), matchTo.frame] : null
      const sdfKey = shape.sdf ? [shape.sdf.frame, shape.sdf.scale] : shape.glowFrom ? ['glow', store.keys[shape.glowFrom.layer] ?? '', shape.glowFrom.reach, shape.glowFrom.tail] : null
      const own = [size, (frame.x - measure.x) / short, (frame.y - measure.y) / short, frame.width / short, frame.height / short, feather, shape.mode, near, shape.outline, keyed, sdfKey, shape.raster ? rasterKey(shape.raster) : null, coloured]
      const key = JSON.stringify([
        ...own,
        shape.copies ?? null,
        !!shape.skipSelf,
        shape.clippedCopies ?? null,
        !!shape.boxAll,
        shape.solid ?? null,
        (shape.withLayers ?? []).map((g) => [store.keys[g.layer] ?? '', g.copies, g.skipSelf]),
      ])
      if (store.keys[i] === key) return
      store.keys[i] = key
      // Drawn already by another engine in this worker (the view's, a
      // thumbnail's, a snapshot's): the same pixels, uploaded again.
      const made = madeLayers.get(key)
      if (made) {
        madeLayers.delete(key)
        madeLayers.set(key, made)
        ;(store.pixels ??= [])[i] = made.pixels
        if (made.deepest !== undefined) {
          store.deepest ??= []
          store.deepest[i] = made.deepest
        }
        gl.activeTexture(gl.TEXTURE0 + store.unit)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        if (made.pixels instanceof OffscreenCanvas) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, made.pixels)
        else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, made.pixels)
        return
      }
      if (shape.glowFrom) {
        const g = shape.glowFrom
        const from = store.pixels?.[g.layer]
        const field = new Uint8ClampedArray(size * size * 4)
        if (from) {
          const src = from instanceof OffscreenCanvas ? from.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, size, size).data : from
          field.set(glowField(src, size, rects.subarray(g.layer * 4, g.layer * 4 + 3), { left, top, side }, g.reach, g.tail))
        }
        ;(store.pixels ??= [])[i] = field
        gl.activeTexture(gl.TEXTURE0 + store.unit)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, field)
        keepLayer(key, { pixels: field })
        return
      }
      if (shape.sdf) {
        // A leak shape: how far each point is inside or outside it, worked
        // out small (it is smooth) and laid into the layer smoothly. The
        // shader softens the edge itself, by the shape's own Edge.
        const N = SDF_WORK
        const small = new OffscreenCanvas(N, N)
        const sc = small.getContext('2d', { willReadFrequently: true })!
        const k = N / side
        const path = new Path2D()
        samples.forEach((p, j) => (j ? path.lineTo((p.x - left) * k, (p.y - top) * k) : path.moveTo((p.x - left) * k, (p.y - top) * k)))
        path.closePath()
        sc.fillStyle = '#fff'
        sc.fill(path, 'evenodd')
        const px = sc.getImageData(0, 0, N, N).data
        const inside = new Uint8Array(N * N)
        const outside = new Uint8Array(N * N)
        for (let j = 0; j < N * N; j++) {
          const on = px[j * 4] > 127
          inside[j] = on ? 1 : 0
          outside[j] = on ? 0 : 1
        }
        const toIn = distanceSquared(inside, N)
        const toOut = distanceSquared(outside, N)
        const cell = (side / N) * shape.sdf.scale
        const sdAt = new Float32Array(N * N)
        let deepest = 0
        for (let j = 0; j < N * N; j++) {
          sdAt[j] = inside[j] ? -(Math.sqrt(toOut[j]) - 0.5) * cell : (Math.sqrt(toIn[j]) - 0.5) * cell
          if (-sdAt[j] > deepest) deepest = -sdAt[j]
        }
        // Up to the layer's size in floats, then split into two bytes: the
        // bytes blended apart would round each on its own and lose the low one.
        const field = new ImageData(size, size)
        const f = (N - 1) / Math.max(size - 1, 1)
        for (let y = 0; y < size; y++) {
          const sy = y * f
          const y0 = Math.floor(sy)
          const y1 = Math.min(N - 1, y0 + 1)
          const ty = sy - y0
          for (let x = 0; x < size; x++) {
            const sx = x * f
            const x0 = Math.floor(sx)
            const x1 = Math.min(N - 1, x0 + 1)
            const tx = sx - x0
            const top0 = sdAt[y0 * N + x0] + (sdAt[y0 * N + x1] - sdAt[y0 * N + x0]) * tx
            const bot0 = sdAt[y1 * N + x0] + (sdAt[y1 * N + x1] - sdAt[y1 * N + x0]) * tx
            const sd = top0 + (bot0 - top0) * ty
            const enc = Math.round(Math.min(1, Math.max(0, (sd / SDF_RANGE) * 0.5 + 0.5)) * 65535)
            const o = (y * size + x) * 4
            field.data[o] = enc >> 8
            field.data[o + 1] = enc & 255
            field.data[o + 3] = 255
          }
        }
        store.deepest ??= []
        store.deepest[i] = Math.max(deepest, 0.002)
        gl.activeTexture(gl.TEXTURE0 + store.unit)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, field.data)
        keepLayer(key, { pixels: field.data, deepest: store.deepest[i] })
        return
      }
      // The shape itself, drawn in the box from left/top, side across.
      const drawShape = (left: number, top: number, side: number): OffscreenCanvas => {
        const canvas = new OffscreenCanvas(size, size)
        const ctx = canvas.getContext('2d')!
        const scale = size / side
        if (shape.raster) {
          // A selected subject: its cells, red, and the feather's ramp over
          // them, green; laid where the selection lies in the frame.
          const r = shape.raster
          const X = ((of.x + r.x * of.width - measure.x) / short - left) * scale
          const Y = ((of.y + r.y * of.height - measure.y) / short - top) * scale
          const W = ((r.width * of.width) / short) * scale
          const H = ((r.height * of.height) / short) * scale
          ctx.fillStyle = '#000'
          ctx.fillRect(0, 0, size, size)
          ctx.globalCompositeOperation = 'lighter'
          ctx.imageSmoothingEnabled = true
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(rasterLook(r).red, X, Y, W, H)
          ctx.drawImage(rasterRamp(r, (feather * scale) / Math.max(W / r.w, 1e-6)), X, Y, W, H)
        } else {
          const outline = new Path2D()
          samples.forEach((p, k) => {
            const x = (p.x - left) * scale
            const y = (p.y - top) * scale
            if (k) outline.lineTo(x, y)
            else outline.moveTo(x, y)
          })
          outline.closePath()
          // Opaque black first, then the channels added on top, so neither
          // channel's coverage ends up in the alpha.
          ctx.fillStyle = '#000'
          ctx.fillRect(0, 0, size, size)
          ctx.globalCompositeOperation = 'lighter'
          ctx.fillStyle = '#f00'
          ctx.fill(outline, 'evenodd')
          // Green: the feather's ramp, 0.5 on the outline, 1 a feather inside it
          // and 0 a feather outside, so the shader can place the soft edge
          // inside, across or outside the line.
          if (feather > 0) {
            ctx.imageSmoothingQuality = 'high'
            ctx.drawImage(featherRamp(outline, size, feather * scale), 0, 0, size, size)
          } else {
            ctx.fillStyle = '#0f0'
            ctx.fill(outline, 'evenodd')
          }
          // Blue: within a step of the edge the look-back is searching for — the
          // shape for a trail, its outside for a fill — so it scans closely there
          // and catches parts thinner than its step.
          if (near > 0) ctx.drawImage(nearEdge(outline, size, near * scale, shape.mode === 'fill'), 0, 0, size, size)
        }
        // Blue, for a keyed mask under a collage: the key's measure in the photo
        // as it was (see LayerShape.keyOn), the photo drawn as the layer sees it.
        if (shape.keyOn && keySource) {
          const photo = new OffscreenCanvas(size, size)
          const pc = photo.getContext('2d')!
          const pf = keySource.frame
          const k = (pf.width / keySource.size.width / short) * scale
          pc.imageSmoothingQuality = 'high'
          pc.setTransform(k, 0, 0, (pf.height / keySource.size.height / short) * scale, ((pf.x - measure.x) / short - left) * scale, ((pf.y - measure.y) / short - top) * scale)
          pc.drawImage(keySource.image as CanvasImageSource, 0, 0)
          const src = pc.getImageData(0, 0, size, size).data
          const layer = ctx.getImageData(0, 0, size, size)
          const out = layer.data
          // Around it: against what is round each pixel, the layer's cells being scale to the short side.
          const around = shape.keyOn === 'around' ? aroundValues(src, size, size, AROUND_REACH * scale) : null
          for (let q = 0; q < out.length; q += 4)
            out[q + 2] = Math.round((around ? around[q / 4] : keyValue(src[q] / 255, src[q + 1] / 255, src[q + 2] / 255, shape.keyOn, shape.keyColour)) * 255)
          ctx.putImageData(layer, 0, 0)
        }
        if (shape.colourKey && matchTo) {
          const pf = matchTo.frame
          const layer = ctx.getImageData(0, 0, size, size)
          colourKeyLayer(
            layer.data,
            size,
            matchTo.image,
            [(pf.width / matchTo.size.width / short) * scale, (pf.height / matchTo.size.height / short) * scale, ((pf.x - measure.x) / short - left) * scale, ((pf.y - measure.y) / short - top) * scale],
            feather * scale,
          )
          ctx.putImageData(layer, 0, 0)
        }
        return canvas
      }
      let drawn: OffscreenCanvas
      if (shape.copies?.length || shape.clippedCopies?.length || shape.withLayers?.length) {
        // With copies: the shape in a box of its own, kept apart from where
        // the copies are, so moving them or changing how many there are
        // stamps it again without drawing it again (its edge matched to the
        // photo, its feather: the most of a change, on a selected subject).
        const ownKey = JSON.stringify([...own, 'own'])
        const kept = madeLayers.get(ownKey)?.pixels
        const bx = samples.map((p) => p.x)
        const by = samples.map((p) => p.y)
        const ownBox = layerBox(Math.min(...bx), Math.max(...bx), Math.min(...by), Math.max(...by), feather, size)
        let shapeOnly: OffscreenCanvas
        if (kept instanceof OffscreenCanvas) madeLayers.delete(ownKey)
        keepLayer(ownKey, { pixels: (shapeOnly = kept instanceof OffscreenCanvas ? kept : drawShape(ownBox.left, ownBox.top, ownBox.side)) })
        drawn = stampCopies(shape.solid && !shape.raster ? repaint(shapeOnly, 'half') : shapeOnly, ownBox, shape.copies ?? [], !!shape.skipSelf, { left, top, side })
        if (shape.clippedCopies?.length) {
          const dc = drawn.getContext('2d')!
          // The context stampCopies left, still turned for its last copy.
          dc.setTransform(1, 0, 0, 1, 0, 0)
          dc.globalCompositeOperation = 'lighten'
          for (const g of shape.clippedCopies) {
            const clipped = clipLayer(shapeOnly, ownBox, g.clip.map(toUnits))
            const part = shape.solid ? repaint(clipped, 'in') : clipped
            dc.drawImage(stampCopies(part, ownBox, g.copies, true, { left, top, side }), 0, 0)
          }
        }
        for (const g of shape.withLayers ?? []) {
          const px = store.pixels?.[g.layer]
          if (!px) continue
          let src: OffscreenCanvas
          if (px instanceof OffscreenCanvas) src = px
          else {
            src = new OffscreenCanvas(size, size)
            src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), size, size), 0, 0)
          }
          const at = { left: rects[g.layer * 4], top: rects[g.layer * 4 + 1], side: rects[g.layer * 4 + 2] }
          const stamped = repaint(stampCopies(src, at, g.copies, g.skipSelf, { left, top, side }), shape.solid ? 'in' : 'half')
          const dc = drawn.getContext('2d')!
          dc.setTransform(1, 0, 0, 1, 0, 0)
          dc.globalCompositeOperation = 'lighten'
          dc.drawImage(stamped, 0, 0)
        }
      } else {
        drawn = drawShape(left, top, side)
        if (shape.solid && !shape.raster) drawn = repaint(drawn, 'half')
      }
      if (shape.solid && shape.solid.fill > 0) {
        // The photo's edges in the layer's texels: past them counts as more of the subject, so a gap open to the edge fills too.
        const [a, b] = [toUnits({ x: 0, y: 0 }), toUnits({ x: 1, y: 1 })]
        const tex = (u: number, o: number) => ((u - o) * size) / side
        drawn = fillGaps(drawn, (shape.solid.fill * size) / side, [tex(a.x, left), tex(a.y, top), tex(b.x, left), tex(b.y, top)])
      }
      gl.activeTexture(gl.TEXTURE0 + store.unit)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, store.texture)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, drawn)
      ;(store.pixels ??= [])[i] = drawn
      keepLayer(key, { pixels: drawn })
    })
    return { rects, reach }
  }

  dispose(): void {
    if (this.disposed) return
    const gl = this.gl
    if (this.lineTable) {
      gl.deleteTexture(this.lineTable.texture)
      gl.deleteFramebuffer(this.lineTable.framebuffer)
    }
    if (this.baseCache) gl.deleteTexture(this.baseCache.texture)
    this.freeRepeatTarget()
    if (this.grainCache) gl.deleteTexture(this.grainCache.texture)
    if (this.lutTexture) gl.deleteTexture(this.lutTexture)
    if (this.blank) gl.deleteTexture(this.blank)
    if (this.defectTexture) gl.deleteTexture(this.defectTexture)
    if (this.streakLayers.texture) gl.deleteTexture(this.streakLayers.texture)
    if (this.maskLayers.texture) gl.deleteTexture(this.maskLayers.texture)
    if (this.pathTexture) gl.deleteTexture(this.pathTexture)
    if (this.streaked) {
      gl.deleteTexture(this.streaked.texture)
      gl.deleteFramebuffer(this.streaked.framebuffer)
    }
    if (this.matte) {
      gl.deleteTexture(this.matte.back)
      gl.deleteTexture(this.matte.fore)
      this.matte.framebuffers.forEach((f) => gl.deleteFramebuffer(f))
    }
    for (const c of this.streakCache) {
      gl.deleteTexture(c.a)
      gl.deleteTexture(c.b)
      gl.deleteFramebuffer(c.framebuffer)
    }
    this.freeTileCache()
    this.freeLeanTargets()
    this.freeLeanLight()
    this.freePrismTarget()
    this.freeBlurTargets()
    if (this.stampBack) {
      gl.deleteTexture(this.stampBack.texture)
      gl.deleteFramebuffer(this.stampBack.framebuffer)
    }
    if (this.stampTexture) gl.deleteTexture(this.stampTexture)
    if (this.prismProgram) gl.deleteProgram(this.prismProgram)
    if (this.stampProgram) gl.deleteProgram(this.stampProgram)
    for (const p of Object.values(this.leans)) if (p) gl.deleteProgram(p)
    for (const b of Object.values(this.leanStarted)) {
      if (!b) continue
      gl.deleteProgram(b.program)
      gl.deleteShader(b.vs)
      gl.deleteShader(b.fs)
    }
    if (this.glowProgram) gl.deleteProgram(this.glowProgram)
    if (this.blurProgram) gl.deleteProgram(this.blurProgram)
    if (this.motionProgram) gl.deleteProgram(this.motionProgram)
    if (this.blurCoverTexture) gl.deleteTexture(this.blurCoverTexture)
    if (this.collageProgram) gl.deleteProgram(this.collageProgram)
    for (const t of this.collageTargets) {
      gl.deleteTexture(t.texture)
      gl.deleteFramebuffer(t.framebuffer)
    }
    for (const tex of this.collageTextures.values()) gl.deleteTexture(tex)
    this.disposeGlowTargets()
    gl.deleteVertexArray(this.vao)
    for (const v of Object.values(this.mains)) if (v) gl.deleteProgram(v.program)
    for (const b of Object.values(this.building)) if (b) gl.deleteProgram(b.program)
    this.disposed = true
    // The context itself let go now, not when it is collected: a browser
    // keeps only so many (16 in Chrome) and drops the oldest past that,
    // which can be the editor's own after enough exports.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/**
 * The border as the streaks, their matte and the streaked photo see it: its
 * size and shape, which place the photo in the print. Its colour, paper
 * texture and grain go on after those passes, so changing them (picking a
 * border colour) no longer runs the streaks' search again.
 */
function borderShape(b: RenderRequest['params']['border']): unknown {
  if (!b) return b
  const { colour: _c, texture: _t, grain: _g, ...shape } = b as unknown as Record<string, unknown>
  return shape
}

/**
 * The look's seeds mixed with the photo's own, so random detail — paper,
 * dust, surges — differs from photo to photo while staying fixed for each
 * one: the preview, its export and a batch all get the same pattern. Placed
 * things (leaks, streaks) keep their seeds: they were put there on purpose.
 */
/** BlendParams.pixelScale, or 1. */
function pixelScaleOf(params: BlendParams): number {
  const ps = params.pixelScale
  return ps && Number.isFinite(ps) && ps > 0 ? ps : 1
}

/**
 * A replaced photo's settings sized in pixels, in its own pixels: the grain,
 * the dither's cell and Pixel art's blocks as large as they were on the
 * photo the edit was made on (BlendParams.pixelScale).
 */
function inReferencePixels(params: BlendParams): BlendParams {
  const ps = pixelScaleOf(params)
  if (ps === 1) return params
  const fx = params.effects
  return {
    ...params,
    grainScale: params.grainScale * ps,
    effects: {
      ...fx,
      dither: { ...fx.dither, pixel: fx.dither.pixel * ps },
      pixelArt: { ...fx.pixelArt, pixelate: fx.pixelArt.pixelate * ps },
    },
    ...(params.border.pixel ? { border: { ...params.border, pixel: params.border.pixel * ps } } : {}),
  }
}

function withPhotoSeed(params: BlendParams, imageSeed: number | undefined): BlendParams {
  if (!imageSeed) return params
  const mix = (seed: number, salt: number) => (Math.abs(seed) + ((imageSeed * salt) >>> 0)) % 2 ** 31
  return {
    ...params,
    border: { ...params.border, seed: mix(params.border.seed, 1) },
    effects: {
      ...params.effects,
      defects: { ...params.effects.defects, seed: mix(params.effects.defects.seed, 7) },
      surge: { ...params.effects.surge, seed: mix(params.effects.surge.seed, 13) },
    },
  }
}

/** Where on the grain the photo starts, in base pixels: its own spot per photo. */
function grainShift(req: RenderRequest): [number, number] {
  const seed = req.imageSeed
  if (!seed) return [0, 0]
  // Whole grain tiles plus a fraction, so a stochastic tiler lands on new
  // lattice cells and a plain repeat on a new alignment. Kept under ~40 000 px
  // so float precision in the shader is untouched.
  const span = req.grainSize.width * Math.max(0.01, req.params.grainScale)
  const a = (seed % 9973) / 9973
  const b = (Math.floor(seed / 9973) % 9967) / 9967
  const tiles = Math.max(1, Math.floor(40000 / Math.max(1, span)))
  return [a * tiles * span, b * tiles * span]
}

/**
 * Shape layers already drawn, by their key, shared by every engine in this
 * worker: the view's engine, the thumbnails', a snapshot's. The newest few.
 */
const madeLayers = new Map<string, { pixels: OffscreenCanvas | Uint8ClampedArray; deepest?: number }>()
const KEEP_LAYERS = 8
function keepLayer(key: string, made: { pixels: OffscreenCanvas | Uint8ClampedArray; deepest?: number }) {
  madeLayers.set(key, made)
  while (madeLayers.size > KEEP_LAYERS) madeLayers.delete(madeLayers.keys().next().value!)
}

/**
 * How many texels a side the shape layers need: about one for each pixel of
 * the photo the largest shape spans (with room for its feather), in steps of
 * 256, between 512 and `max`. A layer drawn finer than the photo it is laid
 * on shows nothing more; on a 1.6 MP photo the fixed 2048 cost four times the
 * drawing for the same picture. It depends only on the photo and the shapes,
 * so the preview and the export of a photo use the same layers.
 */
function layerSide(shapes: LayerShape[], measure: { x: number; y: number; unit: number }, frame: Rect, max: number): number {
  let need = 0
  for (const shape of shapes) {
    const of = shape.sdf?.frame ?? frame
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (const p of shape.outline) {
      const x = of.x + p.x * of.width
      const y = of.y + p.y * of.height
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    // In print px: the span, plus the feather's room either side.
    const span = Math.max(x1 - x0, y1 - y0, 1) + shape.feather * measure.unit * 3
    need = Math.max(need, span * 1.15)
  }
  return Math.max(512, Math.min(max, Math.ceil(need / 256) * 256))
}

/** The id a repeat's copies' mask goes by (GrainEngine's copiesInFront), its repeat's id after it. */
const COPIES_ID = 'copies:'
/** A repeat's copies kept out of the Glow (copiesOffGlow), its id after it. */
const GLOW_COPIES_ID = 'glow-copies:'
/** A light's mask with its subject's repeated copies in it, and the streaks' bars (lightsOnCopies). */
export interface LitCopies {
  spot: number
  mask: MaskShape
  groups: { repeat: string; clip: MaskShape['outline'] }[]
  /** Repeats joined to it whole (LightShape.withRepeats): their piece's mask, at the piece and every copy. */
  pieces: { repeat: string; piece: MaskShape }[]
  /** The streaks' bars in it too (withStreakBars). */
  bars: boolean
  /** Gaps in it up to this wide filled (LightShape.fillGaps), fraction of the print's short side. */
  fill: number
}
/** A light's mask with its subject's repeated copies in it (lightsOnCopies). */
export const LIGHT_COPIES_ID = 'light-copies:'

/** Glow's masks with the copies of repeats set to keep it off among those it leaves (RepeatParams.glowOff); not where Glow is only inside masks. */
function withCopiesOffGlow(section: MaskSection, use: SectionMask | undefined, copies: { mask: MaskShape }[]): SectionMask | undefined {
  if (section !== 'light' || !copies.length || (use?.mode === 'only' && use.ids.length)) return use
  return { ids: [...(use?.mode === 'exclude' ? use.ids : []), ...copies.map((c) => c.mask.id)], mode: 'exclude' }
}

/**
 * The Streaks module's masks with Repeat's copies among those it keeps off,
 * so the copies stay in front of the streaks and no streak takes its colour
 * from them. Not where the streaks are only inside masks: there the copies
 * are as the rest of the photo.
 */
function withCopiesInFront(section: MaskSection, use: SectionMask | undefined, copies: { mask: MaskShape }[]): SectionMask | undefined {
  if (section !== 'streaks' || !copies.length || (use?.mode === 'only' && use.ids.length)) return use
  const ids = copies.map((c) => c.mask.id)
  return { ids: [...(use?.mode === 'exclude' ? use.ids : []), ...ids], mode: 'exclude' }
}

/**
 * A shape's layer drawn again at each copy (LayerShape.copies), its channels
 * each the most of any copy's there, so overlapping copies make one shape.
 * The shape is drawn in a box of its own (`at`), the layer round them all
 * (`box`), both in shape units.
 */
function stampCopies(
  shape: OffscreenCanvas,
  at: { left: number; top: number; side: number },
  copies: NonNullable<LayerShape['copies']>,
  skipSelf: boolean,
  box: { left: number; top: number; side: number },
): OffscreenCanvas {
  const size = shape.width
  const out = new OffscreenCanvas(size, shape.height)
  const oc = out.getContext('2d')!
  oc.fillStyle = '#000'
  oc.fillRect(0, 0, size, shape.height)
  oc.globalCompositeOperation = 'lighten'
  oc.imageSmoothingEnabled = true
  oc.imageSmoothingQuality = 'high'
  // The shape's texels to the layer's: shape units p = at + u / s0, the layer's (p - box) * s.
  const s = size / box.side
  const k = at.side / box.side
  if (!skipSelf) {
    oc.setTransform(k, 0, 0, k, (at.left - box.left) * s, (at.top - box.top) * s)
    oc.drawImage(shape, 0, 0)
  }
  for (const c of copies) {
    const [a, b, cc, d] = c.m
    // u' = to + m (u - from), in shape units.
    const ox = at.left - c.from.x
    const oy = at.top - c.from.y
    oc.setTransform(a * k, b * k, cc * k, d * k, (c.to.x - box.left + a * ox + cc * oy) * s, (c.to.y - box.top + b * ox + d * oy) * s)
    oc.drawImage(shape, 0, 0)
  }
  return out
}

/**
 * A mask layer's red as a selection's painting (see maskCover): 'half', all
 * of it let go to half (none painted; the green edge and the key decide);
 * 'in', painted in wherever it covers (its green), so no key cuts it, and
 * still out where it was painted out.
 */
function repaint(layer: OffscreenCanvas, how: 'half' | 'in'): OffscreenCanvas {
  const out = new OffscreenCanvas(layer.width, layer.height)
  const oc = out.getContext('2d', { willReadFrequently: true })!
  oc.drawImage(layer, 0, 0)
  const img = oc.getImageData(0, 0, out.width, out.height)
  const d = img.data
  for (let q = 0; q < d.length; q += 4) d[q] = how === 'half' ? 128 : d[q] < 30 ? 0 : d[q + 1]
  oc.putImageData(img, 0, 0)
  return out
}

/**
 * A mask layer with its gaps up to `wide` texels across filled (closed:
 * grown by half that, then shrunk back), what is filled painted in. Past
 * the photo's edges (`photo`, texels) counts as inside, so a gap open to
 * the edge (a doorway at the bottom) fills too. Worked out at most 512
 * across and only added to, so the edge it had stays sharp.
 */
function fillGaps(layer: OffscreenCanvas, wide: number, photo: [number, number, number, number]): OffscreenCanvas {
  const size = layer.width
  const N = Math.min(size, 512)
  const r = ((wide / 2) * N) / size
  if (r < 0.75) return layer
  const out = new OffscreenCanvas(size, size)
  const oc = out.getContext('2d', { willReadFrequently: true })!
  oc.drawImage(layer, 0, 0)
  const img = oc.getImageData(0, 0, size, size)
  const d = img.data
  const inside = new Uint8Array(N * N)
  const offPhoto = new Uint8Array(N * N)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = (Math.min(size - 1, Math.floor(((y + 0.5) * size) / N)) * size + Math.min(size - 1, Math.floor(((x + 0.5) * size) / N))) * 4
      const [px, py] = [((x + 0.5) * size) / N, ((y + 0.5) * size) / N]
      if (px < photo[0] || py < photo[1] || px > photo[2] || py > photo[3]) offPhoto[y * N + x] = 1
      else if (d[o] > 165 || (d[o] > 64 && d[o + 1] > 127)) inside[y * N + x] = 1
    }
  // Past the photo's edge, where the subject is near the edge there: more of it.
  const toSubject = distanceSquared(inside, N)
  const cell = [photo[0], photo[1], photo[2], photo[3]].map((v) => Math.min(N - 1, Math.max(0, Math.floor((v * N) / size))))
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (!offPhoto[y * N + x]) continue
      const cx = Math.min(cell[2], Math.max(cell[0], x))
      const cy = Math.min(cell[3], Math.max(cell[1], y))
      if (toSubject[cy * N + cx] <= 4 * r * r) inside[y * N + x] = 1
    }
  const toIn = distanceSquared(inside, N)
  const grown = new Uint8Array(N * N)
  for (let j = 0; j < N * N; j++) grown[j] = toIn[j] <= r * r ? 0 : 1
  // (grown holds what is outside it, for the distance back in)
  const toOut = distanceSquared(grown, N)
  const closed = new Float32Array(N * N)
  // Only what was not there, on the photo.
  for (let j = 0; j < N * N; j++) closed[j] = !grown[j] && toOut[j] > r * r && !inside[j] && !offPhoto[j] ? 1 : 0
  const f = (N - 1) / Math.max(size - 1, 1)
  for (let y = 0; y < size; y++) {
    const sy = y * f
    const y0 = Math.floor(sy)
    const y1 = Math.min(N - 1, y0 + 1)
    const ty = sy - y0
    for (let x = 0; x < size; x++) {
      const sx = x * f
      const x0 = Math.floor(sx)
      const x1 = Math.min(N - 1, x0 + 1)
      const tx = sx - x0
      const a = closed[y0 * N + x0] + (closed[y0 * N + x1] - closed[y0 * N + x0]) * tx
      const b = closed[y1 * N + x0] + (closed[y1 * N + x1] - closed[y1 * N + x0]) * tx
      const v = Math.round((a + (b - a) * ty) * 255)
      // Past the photo's edges it only helped: nothing is added there.
      if (!v || x + 0.5 < photo[0] || y + 0.5 < photo[1] || x + 0.5 > photo[2] || y + 0.5 > photo[3]) continue
      const o = (y * size + x) * 4
      if (v > d[o]) d[o] = v
      if (v > d[o + 1]) d[o + 1] = v
    }
  }
  oc.putImageData(img, 0, 0)
  return out
}

/**
 * A layer's pixels kept only inside `clip` (shape units; the layer over
 * `at`), black outside it.
 */
function clipLayer(layer: OffscreenCanvas, at: { left: number; top: number; side: number }, clip: { x: number; y: number }[]): OffscreenCanvas {
  const out = new OffscreenCanvas(layer.width, layer.height)
  const oc = out.getContext('2d')!
  oc.drawImage(layer, 0, 0)
  const s = layer.width / at.side
  const outside = new Path2D()
  outside.rect(0, 0, layer.width, layer.height)
  clip.forEach((p, k) => (k ? outside.lineTo((p.x - at.left) * s, (p.y - at.top) * s) : outside.moveTo((p.x - at.left) * s, (p.y - at.top) * s)))
  outside.closePath()
  oc.fillStyle = '#000'
  oc.fill(outside, 'evenodd')
  return out
}

/** A shape layer's box (shape units): square round x0..x1, y0..y1, with room for the feather's blur and a few texels so the edge never meets the border. */
function layerBox(x0: number, x1: number, y0: number, y1: number, feather: number, size: number): { left: number; top: number; side: number } {
  const span = Math.max(x1 - x0, y1 - y0, 1e-3)
  const pad = feather * 1.5 + (span * 6) / size
  const side = span + pad * 2
  return { left: (x0 + x1) / 2 - side / 2, top: (y0 + y1) / 2 - side / 2, side }
}

/**
 * A shape's feather ramp in the green channel over opaque black (so it can be
 * added onto a layer): its signed distance from the outline over the feather,
 * 0.5 on the line. Worked out at a lower resolution where the feather is wide
 * enough not to need the detail, which keeps a big feather quick to redraw;
 * the caller scales it back up, and a straight ramp scales up exactly.
 */
function featherRamp(outline: Path2D, size: number, feather: number): OffscreenCanvas {
  const res = Math.min(size, Math.max(256, Math.ceil((size * 32) / feather)))
  const canvas = new OffscreenCanvas(res, res)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, res, res)
  ctx.scale(res / size, res / size)
  ctx.fillStyle = '#fff'
  ctx.fill(outline, 'evenodd')
  const image = ctx.getImageData(0, 0, res, res)
  const cover = new Float32Array(res * res)
  for (let k = 0; k < cover.length; k++) cover[k] = image.data[k * 4] / 255
  const distance = signedDistance(cover, res, res)
  // Ramp per pixel of this canvas: the feather is `feather` layer pixels.
  const per = 0.5 / ((feather * res) / size)
  for (let k = 0; k < cover.length; k++) {
    image.data[k * 4] = 0
    image.data[k * 4 + 1] = Math.round(Math.min(1, Math.max(0, 0.5 + distance[k] * per)) * 255)
    image.data[k * 4 + 2] = 0
    image.data[k * 4 + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

/**
 * Where a look-back step could be about to miss the edge it is searching for:
 * the shape (or, for `outside`, everything but the shape) grown by `reach`
 * layer pixels, in the blue channel over opaque black. Worked out at a
 * quarter resolution and grown a little extra to cover that: it only has to
 * err towards "near".
 */
function nearEdge(outline: Path2D, size: number, reach: number, outside: boolean): OffscreenCanvas {
  const res = Math.max(64, size >> 2)
  const canvas = new OffscreenCanvas(res, res)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, res, res)
  ctx.scale(res / size, res / size)
  ctx.fillStyle = '#fff'
  ctx.fill(outline, 'evenodd')
  const image = ctx.getImageData(0, 0, res, res)
  const mask = new Uint8Array(res * res)
  for (let k = 0; k < mask.length; k++) mask[k] = (image.data[k * 4] > 8) !== outside ? 1 : 0
  const r = Math.ceil((reach * res) / size) + 2
  const grown = dilate(dilate(mask, res, res, r, 1, res), res, res, r, res, 1)
  for (let k = 0; k < grown.length; k++) image.data.set([0, 0, grown[k] ? 255 : 0, 255], k * 4)
  ctx.putImageData(image, 0, 0)
  return canvas
}

/** A 0/1 mask grown by `r` along lines (`step` apart within a line, `stride` between lines). */
function dilate(src: Uint8Array, len: number, lines: number, r: number, step: number, stride: number): Uint8Array {
  const out = new Uint8Array(src.length)
  for (let line = 0; line < lines; line++) {
    const base = line * stride
    // Fill within r of a set cell, looking back and then forward.
    let last = -Infinity
    for (let k = 0; k < len; k++) {
      if (src[base + k * step]) last = k
      if (k - last <= r) out[base + k * step] = 1
    }
    last = Infinity
    for (let k = len - 1; k >= 0; k--) {
      if (src[base + k * step]) last = k
      if (last - k <= r) out[base + k * step] = 1
    }
  }
  return out
}
