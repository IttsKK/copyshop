import { MAX_LEAK_SPOTS, type BlendParams, type ColourChoice, type EffectParams, type LeakSpot } from './types'

/**
 * A light: a shape drawn on the photo where light falls, lit evenly with a
 * soft edge, fading across itself away from the side it comes from. Not a
 * leak: no film breakup, and the grain is left as it is under it.
 */
export interface LightShape {
  id: string
  name: string
  /** Where it falls: points in fractions of the print, as leak shapes are. */
  outline: { x: number; y: number }[]
  /** A smooth curve through its points, or straight lines between them. */
  rounded: boolean
  colour: ColourChoice
  /** How bright, 0..3: added light, or for Colour only, how much it tints. */
  strength: number
  /** Its soft edge, fraction of the print's short side. Drawn lights only: a light from a mask has `soft`. */
  edge: number
  /**
   * From a mask: its edge softened by this much, fraction of the short side,
   * as a drawn light's is by `edge` (the mask itself, which other things may
   * use, stays as it is). Missing or 0: exactly the mask.
   */
  soft?: number
  /** How much it fades across itself, away from `angle`, 0 (even) .. 1 (to nothing). */
  falloff: number
  /** The side the light comes from, degrees: 0 from the right, -90 from the top. */
  angle: number
  /** Adds light, or only tints what is there. */
  mode: 'add' | 'tint'
  /** Off: kept, not drawn. Missing: on. */
  enabled?: boolean
  /** Shaped by a mask instead of its own outline (moved from Leaks). */
  mask?: string
  /**
   * With `mask`: a glow round the mask instead of the mask lit. Light comes
   * from its edge, brightest there, fading out over this far (fraction of
   * the short side), and only outside it: a light behind the building.
   */
  glow?: number
  /** A mask it stays behind (the building in front of it), or with `inside`, the only place it shows. */
  holdMask?: string | null
  holdInside?: boolean
  /** Only where there are no streaks: the streaks in front of it. */
  behindStreaks?: boolean
  /**
   * A light behind a subject (a glow round its mask): how much darker the
   * subject itself is made, 0..1, as it is against a bright light. 0 or
   * missing: as it is.
   */
  shade?: number
  /**
   * With a glow: bright at the subject's edge, falling off quickly into a
   * long faint tail, as light round a subject does, with a rim close round
   * it so thin parts (a mast, a railing) glow too. Missing (lights saved
   * before 1.9.0): an even ramp out to its reach, so they look as they did.
   */
  glowTail?: boolean
  /**
   * With a glow: how much it goes by distance from the subject's edge, 0..1.
   * 0 (or missing): by how much of the subject is near, so a big part glows
   * far and a small end (a bird's head, a leg) faintly; 1: the same glow all
   * round, as far from every part of its edge.
   */
  even?: number
  /**
   * With `mask`: the Repeats (by id) joined to its subject as one object,
   * each its piece and every copy, all in front of the light and glowed
   * round together (a building Repeat made taller). Missing: the Repeats
   * whose piece overlaps the subject, each only the part of the subject
   * inside its piece (lightRepeats).
   */
  withRepeats?: string[]
  /**
   * With `mask`: its subject taken as solid for the light, gaps in it up to
   * this wide (fraction of the short side) filled: see-through railings,
   * the sky between balconies. The mask itself stays as it is. 0 or
   * missing: exactly the mask.
   */
  fillGaps?: number
}

/**
 * The Repeats a light's subject is joined with (LightShape.withRepeats):
 * those chosen, each whole, or when none were chosen, those switched on
 * whose piece's box overlaps the subject's, each the subject's own part
 * inside its piece.
 */
export function lightRepeats(light: Pick<LightShape, 'mask' | 'withRepeats'>, fx: Pick<EffectParams, 'masks' | 'repeat'>): { id: string; whole: boolean }[] {
  const items = fx.repeat?.items ?? []
  // A light behind a Repeat's piece (Behind Repeat 1): that Repeat's copies always.
  const its = items.flatMap((r) => (r.id && light.mask && r.source === light.mask ? [{ id: r.id, whole: true }] : []))
  if (light.withRepeats) return [...its, ...light.withRepeats.filter((id) => items.some((r) => r.id === id && r.source !== light.mask)).map((id) => ({ id, whole: true }))]
  const own = light.mask ? fx.masks.find((m) => m.id === light.mask) : undefined
  if (!own || own.outline.length < 3) return its
  const box = (o: { x: number; y: number }[]) => [Math.min(...o.map((p) => p.x)), Math.max(...o.map((p) => p.x)), Math.min(...o.map((p) => p.y)), Math.max(...o.map((p) => p.y))]
  const [ax0, ax1, ay0, ay1] = box(own.outline)
  return items.flatMap((r) => {
    const piece = r.source ? fx.masks.find((m) => m.id === r.source) : undefined
    if (!r.id || r.enabled === false || !piece || piece.id === own.id || piece.outline.length < 3) return []
    const [bx0, bx1, by0, by1] = box(piece.outline)
    return bx0 < ax1 && bx1 > ax0 && by0 < ay1 && by1 > ay0 ? [{ id: r.id, whole: false }] : []
  }).concat(its)
}

export interface LightingParams {
  enabled: boolean
  lights: LightShape[]
}

export const MAX_LIGHTS = 6
/** A light behind a subject, as it starts: a soft glow round it, mostly as far from every part (a bird's head too), the subject a little darker. */
export const BACKLIGHT: Pick<LightShape, 'glow' | 'glowTail' | 'strength' | 'shade' | 'even' | 'fillGaps'> = { glow: 0.2, glowTail: true, strength: 0.35, shade: 0.25, even: 0.6, fillGaps: 0.01 }

export const DEFAULT_LIGHTING: LightingParams = { enabled: false, lights: [] }

export const DEFAULT_LIGHT: Omit<LightShape, 'id' | 'name' | 'outline'> = {
  rounded: true,
  colour: { source: 'manual', colour: [1, 0.82, 0.6] },
  strength: 0.8,
  edge: 0.04,
  falloff: 0,
  angle: -90,
  mode: 'add',
}

/** The lights drawn: on, with a shape and some strength. */
export function liveLights(p: BlendParams): LightShape[] {
  const L = p.effects.lighting
  if (!L?.enabled) return []
  return L.lights.filter((l) => l.enabled !== false && l.strength > 0 && (l.mask || l.outline.length >= 3)).slice(0, MAX_LIGHTS)
}

/**
 * The edit with its lights drawn as leaks are — the shapes, soft edge,
 * direction and colour all render the same way — before the leaks, which
 * keep their Amount in their own strength. The lights are marked so they
 * leave the grain alone and can tint only (LeakSpot.lightMode).
 */
export function withLighting(p: BlendParams): BlendParams {
  const lights = liveLights(p)
  if (!lights.length) return p
  const leaks = p.effects.leaks
  const leaksOn = p.modules.leaks !== false && leaks.amount > 0
  const fromLeaks: LeakSpot[] = leaksOn ? leaks.spots.map((s) => ({ ...s, strength: s.strength * leaks.amount })) : []
  const fromLights: LeakSpot[] = lights.map((l, i) => ({
    x: 0,
    y: 0,
    size: 0.05,
    stretch: 1,
    angle: l.angle,
    strength: l.strength,
    kind: 'light',
    colour: l.colour,
    ...(l.mask ? { mask: l.mask, ...(l.glow ? { glow: l.glow, ...(l.shade ? { shade: l.shade } : {}), ...(l.glowTail ? { glowTail: true } : {}), ...((l.even ?? 0) > 0 ? { even: Math.min(1, l.even!) } : {}) } : {}) } : { outline: l.outline, polygon: true, rounded: l.rounded }),
    texture: 0,
    // A light from a mask softens it by its own amount (LightShape.soft).
    edge: l.mask ? (l.soft ?? 0) : l.edge,
    falloff: l.falloff,
    seed: 101 + i,
    lightMode: l.mode,
    ...(l.mask && l.withRepeats ? { withRepeats: l.withRepeats } : {}),
    ...(l.mask && (l.fillGaps ?? 0) > 0 ? { fillGaps: l.fillGaps } : {}),
    ...(l.holdMask || l.behindStreaks ? { hold: { mask: l.holdMask ?? undefined, inside: !!l.holdInside, behindStreaks: !!l.behindStreaks } } : {}),
  }))
  return {
    ...p,
    modules: { ...p.modules, leaks: true },
    effects: { ...p.effects, leaks: { ...leaks, amount: 1, spots: [...fromLights, ...fromLeaks].slice(0, MAX_LEAK_SPOTS) } },
  }
}
