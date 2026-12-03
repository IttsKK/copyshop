import { DEFAULT_GRADE, type GradeParams } from './types'

/**
 * The grade's settings, by the module that sets them. Colour pop and Split
 * tone were in Colour until Dec 2026; they keep their settings in the grade,
 * and each module resets, counts as in use and is described by its own.
 */
export const POP_FIELDS = ['isolateAmount', 'isolateColour', 'isolateWidth', 'popAmount', 'popKeep', 'popColour', 'restColour'] as const satisfies readonly (keyof GradeParams)[]
export const SPLIT_FIELDS = ['shadowTint', 'shadowAmount', 'highlightTint', 'highlightAmount', 'across'] as const satisfies readonly (keyof GradeParams)[]

/** Colour's own: everything in the grade that is not Colour pop's or Split tone's (the palette, Overall, picked colours). */
export const COLOUR_FIELDS = (Object.keys({ ...DEFAULT_GRADE, recipe: 0, picks: 0 }) as (keyof GradeParams)[]).filter(
  (k) => !(POP_FIELDS as readonly string[]).includes(k) && !(SPLIT_FIELDS as readonly string[]).includes(k),
)

/** Colour pop does something: a colour picked out, changed or the rest faded. */
export const popSet = (g: GradeParams) => g.isolateAmount > 0 || g.popAmount > 0 || (g.popKeep > 0 && g.mapAmount > 0)

/** Split tone does something: a tint on the dark or light tones, or across the photo. */
export const splitSet = (g: GradeParams) =>
  g.shadowAmount > 0 || g.highlightAmount > 0 || acrossSet(g)

/** Across nudges something: either end warmer, cooler, greener or more magenta. */
export const acrossSet = (g: GradeParams) => !!g.across && [g.across.start, g.across.end].some((e) => e.warmth !== 0 || e.tint !== 0)

/** `g` with `fields` as `from` has them (a missing one, such as Across, missing). */
export function withFields(g: GradeParams, from: GradeParams, fields: readonly (keyof GradeParams)[]): GradeParams {
  const out = { ...g } as Record<string, unknown>
  for (const k of fields) {
    if (from[k] === undefined) delete out[k]
    else out[k] = from[k]
  }
  return out as unknown as GradeParams
}

/** `g` with `fields` back to how a new edit has them. */
export const resetFields = (g: GradeParams, fields: readonly (keyof GradeParams)[]) => withFields(g, DEFAULT_GRADE, fields)
