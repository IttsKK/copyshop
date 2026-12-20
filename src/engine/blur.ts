/**
 * Motion blur: the photo blurred the way it moves, as a slow shutter
 * draws it. Straight along a direction, spun round a point, zoomed out
 * from it, or along a wave. Where it is sharp is shaped as the photo
 * needs: the whole photo moves, or a band or a spot round the point stays
 * sharp, or an area of its own (a subject selected, a shape drawn or
 * painted), and its Mask row as any module's.
 *
 * It goes over the finished look (GrainEngine's drawBlur, as Prism does):
 * the colour, the streaks, the palette and the dither move with the photo,
 * and only the grain and dust are put back on top, sharp, with the paper
 * round a border left alone. Before the look (Dec 16-19), a gradient map
 * cut the smeared tones into hard bands of its colours. Two passes of the
 * same short program: the second blurs over the gap between the first
 * one's samples, so a long trail is smooth with few reads (Windows builds
 * small programs quickly; see streakLean.ts).
 */
import type { PieceCutter } from './repeat'
import type { EffectParams, MaskShape, Rect, Size } from './types'

// As maskShapes' maskOn (not imported: types.ts reads this file's defaults).
const maskOn = (m: MaskShape): boolean => m.enabled !== false

export type BlurKind = 'linear' | 'spin' | 'zoom' | 'wave'
export type BlurShape = 'whole' | 'band' | 'spot' | 'area'

export interface BlurParams {
  enabled: boolean
  /** How it moves: along a line, round the point, out from it, or along a wave. */
  kind: BlurKind
  /** 0..1: how long the trails are. */
  amount: number
  /** Straight and wave: the way it moves, degrees (0 to the right, 90 down). */
  angle: number
  /**
   * The point it spins round or zooms out from, and where a band or a spot
   * is: fractions of the shape frame (as the Kaleidoscope's centre).
   */
  x: number
  y: number
  /** Wave: how long one wave is, and how far it swings, in shares of the short side. */
  waveSize: number
  waveHeight: number
  /** Where it is sharp: nowhere, a band through the point, a spot round it, or an area of its own. */
  shape: BlurShape
  /** The band: the way it runs (degrees, 0 level) and how wide it is (share of the short side). */
  bandAngle: number
  bandWidth: number
  /** The spot: its radius, share of the short side. */
  spotSize: number
  /** 0..1: how soft the band's, the spot's or the area's edge is. */
  soft: number
  /** Inside: sharp inside the band, spot or area, blurred round it. Outside: the other way. */
  sharp: 'inside' | 'outside'
  /** Its own area (a mask it owns, or one from the Masks list), for shape 'area'. */
  area?: string
}

export const DEFAULT_BLUR: BlurParams = {
  enabled: false,
  kind: 'linear',
  amount: 0,
  angle: 0,
  x: 0.5,
  y: 0.5,
  waveSize: 0.12,
  waveHeight: 0.008,
  shape: 'whole',
  bandAngle: 0,
  bandWidth: 0.25,
  spotSize: 0.2,
  soft: 0.5,
  sharp: 'inside',
}

/** Where it starts when switched on: a medium straight blur over the whole photo. */
export const BLUR_START: Partial<BlurParams> = { amount: 0.4 }

export const blurOn = (b: BlurParams | undefined): b is BlurParams => !!b && b.enabled && b.amount > 0

/** The longest trails, at amount 1: straight and wave, in shares of the short side; spin in degrees; zoom, a share of the distance to the point. */
export const BLUR_MAX = { length: 0.3, spin: 15, zoom: 0.5 }

/** How soft an edge is, in shares of the short side, from `soft` 0..1. */
export const blurSoftness = (soft: number): number => 0.01 + soft * 0.4

const num = (v: unknown, fallback: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback)
const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback)

export function parseBlur(value: unknown): BlurParams {
  const b = (value ?? {}) as Record<string, unknown>
  const d = DEFAULT_BLUR
  return {
    enabled: typeof b.enabled === 'boolean' ? b.enabled : d.enabled,
    kind: pick(b.kind, ['linear', 'spin', 'zoom', 'wave'] as const, d.kind),
    amount: num(b.amount, d.amount, 0, 1),
    angle: num(b.angle, d.angle, -180, 180),
    x: num(b.x, d.x, -0.5, 1.5),
    y: num(b.y, d.y, -0.5, 1.5),
    waveSize: num(b.waveSize, d.waveSize, 0.01, 0.5),
    waveHeight: num(b.waveHeight, d.waveHeight, 0, 0.1),
    shape: pick(b.shape, ['whole', 'band', 'spot', 'area'] as const, d.shape),
    bandAngle: num(b.bandAngle, d.bandAngle, -90, 90),
    bandWidth: num(b.bandWidth, d.bandWidth, 0.01, 1.5),
    spotSize: num(b.spotSize, d.spotSize, 0.01, 1.5),
    soft: num(b.soft, d.soft, 0, 1),
    sharp: b.sharp === 'outside' ? 'outside' : 'inside',
    ...(typeof b.area === 'string' && b.area ? { area: b.area.slice(0, 80) } : {}),
  }
}

/** Its own area's mask, when it has one that is there and on. */
export function blurArea(b: BlurParams, masks: MaskShape[]): MaskShape | null {
  if (b.shape !== 'area' || !b.area) return null
  const m = masks.find((x) => x.id === b.area)
  return m && maskOn(m) ? m : null
}

/**
 * How much it blurs each cell of a grid over the photo, from what the
 * shader cannot work out itself: its own area (blurred outside it, or
 * inside), and its Mask row (only inside the row's masks, or everywhere
 * but). Null when neither is there: everywhere, as the shape says.
 * As bytes, an RGBA picture (red), ready to upload.
 */
export function blurCover(cutter: PieceCutter, b: BlurParams, fx: EffectParams): { w: number; h: number; bytes: Uint8Array } | null {
  const area = blurArea(b, fx.masks)
  const use = fx.maskUse?.blur
  const held = (use?.ids ?? []).map((id) => fx.masks.find((m) => m.id === id)).filter((m): m is MaskShape => !!m && maskOn(m))
  if (!area && !held.length) return null
  const { gw, gh } = cutter
  const n = gw * gh
  const v = new Float32Array(n).fill(1)
  if (area) {
    const a = cutter.coverGrid(area)
    for (let i = 0; i < n; i++) v[i] = b.sharp === 'inside' ? 1 - a[i] : a[i]
  }
  if (use && held.length) {
    const inside = new Float32Array(n)
    for (const m of held) {
      const c = cutter.coverGrid(m)
      for (let i = 0; i < n; i++) inside[i] = Math.max(inside[i], c[i])
    }
    for (let i = 0; i < n; i++) v[i] *= use.mode === 'only' ? inside[i] : 1 - inside[i]
  }
  const bytes = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = Math.round(Math.min(1, Math.max(0, v[i])) * 255)
    bytes[i * 4] = x
    bytes[i * 4 + 3] = 255
  }
  return { w: gw, h: gh, bytes }
}

/** The settings the blur program takes, worked out from the params and where the photo is. */
export interface BlurUniforms {
  kind: number
  /** Straight and wave: the trail's length in photo pixels; the way it goes. */
  length: number
  dir: [number, number]
  /** The point, photo pixels. */
  centre: [number, number]
  /** Spin: radians at full length. Zoom: the scale at full length (log). */
  spin: number
  zoom: number
  waveLength: number
  waveHeight: number
  shape: number
  bandNormal: [number, number]
  bandHalf: number
  spotRadius: number
  soft: number
  invert: number
  /** Samples weighed by how blurred they are themselves: an area kept sharp is not smeared into what is round it. */
  keepOut: number
}

/**
 * The uniforms for a photo `size` pixels, sitting at `photoAt` in the print
 * (print pixels), its shapes kept in `frame`. `unit` is the short side the
 * lengths are measured on (the whole photo's, on a crop), and `turn` the
 * crop's turn in degrees.
 */
export function blurUniforms(b: BlurParams, size: Size, frame: Rect, photoAt: Rect, unit: number, turn = 0, hasArea = false): BlurUniforms {
  const rad = Math.PI / 180
  const a = (b.angle + turn) * rad
  const band = (b.bandAngle + turn) * rad
  const cx = ((frame.x + b.x * frame.width - photoAt.x) / photoAt.width) * size.width
  const cy = ((frame.y + b.y * frame.height - photoAt.y) / photoAt.height) * size.height
  return {
    kind: ['linear', 'spin', 'zoom', 'wave'].indexOf(b.kind),
    length: b.amount * BLUR_MAX.length * unit,
    dir: [Math.cos(a), Math.sin(a)],
    centre: [cx, cy],
    spin: b.amount * BLUR_MAX.spin * rad,
    zoom: b.amount * BLUR_MAX.zoom,
    waveLength: Math.max(2, b.waveSize * unit),
    waveHeight: b.waveHeight * unit,
    shape: b.shape === 'band' ? 1 : b.shape === 'spot' ? 2 : 0,
    // Across the band: it runs along bandAngle.
    bandNormal: [-Math.sin(band), Math.cos(band)],
    bandHalf: (b.bandWidth * unit) / 2,
    spotRadius: b.spotSize * unit,
    soft: Math.max(1, blurSoftness(b.soft) * unit),
    invert: b.sharp === 'outside' ? 1 : 0,
    keepOut: hasArea && b.sharp === 'inside' ? 1 : 0,
  }
}

/** Reads along the trail per pass: two passes make it N² smooth. */
export const BLUR_TAPS = 24

/**
 * How far a pixel's trail reaches, in print pixels, over the picture shown
 * (`view`, print pixels; the photo at `photoAt`): what the look is drawn
 * past the picture's edge for it to read (extras.ts readPad). Both passes.
 */
export function blurReach(u: BlurUniforms, photoAt: Rect, view: Rect): number {
  const cx = photoAt.x + u.centre[0]
  const cy = photoAt.y + u.centre[1]
  const far = Math.max(
    ...[
      [view.x, view.y],
      [view.x + view.width, view.y],
      [view.x, view.y + view.height],
      [view.x + view.width, view.y + view.height],
    ].map(([x, y]) => Math.hypot(x - cx, y - cy)),
  )
  const one = u.kind === 1 ? far * Math.abs(u.spin) * 0.5 : u.kind === 2 ? far * (Math.exp(Math.abs(u.zoom) * 0.5) - 1) : u.length * 0.5 + (u.kind === 3 ? 2 * u.waveHeight : 0)
  return one * (1 + 1 / BLUR_TAPS) + 2
}

/**
 * Drawn from the look's picture (GrainEngine's post target, rows running up,
 * holding the print pixels uDraw: the picture shown and a margin): pass 1
 * blurs the look before its grain and dust (uSource) along the trail into a
 * target of the same size; pass 2 (uLast) blurs that over the gap between
 * its reads and puts the grain and dust back over it as they were (uFinished
 * less uUnder, here), onto the canvas or, with Prism after it, into a pair
 * of its own (outColor the finished picture, outUnder the blurred look).
 * Reads stay on the photo, and the paper round it keeps its own pixels.
 */
export const BLUR_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uUnder;
uniform sampler2D uFinished;
uniform int uLast;
uniform sampler2D uCover;   // red: how much it blurs here (its area, its Mask row), on the photo
uniform int uCoverOn;
uniform ivec2 uMargin;      // the source's texel under this pixel's first
uniform vec2 uTarget;       // the source's size, texels
uniform vec4 uDraw;         // the print pixels the source holds: origin, size
uniform vec4 uPhoto;        // the photo in the print: origin, size
uniform vec2 uPerPx;        // print pixels per texel
uniform vec2 uSize;         // the photo in pixels
uniform int uKind;          // 0 straight, 1 spin, 2 zoom, 3 wave
uniform float uLength;
uniform vec2 uDir;
uniform vec2 uCentre;       // photo pixels
uniform float uSpin;
uniform float uZoom;
uniform float uWaveLength;
uniform float uWaveHeight;
uniform int uShape;         // 0 whole, 1 band, 2 spot
uniform vec2 uBandNormal;
uniform float uBandHalf;
uniform float uSpotRadius;
uniform float uSoft;
uniform float uInvert;
uniform float uKeepOut;
uniform float uPart;        // 1: the whole trail; 1/N: the gap between the first pass's reads
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outUnder;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

// How much it blurs at a point (photo pixels): 0 sharp, 1 the whole trail.
float blurAt(vec2 p) {
  float w = 1.0;
  if (uShape == 1) w = smoothstep(uBandHalf, uBandHalf + uSoft, abs(dot(p - uCentre, uBandNormal)));
  else if (uShape == 2) w = smoothstep(uSpotRadius, uSpotRadius + uSoft, length(p - uCentre));
  if (uShape != 0) w = mix(w, 1.0 - w, uInvert);
  if (uCoverOn == 1) w *= texture(uCover, clamp(p / uSize, 0.0, 1.0)).r;
  return w;
}

// Where along its trail a point is at s (-0.5..0.5 of the whole trail).
vec2 trail(vec2 p, float s) {
  if (uKind == 1) {
    float a = uSpin * s;
    vec2 d = p - uCentre;
    return uCentre + vec2(cos(a) * d.x - sin(a) * d.y, sin(a) * d.x + cos(a) * d.y);
  }
  if (uKind == 2) return uCentre + (p - uCentre) * exp(uZoom * s);
  vec2 q = p + uDir * (uLength * s);
  if (uKind == 3) {
    float k = 6.2831853 / uWaveLength;
    float at = dot(p, uDir) * k;
    q += vec2(-uDir.y, uDir.x) * uWaveHeight * (sin(at + uLength * s * k) - sin(at));
  }
  return q;
}

// The source at a point of the photo (photo pixels), kept a texel in from its edge (the one on it is part paper).
vec3 read(vec2 q) {
  vec2 inset = 1.5 * max(uPerPx, vec2(1.0));
  vec2 p = clamp(q + uPhoto.xy, uPhoto.xy + inset, uPhoto.xy + uPhoto.zw - inset);
  vec2 uv = (p - uDraw.xy) / uDraw.zw;
  return textureLod(uSource, vec2(uv.x, 1.0 - uv.y), 0.0).rgb;
}

void main() {
  vec2 texel = gl_FragCoord.xy + vec2(uMargin);
  ivec2 ti = ivec2(texel);
  vec4 src = texelFetch(uSource, ti, 0);
  vec2 printPx = vec2(uDraw.x + texel.x / uTarget.x * uDraw.z, uDraw.y + (1.0 - texel.y / uTarget.y) * uDraw.w);
  vec2 p = printPx - uPhoto.xy;
  bool onPhoto = p.x >= 0.0 && p.y >= 0.0 && p.x <= uPhoto.z && p.y <= uPhoto.w;
  float w = onPhoto ? blurAt(p) * uPart : 0.0;
  vec3 col = src.rgb;
  if (w > 0.0005) {
    vec3 sum = vec3(0.0);
    float total = 0.0;
    // The count hidden from the compiler (uShape is never below 0): Windows' FXC unrolls a fixed loop, blurAt inlined in every copy.
    for (int i = 0; i < ${BLUR_TAPS} + min(uShape, 0); i++) {
      float s = ((float(i) + 0.5) / ${BLUR_TAPS}.0 - 0.5) * w;
      vec2 q = trail(p, s);
      // An area kept sharp is not smeared into what is round it.
      float k = uKeepOut > 0.0 ? mix(1.0, blurAt(q), uKeepOut) : 1.0;
      sum += toLinear(read(q)) * k;
      total += k;
    }
    if (total > 0.001) col = clamp(toSrgb(sum / total), 0.0, 1.0);
  }
  if (uLast == 0) {
    outColor = vec4(col, 1.0);
    outUnder = vec4(col, 1.0);
    return;
  }
  vec3 finished = texelFetch(uFinished, ti, 0).rgb;
  vec3 under = texelFetch(uUnder, ti, 0).rgb;
  // The paper keeps its own pixels; on the photo the grain and dust go back over the blur as they were here.
  outColor = vec4(onPhoto ? clamp(col + finished - under, 0.0, 1.0) : finished, 1.0);
  outUnder = vec4(onPhoto ? col : under, 1.0);
}`
