import type { SerializedGrainSource } from '../sources/GrainSource'
import type { EditState } from '../ui/history'

/**
 * An edit's changes as paths: what a timelapse records for each change
 * (timelapses.ts) and what a photo's saved History keeps for each step
 * (editHistory.ts). A slider's step is a path and a number, a few bytes.
 */

/** A change: the path to a setting and its new value; a third element 1 means it was removed. */
export type Op = [(string | number)[], unknown] | [(string | number)[], null, 1]

/** An edit as stored: everything plain data, the grain and look by what names them. */
export interface StoredState {
  blend: EditState['blend']
  source: SerializedGrainSource | null
  output: EditState['output']
  look: string | null
  presetId: string
}

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** What changed from a to b, as paths. Unchanged parts are the same objects, so they cost nothing to pass over. */
export function diffInto(a: unknown, b: unknown, path: (string | number)[], out: Op[]): void {
  if (a === b) return
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < b.length; i++) diffInto(a[i], b[i], [...path, i], out)
    return
  }
  if (isPlain(a) && isPlain(b)) {
    for (const k of Object.keys(b)) {
      if (b[k] === undefined) {
        if (a[k] !== undefined) out.push([[...path, k], null, 1])
      } else diffInto(a[k], b[k], [...path, k], out)
    }
    for (const k of Object.keys(a)) if (!(k in b) && a[k] !== undefined) out.push([[...path, k], null, 1])
    return
  }
  // Numbers that only differ past what is worth keeping are the same.
  if (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9) return
  out.push([path, b === undefined ? null : b])
}

/** The value with the one at `path` replaced: new objects along the path, everything else shared. */
export function setIn(obj: unknown, path: (string | number)[], value: unknown, del: boolean): unknown {
  if (!path.length) return value
  const [k, ...rest] = path
  if (Array.isArray(obj)) {
    const copy = obj.slice()
    copy[k as number] = setIn(copy[k as number], rest, value, del)
    return copy
  }
  const copy: Record<string, unknown> = { ...(isPlain(obj) ? obj : {}) }
  if (del && !rest.length) delete copy[k as string]
  else copy[k as string] = setIn(copy[k as string], rest, value, del)
  return copy
}

export const storeState = (s: EditState): StoredState => ({
  blend: s.blend,
  source: s.source?.serialize() ?? null,
  output: s.output,
  look: s.look?.id ?? null,
  presetId: s.presetId,
})

/** What changed from one edit to another, as the app holds them. */
export function editOps(from: EditState, to: EditState): Op[] {
  const ops: Op[] = []
  if (from.source !== to.source) ops.push([['source'], to.source?.serialize() ?? null])
  if (from.look !== to.look) ops.push([['look'], to.look?.id ?? null])
  if (from.presetId !== to.presetId) ops.push([['presetId'], to.presetId])
  diffInto(from.blend, to.blend, ['blend'], ops)
  diffInto(from.output, to.output, ['output'], ops)
  return ops
}

/** What changed from one stored edit to another. */
export function storedOps(from: StoredState, to: StoredState): Op[] {
  const ops: Op[] = []
  if (JSON.stringify(from.source) !== JSON.stringify(to.source)) ops.push([['source'], to.source])
  if (from.look !== to.look) ops.push([['look'], to.look])
  if (from.presetId !== to.presetId) ops.push([['presetId'], to.presetId])
  diffInto(from.blend, to.blend, ['blend'], ops)
  diffInto(from.output, to.output, ['output'], ops)
  return ops
}

/** A stored edit with changes made to it; what they leave alone stays the same objects. */
export function applyOps(state: StoredState, ops: readonly Op[]): StoredState {
  let next = state
  for (const op of ops) next = setIn(next, op[0], op[1], op[2] === 1) as StoredState
  return next
}
