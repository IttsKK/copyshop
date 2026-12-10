import { DEFAULT_BLEND_PARAMS, type BlendParams, type GradeParams } from '../engine/types'
import { borderCarriesColour } from '../engine/borderPapers'
import { COLOUR_FIELDS, POP_FIELDS, SPLIT_FIELDS, resetFields, withFields } from '../engine/gradeParts'
import type { SerializedGrainSource } from '../sources/GrainSource'
import { META_STORE, PART_STORE, get, getAll, newId, put, remove } from './db'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'
import { BUILT_IN_PARTS } from './partBuiltins'

/**
 * Section presets: a saved Grain, Colour, Tone, Light, Leaks or Border on its
 * own. Each kind owns a fixed set of settings, so saving one needs no choices
 * and applying one changes that section only — a border preset cannot alter
 * the grain, and a look preset no longer touches the border.
 *
 * Applied by merging into the current settings and passing the result through
 * parsePreset, so a part saved by an older build is validated and migrated the
 * same way a whole preset is.
 */
export type PartKind =
  | 'grain'
  | 'colour'
  | 'stock'
  | 'pop'
  | 'split'
  | 'tone'
  | 'light'
  | 'edges'
  | 'solarize'
  | 'leaks'
  | 'border'
  | 'lens'
  | 'prism'
  | 'stamp'
  | 'mono'
  | 'dither'
  | 'pixel'
  | 'palette'
  | 'glass'
  | 'halftone'
  | 'surface'
  | 'dust'
  | 'surge'

export const PART_LABELS: Record<PartKind, string> = {
  grain: 'grain',
  colour: 'colour',
  stock: 'film stock',
  pop: 'colour pop',
  split: 'split tone',
  tone: 'tone',
  light: 'glow',
  edges: 'edges',
  solarize: 'solarize',
  leaks: 'leaks',
  border: 'border',
  lens: 'lens',
  prism: 'prism',
  stamp: 'date stamp',
  mono: 'black & white',
  dither: 'dither',
  pixel: 'pixel art',
  palette: 'palette',
  glass: 'glass',
  halftone: 'halftone',
  surface: 'surface',
  dust: 'dust & scratches',
  surge: 'surge marks',
}

type Effects = BlendParams['effects']

/**
 * Which settings each kind owns: top-level blend keys, effect keys, settings
 * within the grade (Colour, Colour pop and Split tone share it), its module switch.
 */
export const OWNS: Record<
  PartKind,
  { blend: (keyof BlendParams)[]; effects: (keyof Effects)[]; grade?: readonly (keyof GradeParams)[]; module?: keyof BlendParams['modules']; source?: true }
> = {
  grain: {
    source: true,
    blend: ['amount', 'blendMode', 'colorSpace', 'tiling', 'grainScale', 'grainRotation', 'chroma', 'softness', 'plateNormalise', 'plateFlatten', 'plateSampling', 'response', 'responseMode', 'layerSpread', 'grainFollowsColour'],
    effects: [],
    module: 'grain',
  },
  // Colour's presets saved before Film stock, Colour pop and Split tone left it carry the whole grade and the stock: applied, they set those too.
  colour: { blend: [], effects: [], grade: COLOUR_FIELDS, module: 'colour' },
  stock: { blend: [], effects: ['stock'], module: 'stock' },
  pop: { blend: [], effects: [], grade: POP_FIELDS, module: 'pop' },
  split: { blend: [], effects: [], grade: SPLIT_FIELDS, module: 'split' },
  tone: { blend: [], effects: ['exposure', 'fade', 'shoulder', 'vignette', 'structure', 'structureRadius'], module: 'tone' },
  // The glow's colour is set in Glow now; older colour presets that carry it still set it.
  light: { blend: [], effects: ['halation', 'bloom', 'glowThreshold', 'glowFit', 'glowRadius', 'glowColour'], module: 'light' },
  edges: { blend: [], effects: ['rim', 'rimRadius', 'crunch'], module: 'edges' },
  solarize: { blend: [], effects: ['solarize', 'solarizeFrom', 'halo', 'haloRadius'], module: 'solarize' },
  leaks: { blend: [], effects: ['leaks'], module: 'leaks' },
  border: { blend: ['border'], effects: [], module: 'border' },
  lens: { blend: [], effects: ['lens'] },
  prism: { blend: [], effects: ['prism'] },
  stamp: { blend: [], effects: ['stamp'] },
  mono: { blend: [], effects: ['mono'] },
  dither: { blend: [], effects: ['dither'] },
  pixel: { blend: [], effects: ['pixelArt'] },
  palette: { blend: [], effects: ['palette'] },
  glass: { blend: [], effects: ['glass'] },
  halftone: { blend: [], effects: ['halftone'] },
  surface: { blend: [], effects: ['surface'] },
  dust: { blend: [], effects: ['defects'], module: 'defects' },
  surge: { blend: [], effects: ['surge'], module: 'surge' },
}

export interface PartData {
  /** The settings' version when saved (PRESET_SCHEMA_VERSION); missing: before 6. */
  schemaVersion?: number
  grainSource?: SerializedGrainSource
  blend: Partial<Omit<BlendParams, 'effects' | 'modules'>> & {
    effects?: Partial<Effects>
    modules?: Partial<BlendParams['modules']>
  }
}

export interface StoredPart {
  id: string
  kind: PartKind
  name: string
  data: PartData
  updatedAt: number
  /** Built-in parts ship with the app and cannot be deleted. */
  builtIn?: boolean
}

export function extractPart(kind: PartKind, blend: BlendParams, source: SerializedGrainSource | null): PartData {
  const own = OWNS[kind]
  const out: PartData = { schemaVersion: PRESET_SCHEMA_VERSION, blend: {} }
  for (const k of own.blend) (out.blend as Record<string, unknown>)[k] = structuredClone(blend[k])
  if (own.effects.length || own.grade) {
    out.blend.effects = {}
    for (const k of own.effects) (out.blend.effects as unknown as Record<string, unknown>)[k] = structuredClone(blend.effects[k])
    // Its settings in the grade only; one it has none of (no Across, no recipe) as null, so applying it clears it.
    if (own.grade) out.blend.effects.grade = Object.fromEntries(own.grade.map((k) => [k, blend.effects.grade[k] === undefined ? null : structuredClone(blend.effects.grade[k])])) as unknown as GradeParams
  }
  if (own.module) out.blend.modules = { [own.module]: blend.modules[own.module] }
  if (own.source && source) out.grainSource = structuredClone(source)
  return out
}

/** The current settings with this part's settings put in, validated. */
export function applyPart(
  part: PartData,
  blend: BlendParams,
  source: SerializedGrainSource,
): { blend: BlendParams; grainSource: SerializedGrainSource } {
  const effects = { ...blend.effects, ...(part.blend.effects ?? {}) }
  // A part's grade is laid over the edit's (one owning some of the grade, as Split tone's, leaves the rest);
  // null takes a setting away (no Across).
  if (part.blend.effects?.grade) {
    const g = { ...blend.effects.grade, ...part.blend.effects.grade } as Record<string, unknown>
    for (const k of Object.keys(g)) if (g[k] === null) delete g[k]
    effects.grade = g as unknown as GradeParams
  }
  // A Pixel art preset from before Palette left it (Dec 2026) carries its palette in Pixel art's settings:
  // read from there (parsePalette), in place of the edit's.
  const oldPalette = (part.blend.effects?.pixelArt as { palette?: unknown } | undefined)?.palette
  if (!part.blend.effects?.palette && typeof oldPalette === 'string' && oldPalette !== 'off') delete (effects as Partial<Effects>).palette
  // The date the stamp prints is the photo's, not the part's.
  if (part.blend.effects?.stamp) effects.stamp = { ...effects.stamp, date: blend.effects.stamp.date }
  const merged = {
    ...blend,
    ...part.blend,
    effects,
    modules: { ...blend.modules, ...(part.blend.modules ?? {}) },
    // A saved border in one flat colour picked for its photo leaves this photo's colour as it is (borderCarriesColour).
    ...(part.blend.border && !borderCarriesColour(part.blend.border) ? { border: { ...part.blend.border, colour: blend.border.colour } } : {}),
  }
  const doc = parsePreset({
    // An old part brings old settings up to date (parsePreset); only one that
    // carries the colour has any to bring, and the rest of the edit is current.
    schemaVersion: part.schemaVersion ?? (part.blend.effects?.grade ? 5 : PRESET_SCHEMA_VERSION),
    name: 'part',
    grainSource: part.grainSource ?? source,
    blend: merged,
    output: {},
  })
  return { blend: doc.blend, grainSource: doc.grainSource }
}

/**
 * This kind's settings back to their defaults, everything else as it is —
 * a section's reset button. Its on/off switch stays as it was.
 */
export function resetPart(kind: PartKind, blend: BlendParams): BlendParams {
  const own = OWNS[kind]
  const out: BlendParams = { ...blend, effects: { ...blend.effects } }
  const d = DEFAULT_BLEND_PARAMS
  for (const k of own.blend) (out as unknown as Record<string, unknown>)[k] = d[k]
  for (const k of own.effects) {
    const was = blend.effects[k] as unknown
    const def = d.effects[k] as unknown
    // Settings kept with their own switch (enabled) keep it, as the rest do.
    const keepOn = def && typeof def === 'object' && was && typeof was === 'object' && 'enabled' in (was as object)
    ;(out.effects as unknown as Record<string, unknown>)[k] = keepOn ? { ...(def as object), enabled: (was as { enabled: boolean }).enabled } : def
  }
  if (own.grade) out.effects.grade = resetFields(blend.effects.grade, own.grade)
  return out
}

/** Only this kind's settings of `blend`, for keeping across a look change. */
export function keepPart(kind: PartKind, from: BlendParams, into: BlendParams): BlendParams {
  const own = OWNS[kind]
  const out: BlendParams = { ...into, effects: { ...into.effects }, modules: { ...into.modules } }
  for (const k of own.blend) (out as unknown as Record<string, unknown>)[k] = from[k]
  for (const k of own.effects) (out.effects as unknown as Record<string, unknown>)[k] = from.effects[k]
  if (own.grade) out.effects.grade = withFields(into.effects.grade, from.effects.grade, own.grade)
  if (own.module) out.modules[own.module] = from.modules[own.module]
  return out
}

export async function listParts(kind: PartKind): Promise<StoredPart[]> {
  const mine = (await getAll<StoredPart>(PART_STORE)).filter((p) => p.kind === kind)
  mine.sort((a, b) => a.name.localeCompare(b.name))
  return [...BUILT_IN_PARTS.filter((p) => p.kind === kind), ...mine]
}

/** Saved module presets changed (one saved, renamed or deleted): lists of them shown elsewhere read them again. */
export const PARTS_CHANGED = 'grain:parts-changed'
const partsChanged = () => typeof window !== 'undefined' && window.dispatchEvent(new Event(PARTS_CHANGED))

export async function savePart(kind: PartKind, name: string, data: PartData, id?: string): Promise<StoredPart> {
  const part: StoredPart = { id: id ?? newId('part'), kind, name, data, updatedAt: Date.now() }
  await put(PART_STORE, part)
  partsChanged()
  return part
}

/** Presets removed here lately (`updatedAt`: when), so a linked phone removes them too (presetSync.ts). */
export interface PartsGone {
  id: 'parts-gone'
  gone: { id: string; kind: PartKind; name: string; updatedAt: number; gone: true }[]
}
export const partsGone = async (): Promise<PartsGone> => (await get<PartsGone>(META_STORE, 'parts-gone')) ?? { id: 'parts-gone', gone: [] }

export async function deletePart(id: string): Promise<void> {
  const part = await get<StoredPart>(PART_STORE, id)
  await remove(PART_STORE, id)
  if (part && !part.builtIn && Object.prototype.hasOwnProperty.call(OWNS, part.kind)) {
    const had = await partsGone()
    const at = Date.now()
    await put<PartsGone>(META_STORE, { id: 'parts-gone', gone: [...had.gone.filter((g) => g.id !== id && at - g.updatedAt < 180 * 864e5), { id, kind: part.kind, name: part.name, updatedAt: at, gone: true }] })
  }
  partsChanged()
}

/**
 * What is placed on one photo rather than part of a look: streaks (their
 * shapes carry their style), masks and which sections use them, and the
 * collage. Drawn round things in one picture, they mean nothing on another,
 * so a look is saved without them unless asked, applying a look keeps the
 * photo's own, and snapshots can leave them as they are now.
 */
export function placedOf(b: BlendParams): Pick<BlendParams['effects'], 'streaks' | 'masks' | 'maskUse' | 'collage' | 'shapeSpace' | 'shapeUnits' | 'base' | 'double' | 'crop' | 'repeat' | 'kaleido' | 'recolour' | 'lighting' | 'glass'> {
  const e = b.effects
  // The base photo's corrections, a second exposure, the crop, Repeat
  // (copies of a piece of this photo), the Kaleidoscope (its centre and part), the lighting placed round its streaks
  // and masks, and glass (usually drawn over part of it) are this photo's
  // too: a recipe never changes them.
  return { streaks: e.streaks, masks: e.masks, maskUse: e.maskUse, collage: e.collage, shapeSpace: e.shapeSpace, shapeUnits: e.shapeUnits, base: e.base, double: e.double, crop: e.crop, repeat: e.repeat, kaleido: e.kaleido, recolour: e.recolour, lighting: e.lighting, glass: e.glass }
}

/** `into` with `from`'s placed things. The date the stamp prints is the photo's, so it stays too. */
export function withPlaced(from: BlendParams, into: BlendParams): BlendParams {
  return { ...into, effects: { ...into.effects, ...placedOf(from), stamp: { ...into.effects.stamp, date: from.effects.stamp.date } } }
}

/**
 * What belongs to the photo rather than the look, kept when a look or preset
 * is applied: the border, and what is placed on the photo — streaks, masks,
 * the collage (see placedOf) — unless the look was saved with its own.
 */
export function keepOwn(from: BlendParams, into: BlendParams, lookHasPlaced = false): BlendParams {
  const out = keepPart('border', from, into)
  return lookHasPlaced ? out : withPlaced(from, out)
}

/** None placed: what a look is saved as unless asked to include them. */
export function withoutPlaced(b: BlendParams): BlendParams {
  return withPlaced(DEFAULT_BLEND_PARAMS, b)
}

/** Whether anything is placed on the photo. */
export function hasPlaced(b: BlendParams): boolean {
  const e = b.effects
  return e.streaks.shapes.length > 0 || e.masks.length > 0 || e.collage.pieces.length > 0
}
