import { HISTORY_STORE, get, put, remove } from './db'
import { applyOps, editOps, storedOps, storeState, type Op, type StoredState } from './editDiff'
import { DEFAULT_OUTPUT, PRESET_SCHEMA_VERSION, parsePreset, type PresetDoc } from './presets'
import { hydrateGrainSource, type GrainSource, type SerializedGrainSource } from '../sources/GrainSource'
import { LOOKS, NONE_LOOK, type Look } from '../ui/looks'
import type { EditState } from '../ui/history'
import type { OpenMark, StepEntry } from '../ui/historySteps'
import { OLDEST } from '../ui/historySteps'
import { wholeTitle } from '../ui/historyLabels'

/**
 * Each photo's History, kept beside its edit (photoEdits.ts) under the
 * photo's SHA-256, as darktable keeps a history stack: open the photo again,
 * after a restart too, and its steps are there to go back to.
 *
 * Not the edits themselves, only what each step changed (editDiff.ts), taken
 * from the edit as it is saved: the photo's saved edit is the row it is at,
 * and the rows before and after are its changes undone and redone one by
 * one. A fingerprint of that edit is kept with them. Changed while the
 * photo is not open, from the Library or on a linked phone, the change is a
 * step on top (noteOutsideChange); opened with an edit that differs any
 * other way (an older version of the app, a save cut short), the steps no
 * longer lead to it and the photo starts a History of its own.
 *
 * A store of its own, so reading edits, sending them to the phone and
 * bundling them never reads it. It stays on this computer.
 */

/** How many steps are kept for a photo… */
export const HISTORY_STEPS = 100
/** …and how much they may take (their changes as JSON), whichever comes first. Older steps go into the oldest row kept. */
export const HISTORY_BYTES = 1_000_000

export interface SavedRow {
  title: string
  label: string
  at: number
  named: boolean
  /** Up to `current`, the change from this row's edit back to the row before's; after it, from the row before's to this row's. */
  ops: Op[]
}

export interface SavedHistory {
  /** The photo's SHA-256. */
  id: string
  v: 1
  /** The edit at row `current` (editFingerprint): the photo's saved edit, if nothing changed it elsewhere. */
  fp: string
  /** The row the edit is at; rows after it were undone. */
  current: number
  /** Row 0: the photo as first opened, or, once older steps were dropped, as far back as it goes. */
  first: { title: string; at: number }
  trimmed: boolean
  /** Where each earlier time the photo was open began. */
  opens: OpenMark[]
  /** Rows 1 to n. */
  rows: SavedRow[]
  savedAt: number
}

/** The open photo's history, as useEditHistory holds it. */
export interface LiveHistory {
  past: StepEntry<EditState>[]
  future: StepEntry<EditState>[]
  /** The edit at the current row. */
  last: EditState
  opened: string
  openedAt: number
  trimmed: boolean
  opens: OpenMark[]
}

/* ------------------------------------------------------------ fingerprints */

/** JSON with sorted keys: two equal edits read the same whatever order they were built in. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  )
}

/** FNV-1a, 64 bits as two halves, and the length. */
function hashText(s: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x811c9dc5 ^ 0x5bd1e995) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}-${s.length}`
}

/**
 * An edit's fingerprint, as it reads once saved and opened again: put
 * through what saving and opening put it through, so the edit in the app
 * and the one read back from its record match. Its settings and grain
 * only: which recipe is marked as in use is not the edit (and None opens as
 * no recipe marked).
 */
export function editFingerprint(blend: EditState['blend'], grain: SerializedGrainSource): string {
  let doc: PresetDoc
  try {
    doc = parsePreset(JSON.parse(JSON.stringify({ schemaVersion: PRESET_SCHEMA_VERSION, name: '', grainSource: grain, blend, output: DEFAULT_OUTPUT })))
  } catch {
    return ''
  }
  return hashText(stableJson({ blend: doc.blend, grain: doc.grainSource }))
}

const fingerprints = new WeakMap<EditState, string>()
/** The fingerprint of an edit as the app holds it ('' before its grain is in). */
export function stateFingerprint(s: EditState): string {
  if (!s.source) return ''
  let fp = fingerprints.get(s)
  if (fp === undefined) {
    fp = editFingerprint(s.blend, s.source.serialize())
    fingerprints.set(s, fp)
  }
  return fp
}

/* --------------------------------------------------------- packing, caps */

const opsCache = new WeakMap<EditState, WeakMap<EditState, Op[]>>()
/** The change from one edit to another, worked out once for the pair. */
function opsBetween(from: EditState, to: EditState): Op[] {
  let byTo = opsCache.get(from)
  if (!byTo) opsCache.set(from, (byTo = new WeakMap()))
  let ops = byTo.get(to)
  if (!ops) byTo.set(to, (ops = editOps(from, to)))
  return ops
}

const sizes = new WeakMap<Op[], number>()
const rowBytes = (r: SavedRow): number => {
  let n = sizes.get(r.ops)
  if (n === undefined) sizes.set(r.ops, (n = JSON.stringify(r.ops).length))
  return n + r.title.length + r.label.length + 64
}

/**
 * Within HISTORY_STEPS and HISTORY_BYTES: the oldest steps go first, into
 * the oldest row kept, so there is always an edit to start from; steps
 * undone go from the newest end once only those are left. Null if nothing
 * is left.
 */
export function capHistory(saved: SavedHistory, steps = HISTORY_STEPS, bytes = HISTORY_BYTES): SavedHistory | null {
  const { rows, current } = saved
  const size = rows.map(rowBytes)
  let total = size.reduce((a, b) => a + b, 0)
  let lo = 0
  let hi = rows.length
  while (hi > lo && (hi - lo > steps || total > bytes)) {
    if (lo < current) total -= size[lo++]
    else total -= size[--hi]
  }
  if (hi === lo) return null
  if (lo === 0 && hi === rows.length) return saved
  const kept = rows.slice(lo, hi)
  const opens = saved.opens.map((m) => ({ ...m, row: Math.min(m.row - lo, kept.length) })).filter((m) => m.row >= 0)
  return {
    ...saved,
    current: current - lo,
    first: lo > 0 ? { title: OLDEST, at: rows[lo - 1].at } : saved.first,
    trimmed: saved.trimmed || lo > 0,
    opens,
    rows: kept,
  }
}

/** The open photo's history as it is kept: its steps' changes from the edit it is at. Null if it has no steps. */
export function packHistory(sha: string, h: LiveHistory, steps = HISTORY_STEPS, bytes = HISTORY_BYTES): SavedHistory | null {
  const n = h.past.length + h.future.length
  const fp = stateFingerprint(h.last)
  if (!n || !fp) return null
  const later = h.future.slice().reverse()
  const states = [...h.past.map((e) => e.state), h.last, ...later.map((e) => e.state)]
  const c = h.past.length
  const rows = [...h.past, ...later].map((e, i): SavedRow => {
    const k = i + 1
    return { title: e.title, label: e.label, at: e.at, named: e.named, ops: k <= c ? opsBetween(states[k], states[k - 1]) : opsBetween(states[k - 1], states[k]) }
  })
  return capHistory(
    {
      id: sha,
      v: 1,
      fp,
      current: c,
      first: { title: h.opened, at: h.openedAt },
      trimmed: h.trimmed,
      // One mark a row (the latest): a photo opened and only looked at adds none of its own.
      opens: [...new Map(h.opens.filter((m) => m.row <= n).map((m) => [m.row, m] as const)).values()],
      rows,
      savedAt: Date.now(),
    },
    steps,
    bytes,
  )
}

/**
 * A kept history back as the app holds one, from `anchor`, the photo's
 * edit as it opened: each row's edit worked out from the one beside it,
 * sharing what did not change. Null if `anchor` is not the edit it was kept
 * with.
 */
export async function unpackHistory(
  saved: SavedHistory,
  anchor: EditState,
  hydrate: (s: SerializedGrainSource) => Promise<GrainSource> = hydrateGrainSource,
): Promise<Omit<LiveHistory, 'last'> | null> {
  const n = saved.rows.length
  const c = saved.current
  if (saved.v !== 1 || !Number.isInteger(c) || c < 0 || c > n || !saved.fp || saved.fp !== stateFingerprint(anchor)) return null
  const stored: StoredState[] = new Array(n + 1)
  stored[c] = storeState(anchor)
  try {
    for (let k = c; k >= 1; k--) stored[k - 1] = applyOps(stored[k], saved.rows[k - 1].ops)
    for (let k = c + 1; k <= n; k++) stored[k] = applyOps(stored[k - 1], saved.rows[k - 1].ops)
  } catch {
    return null
  }
  const sources = new Map<string, GrainSource | null>([[JSON.stringify(stored[c].source), anchor.source]])
  const sourceFor = async (s: SerializedGrainSource | null): Promise<GrainSource | null> => {
    const key = JSON.stringify(s)
    if (!sources.has(key)) sources.set(key, s ? await hydrate(s).catch(() => anchor.source) : null)
    return sources.get(key) ?? anchor.source
  }
  const looks = new Map<string, Look>([NONE_LOOK, ...LOOKS].map((l) => [l.id, l]))
  if (anchor.look) looks.set(anchor.look.id, anchor.look)
  const states: EditState[] = new Array(n + 1)
  for (let k = 0; k <= n; k++) {
    const s = stored[k]
    states[k] =
      k === c
        ? anchor
        : { blend: s.blend, source: await sourceFor(s.source), output: s.output, look: s.look ? (looks.get(s.look) ?? null) : null, presetId: s.presetId ?? '' }
  }
  const entry = (k: number): StepEntry<EditState> => {
    const r = saved.rows[k - 1]
    return { state: states[k], title: r.title, label: r.label, at: r.at, named: !!r.named }
  }
  const past: StepEntry<EditState>[] = []
  for (let k = 1; k <= c; k++) past.push({ ...entry(k), state: states[k - 1] })
  const future: StepEntry<EditState>[] = []
  for (let k = n; k > c; k--) future.push(entry(k))
  return {
    past,
    future,
    opened: saved.first.title,
    openedAt: saved.first.at,
    trimmed: saved.trimmed,
    // Marks among steps undone stay: a new step moves them to where it begins (observe).
    opens: saved.opens.filter((m) => m.row >= 0 && m.row <= n),
  }
}

/* ------------------------------------------------------------------ store */

const isSaved = (r: unknown): r is SavedHistory => {
  const s = r as SavedHistory
  return !!s && s.v === 1 && typeof s.fp === 'string' && Array.isArray(s.rows) && Array.isArray(s.opens) && !!s.first
}

export async function loadHistory(sha: string): Promise<SavedHistory | null> {
  const r = await get<unknown>(HISTORY_STORE, sha).catch(() => undefined)
  return isSaved(r) ? r : null
}

export const saveHistory = (saved: SavedHistory): Promise<unknown> => put(HISTORY_STORE, saved)

export const removeHistory = (sha: string): Promise<unknown> => remove(HISTORY_STORE, sha).catch(() => undefined)

/** The photo open in the editor: its history is the editor's to keep (see noteOutsideChange). */
let openSha: string | null = null
export const setOpenHistory = (sha: string | null): void => {
  openSha = sha
}

/** An edit as kept, as its record has it: what a change made elsewhere is told with. */
export interface KeptEdit {
  doc: { blend: unknown; grainSource: unknown; schemaVersion?: unknown }
  lookId: string | null
  presetId: string
}

/** An edit record as kept (photoEdits.ts, or one from a phone), its doc unread; null if it has none. */
export function keptOf(r: Record<string, unknown> | null | undefined): KeptEdit | null {
  const doc = r?.doc as KeptEdit['doc'] | undefined
  if (!doc || typeof doc !== 'object') return null
  return { doc, lookId: typeof r!.lookId === 'string' ? r!.lookId : null, presetId: typeof r!.presetId === 'string' ? r!.presetId : '' }
}

/** A kept edit as the app reads it back (parsePreset, from its own version): what the photo opens with. */
function keptState(e: KeptEdit): StoredState | null {
  try {
    const version = typeof e.doc.schemaVersion === 'number' ? e.doc.schemaVersion : PRESET_SCHEMA_VERSION
    const doc = parsePreset(JSON.parse(JSON.stringify({ schemaVersion: version, name: '', grainSource: e.doc.grainSource, blend: e.doc.blend, output: DEFAULT_OUTPUT })))
    return { blend: doc.blend, source: doc.grainSource, output: DEFAULT_OUTPUT, look: e.lookId, presetId: e.presetId }
  } catch {
    return null
  }
}

const keptFingerprint = (s: StoredState): string => editFingerprint(s.blend, s.source!)

/**
 * A photo's edit changed while it is not open (from the Library, or on a
 * linked phone): a step on top of its kept History, named by `phrase` as
 * the same change is named on the photo open ("the Tide recipe"), so going
 * back from it puts back what was there. Steps undone before it go, as
 * after any new step. A History kept for another edit than `before` (or
 * with no edit before) is let go: its steps no longer lead to this one.
 */
export async function noteOutsideChange(sha: string, before: KeptEdit | null, after: KeptEdit | null, phrase: string): Promise<void> {
  if (sha === openSha) return
  const saved = await loadHistory(sha)
  if (!saved) return
  const was = before && keptState(before)
  const now = after && keptState(after)
  if (!was || !now || saved.fp !== keptFingerprint(was)) {
    await removeHistory(sha)
    return
  }
  const back = storedOps(now, was)
  if (!back.length) return
  const rows = saved.rows.slice(0, saved.current)
  rows.push({ title: wholeTitle(phrase), label: phrase, at: Date.now(), named: true, ops: back })
  const next = capHistory({
    ...saved,
    fp: keptFingerprint(now),
    current: rows.length,
    opens: saved.opens.filter((m) => m.row <= saved.current),
    rows,
    savedAt: Date.now(),
  })
  if (next) await saveHistory(next)
  else await removeHistory(sha)
}
