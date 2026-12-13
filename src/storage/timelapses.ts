import { get, getAll, put, remove, TIMELAPSE_DATA_STORE, TIMELAPSE_STORE } from './db'
import { hydrateGrainSource, type GrainSource, type SerializedGrainSource } from '../sources/GrainSource'
import { LOOKS } from '../ui/looks'
import type { EditState } from '../ui/history'
import { sameFocus, type TimelapseFocus, type TimelapseFrame } from '../ui/timelapse'
import { editOps, setIn, storeState, type Op, type StoredState } from './editDiff'

/**
 * Timelapses on disk. Each time a photo is open is one take: the edit as it
 * was when it opened, then for every change after it only what changed — the
 * settings' paths and their new values, a few bytes for a slider's step —
 * one line each, gzipped. An hour of editing is a few hundred kilobytes.
 *
 * The listing (TimelapseMeta) is kept apart from the changes, so the panel
 * lists a photo's takes without reading any of them.
 */

export interface TimelapseMeta {
  id: string
  photoName: string
  /** SHA-256 of the photo's file: its takes are found by this, renamed or not. */
  photoSha: string
  /** When the take began, epoch ms. */
  started: number
  updated: number
  changes: number
  /** How long it covers, ms. */
  ms: number
  /** Made up from a finished edit by an earlier version, not recorded: labelled so. */
  made?: boolean
}

interface DataRecord {
  id: string
  data: Blob
  /** 'gzip', or 'none' where the browser cannot compress. */
  encoding: 'gzip' | 'none'
}

/** The first line of a take: the edit in full. */
export function headerLine(state: EditState, focus: TimelapseFocus | null = null): string {
  return JSON.stringify({ v: 1, state: storeState(state), focus })
}

/** One change's line: when (ms into the take) and what changed. */
export function changeLine(
  t: number,
  from: EditState,
  to: EditState,
  fromFocus: TimelapseFocus | null = null,
  toFocus: TimelapseFocus | null = null,
): string {
  // The shape being edited is kept beside the edit, under its own name.
  const ops: Op[] = sameFocus(fromFocus, toFocus) ? [] : [[['@focus'], toFocus ?? null]]
  ops.push(...editOps(from, to))
  return JSON.stringify([Math.round(t), ops])
}

async function compress(text: string): Promise<{ data: Blob; encoding: DataRecord['encoding'] }> {
  if (typeof CompressionStream === 'undefined') return { data: new Blob([text]), encoding: 'none' }
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return { data: await new Response(stream).blob(), encoding: 'gzip' }
}

async function decompress(rec: DataRecord): Promise<string> {
  if (rec.encoding !== 'gzip') return rec.data.text()
  return new Response(rec.data.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** Save a take: its listing and its lines. */
export async function saveTake(meta: TimelapseMeta, lines: string[]): Promise<void> {
  const { data, encoding } = await compress(lines.join('\n'))
  await put<DataRecord>(TIMELAPSE_DATA_STORE, { id: meta.id, data, encoding })
  await put(TIMELAPSE_STORE, meta)
}

/** A photo's takes, oldest first. */
export async function listTakes(photoSha: string): Promise<TimelapseMeta[]> {
  const all = await getAll<TimelapseMeta>(TIMELAPSE_STORE)
  return all.filter((m) => m.photoSha === photoSha).sort((a, b) => a.started - b.started)
}

export async function deleteTake(id: string): Promise<void> {
  await remove(TIMELAPSE_DATA_STORE, id)
  await remove(TIMELAPSE_STORE, id)
}

/**
 * A take back as frames, each an edit as the app holds one. Unchanged parts
 * stay the same objects from frame to frame, as they were when recorded, and
 * each grain is hydrated once.
 */
export async function loadTake(id: string): Promise<TimelapseFrame[]> {
  const rec = await get<DataRecord>(TIMELAPSE_DATA_STORE, id)
  if (!rec) throw new Error('That recording is missing.')
  return framesFromLines((await decompress(rec)).split('\n').filter(Boolean))
}

/** A take's lines (see headerLine, changeLine) back as frames. */
export async function framesFromLines(lines: string[]): Promise<TimelapseFrame[]> {
  const head = JSON.parse(lines[0]) as { v: number; state: StoredState; focus?: TimelapseFocus | null }
  let focus = head.focus ?? null
  const sources = new Map<string, GrainSource | null>()
  const sourceFor = async (s: SerializedGrainSource | null) => {
    if (!s) return null
    const key = JSON.stringify(s)
    if (!sources.has(key)) sources.set(key, await hydrateGrainSource(s).catch(() => null))
    return sources.get(key)!
  }
  const looks = new Map(LOOKS.map((l) => [l.id, l]))
  const live = async (s: StoredState, prev: EditState | null): Promise<EditState> => ({
    blend: s.blend,
    source: prev && s.source === null ? prev.source : await sourceFor(s.source),
    output: s.output,
    look: s.look ? (looks.get(s.look) ?? null) : null,
    presetId: s.presetId,
  })
  let state = head.state
  let current = await live(state, null)
  const frames: TimelapseFrame[] = [{ t: 0, state: current, focus }]
  for (const line of lines.slice(1)) {
    const [t, ops] = JSON.parse(line) as [number, Op[]]
    let next: StoredState = state
    for (const op of ops) {
      if (op[0][0] === '@focus') focus = (op[1] as TimelapseFocus | null) ?? null
      else next = setIn(next, op[0], op[1], op[2] === 1) as StoredState
    }
    const changedSource = ops.some((op) => op[0][0] === 'source')
    // Only what changed is made anew; the rest is the frame before's.
    current = {
      blend: next.blend,
      source: changedSource ? await sourceFor(next.source) : current.source,
      output: next.output,
      look: next.look ? (looks.get(next.look) ?? null) : null,
      presetId: next.presetId,
    }
    state = next
    frames.push({ t, state: current, focus })
  }
  return frames
}
