import { META_STORE, PART_STORE, getAll, put, remove } from '../storage/db'
import { OWNS, PARTS_CHANGED, partsGone, type PartData, type PartKind, type PartsGone, type StoredPart } from '../storage/parts'

/**
 * Your own saved module presets (a border, a grain, a dither you like) kept
 * the same on the computer and a linked phone. Each side sends its whole list
 * when it changes (a few KB), with the ones removed; the newer of two wins.
 * The same file is in the phone app.
 */

/** A saved preset as it goes across; `gone`: removed then (`updatedAt`). */
export interface SyncPreset {
  id: string
  kind: PartKind
  name: string
  data?: PartData
  updatedAt: number
  gone?: true
}

/** A removed preset is told this long, so a device away for a while still hears. */
export const GONE_KEPT_MS = 180 * 24 * 60 * 60 * 1000

/** A kind both sides keep presets of (a desktop module's own part). */
export const syncable = (kind: string): kind is PartKind => Object.prototype.hasOwnProperty.call(OWNS, kind)

/** The presets that came in that are newer than ours (or new to us): to save, or to remove where `gone`. */
export function newerIn(mine: SyncPreset[], incoming: unknown): SyncPreset[] {
  if (!Array.isArray(incoming)) return []
  const have = new Map(mine.map((p) => [p.id, p]))
  const out: SyncPreset[] = []
  for (const raw of incoming) {
    const p = raw as Partial<SyncPreset> | null
    if (!p || typeof p.id !== 'string' || typeof p.kind !== 'string' || !syncable(p.kind) || typeof p.updatedAt !== 'number') continue
    if (!p.gone && (typeof p.name !== 'string' || !p.data || typeof p.data !== 'object' || typeof p.data.blend !== 'object')) continue
    const ours = have.get(p.id)
    if (ours && ours.updatedAt >= p.updatedAt) continue
    // Removed somewhere we never had it: nothing to do (and nothing to tell).
    if (p.gone && !ours) continue
    out.push(p.gone ? { id: p.id, kind: p.kind, name: p.name ?? '', updatedAt: p.updatedAt, gone: true } : (p as SyncPreset))
  }
  return out
}

/** The removals still worth telling (`at` within GONE_KEPT_MS). */
export const recentGone = (gone: SyncPreset[], now = Date.now()): SyncPreset[] => gone.filter((g) => now - g.updatedAt < GONE_KEPT_MS)

/** One string for a list, the same whatever its order: sent again only when it changes. */
export const listKey = (list: SyncPreset[]): string => JSON.stringify([...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))

/** A short fingerprint of `listKey` (FNV-1a), kept to tell whether a list changed since it went. */
export function listHash(list: SyncPreset[]): string {
  const text = listKey(list)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `${text.length}:${(h >>> 0).toString(36)}`
}

/* ------------------------------------------- the desktop's own presets */

/** The presets saved here (the section presets, PART_STORE) as they go across, and those removed lately. */
export async function partPresets(): Promise<SyncPreset[]> {
  const mine = (await getAll<StoredPart>(PART_STORE)).filter((p) => !p.builtIn && syncable(p.kind) && p.data)
  return [...mine.map((p) => ({ id: p.id, kind: p.kind, name: p.name, data: p.data, updatedAt: p.updatedAt })), ...recentGone((await partsGone()).gone)]
}

/** The presets that came in kept here where newer than ours (or removed); true when anything changed. */
export async function takeIntoParts(incoming: unknown): Promise<boolean> {
  const newer = newerIn(await partPresets(), incoming)
  if (!newer.length) return false
  let gone = (await partsGone()).gone
  for (const p of newer) {
    gone = gone.filter((g) => g.id !== p.id)
    if (p.gone) {
      await remove(PART_STORE, p.id)
      gone.push({ id: p.id, kind: p.kind, name: p.name, updatedAt: p.updatedAt, gone: true })
    } else await put<StoredPart>(PART_STORE, { id: p.id, kind: p.kind, name: p.name, data: p.data!, updatedAt: p.updatedAt })
  }
  await put<PartsGone>(META_STORE, { id: 'parts-gone', gone: recentGone(gone) as PartsGone['gone'] })
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PARTS_CHANGED))
  return true
}
