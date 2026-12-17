import { pack, unpack, type BundleContents } from './bundle'
import { b64url, newKey, seal, unseal } from './seal'
import { SERVER } from './transfer'
import type { SyncPreset } from './presetSync'

/**
 * A computer and the phones linked to it, kept in step through copyshop's
 * server: photos sent either way, and each shared photo's edit carried over
 * when it changes on one side.
 *
 * The computer makes one link (an id and a key) and shows it in the code a
 * phone scans to receive photos (transfer/phone.ts, the manifest's `link`).
 * From then on each side leaves messages in the other's box on the server:
 * box `c` is the computer's (every linked phone writes there), `p-<phone>`
 * each phone's own. Every message is sealed with the link's key, so the
 * server only ever holds what it can't open; it is deleted once read, or
 * after 7 days (the bucket's own expiry).
 */

export interface Link {
  id: string
  key: string
}

export const newLink = (): Link => ({ id: crypto.randomUUID(), key: newKey() })

/** A phone's own id, which names its box. */
export const newPhoneId = (): string => crypto.randomUUID()

export type Box = 'c' | `p-${string}`
export const COMPUTER_BOX: Box = 'c'
export const phoneBox = (phoneId: string): Box => `p-${phoneId}`

/** A shared photo's edit: the record storage/photoEdits.ts keeps, without the thumbnail (each side draws its own). */
export type EditRecord = Record<string, unknown> & { updatedAt?: number }

/** A place on the computer the phone can look in: a Library folder, or Recent (its id the folder's path, or ':recent'). */
export interface RemoteFolder {
  id: string
  name: string
  count: number
}

/** A photo on the computer as the phone sees it while choosing: its id is its path there. */
export interface RemotePhoto {
  id: string
  name: string
  /** Its SHA-256 when the computer knows it already: the phone may have it too. */
  sha?: string
  edited?: boolean
}

/** How many photos a listing holds at most; the phone asks for the next ones as it scrolls. */
export const LISTING_PAGE = 120

export type LinkMessage =
  /**
   * A phone linked, or received photos through a code the computer showed:
   * its id, what to call it, and those photos. `phonePurchase`: the App Store
   * transaction of its copyshop for phone, so the computer can offer the
   * computer at the difference (the server checks it with Apple).
   */
  | { kind: 'hello'; from: string; name: string; shas?: string[]; phonePurchase?: string; license?: string }
  /** A phone unlinked itself; or, from the computer, it let this phone go. */
  | { kind: 'bye'; from: string }
  /**
   * A computer with a license, on the mailbox only that license's devices can
   * find (licenseLink): its own link, so a phone with the same license links
   * to it without scanning a code. `computerId` stays the same when the
   * computer makes a new link; `at` says which offer is newest.
   */
  | { kind: 'offer'; from: string; computerId: string; name: string; link: Link; at: number }
  /** A photo, whole, with its edit if it has one. `ref`: the id it was asked for by (a want), so the asker knows it. */
  | { kind: 'photo'; from: string; sha: string; name: string; blob: Blob; edit: EditRecord | null; ref?: string }
  /** A shared photo's edit changed. */
  | { kind: 'edit'; from: string; sha: string; edit: EditRecord }
  /** The phone removed these photos: no more edits sent to it for them (they were, for good). */
  | { kind: 'drop'; from: string; shas: string[] }
  /**
   * A post from the computer's Library: its photos in its order, by
   * SHA-256. The same id again changes it. `shape` unset: the phone picks one
   * for the photos. Sent before the photos it still needs, with `previews`
   * (small JPEGs in base64, by SHA-256), so the phone shows the post coming
   * while they do; an older computer sent it after them, without.
   */
  | { kind: 'post'; from: string; id: string; name: string; shape?: string; shas: string[]; previews?: Record<string, string> }
  /** The phone looking at the computer's photos: its folders (folder null), or a page of one's photos. */
  | { kind: 'browse'; from: string; req: string; folder: string | null; offset: number }
  /** The computer's answer to a browse: the folders, or that page of photos; their thumbnails follow in `thumbs`. */
  | { kind: 'listing'; from: string; req: string; folder: string | null; folders: RemoteFolder[]; photos: RemotePhoto[]; offset: number; total: number }
  /** Thumbnails for a listing, a few at a time: JPEG bytes in base64 by photo id. */
  | { kind: 'thumbs'; from: string; req: string; thumbs: Record<string, string> }
  /** The phone asking for those photos (by id, from a listing): the computer sends them as `photo` messages. */
  | { kind: 'want'; from: string; req: string; ids: string[] }
  /** The computer's answer to a want: how many are coming, and the names of any it couldn't find. */
  | { kind: 'sending'; from: string; req: string; count: number; missing: string[] }
  /** Your own saved module presets, all of them (and those removed lately): each side keeps the newer of each (presetSync.ts). */
  | { kind: 'presets'; from: string; presets: SyncPreset[] }
  /**
   * An image a photo's Collage lays in (a sky), sent before the photo or edit
   * that uses it, under the id the edit names it by (`image`: img_ and its SHA-256).
   * `keepOut`: its parts marked not to use, as kept (packKeepOut).
   */
  | { kind: 'collage'; from: string; image: string; name: string; blob: Blob; keepOut?: Record<string, unknown> }

/**
 * Edits kept in step by themselves, both ways: each shared photo's edit is
 * sent once you're done with it (another photo opened, the editor closed, the
 * app put away, the other side opening copyshop; editOpen.ts), and with the
 * doorbell (bell.ts) the other side reads it at once while it's open. One
 * unread edit per photo at most waits on the server: a newer one takes its place.
 */
export const AUTO_SYNC = true

/** Who a message from the computer is from. */
export const FROM_COMPUTER = 'computer'

/**
 * A link made on the phone for a computer that hasn't got copyshop yet (Open
 * on computer): the phone leaves its photos in the computer's box, and the
 * email it asks for carries this page's address. The page (getcopyshop.com/open)
 * opens copyshop with `copyshop://link#<id>.<key>`, and the computer adopts the
 * link and picks the photos up. The key is in the #fragment, so the site never
 * sees it.
 */
export const openLinkUrl = (link: Link) => `https://getcopyshop.com/open#${link.id}.${link.key}`
export const appLinkUrl = (link: Link) => `copyshop://link#${link.id}.${link.key}`

/** A link from an Open on computer address or copyshop:// link, if it is one. */
export function parseLinkUrl(text: string): Link | null {
  const m = /#([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})/.exec(text.trim())
  return m ? { id: m[1], key: m[2] } : null
}

const STORE = '_link'

/** The edit as it goes across: no thumbnail, which the other side draws at its own size. */
export function editForLink(rec: Record<string, unknown>): EditRecord {
  const out: EditRecord = { ...rec }
  delete out.thumb
  delete out.thumbFor
  return out
}

export async function sealMessage(m: LinkMessage, key: string): Promise<Uint8Array<ArrayBuffer>> {
  const { blob, ...rest } = m as LinkMessage & { blob?: Blob }
  const contents: BundleContents = { local: {}, stores: { [STORE]: [{ id: 'm', ...rest, ...(blob ? { blob } : {}) }] } }
  return (await seal(await pack(contents), key)).sealed
}

export async function openMessage(sealed: Uint8Array<ArrayBuffer>, key: string): Promise<LinkMessage> {
  const rec = unpack(await unseal(sealed, key)).stores[STORE]?.[0] as Record<string, unknown> | undefined
  const kind = rec?.kind
  if (!rec || typeof rec.from !== 'string') throw new Error('A message from the other side is damaged')
  if (kind === 'hello')
    return {
      kind,
      from: rec.from,
      name: String(rec.name ?? 'Phone'),
      shas: Array.isArray(rec.shas) ? rec.shas.filter((x): x is string => typeof x === 'string') : [],
      ...(typeof rec.phonePurchase === 'string' && /^\d{1,30}$/.test(rec.phonePurchase) ? { phonePurchase: rec.phonePurchase } : {}),
      // The phone's license key, for a computer that has none yet (its own link only, sealed with the link's key).
      ...(typeof rec.license === 'string' && rec.license.length >= 8 && rec.license.length <= 200 ? { license: rec.license } : {}),
    }
  if (kind === 'bye') return { kind, from: rec.from }
  if (kind === 'offer') {
    const l = rec.link as Partial<Link> | undefined
    if (typeof rec.computerId === 'string' && l && typeof l.id === 'string' && typeof l.key === 'string')
      return { kind, from: rec.from, computerId: rec.computerId, name: String(rec.name ?? 'computer'), link: { id: l.id, key: l.key }, at: Number(rec.at) || 0 }
  }
  // Each preset is checked as it is kept (presetSync.ts, newerIn).
  if (kind === 'presets' && Array.isArray(rec.presets)) return { kind, from: rec.from, presets: rec.presets.slice(0, 2000) as SyncPreset[] }
  if (kind === 'edit' && typeof rec.sha === 'string' && rec.edit && typeof rec.edit === 'object') return { kind, from: rec.from, sha: rec.sha, edit: rec.edit as EditRecord }
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const folderOf = (v: unknown) => (typeof v === 'string' ? v : null)
  if (kind === 'browse' && typeof rec.req === 'string') return { kind, from: rec.from, req: rec.req, folder: folderOf(rec.folder), offset: num(rec.offset) }
  if (kind === 'listing' && typeof rec.req === 'string') {
    const folders = (Array.isArray(rec.folders) ? rec.folders : [])
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && typeof (f as RemoteFolder).id === 'string')
      .map((f) => ({ id: str(f.id), name: str(f.name) || 'Folder', count: num(f.count) }))
    const photos = (Array.isArray(rec.photos) ? rec.photos : [])
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && typeof (f as RemotePhoto).id === 'string')
      .map((f) => ({ id: str(f.id), name: str(f.name) || 'Photo', ...(typeof f.sha === 'string' ? { sha: f.sha } : {}), ...(f.edited ? { edited: true } : {}) }))
    return { kind, from: rec.from, req: rec.req, folder: folderOf(rec.folder), folders, photos, offset: num(rec.offset), total: num(rec.total) }
  }
  if (kind === 'thumbs' && typeof rec.req === 'string' && rec.thumbs && typeof rec.thumbs === 'object') {
    const thumbs: Record<string, string> = {}
    for (const [k, v] of Object.entries(rec.thumbs as Record<string, unknown>)) if (typeof v === 'string') thumbs[k] = v
    return { kind, from: rec.from, req: rec.req, thumbs }
  }
  if (kind === 'want' && typeof rec.req === 'string') return { kind, from: rec.from, req: rec.req, ids: strings(rec.ids) }
  if (kind === 'drop') return { kind, from: rec.from, shas: strings(rec.shas) }
  if (kind === 'post' && typeof rec.id === 'string' && typeof rec.name === 'string')
    return {
      kind,
      from: rec.from,
      id: rec.id,
      name: rec.name,
      shas: strings(rec.shas),
      ...(typeof rec.shape === 'string' ? { shape: rec.shape } : {}),
      ...(rec.previews && typeof rec.previews === 'object'
        ? { previews: Object.fromEntries(Object.entries(rec.previews as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string')) }
        : {}),
    }
  if (kind === 'sending' && typeof rec.req === 'string') return { kind, from: rec.from, req: rec.req, count: num(rec.count), missing: strings(rec.missing) }
  if (kind === 'photo' && typeof rec.sha === 'string' && rec.blob instanceof Blob)
    return {
      kind,
      from: rec.from,
      sha: rec.sha,
      name: String(rec.name ?? 'Photo'),
      blob: rec.blob,
      edit: rec.edit && typeof rec.edit === 'object' ? (rec.edit as EditRecord) : null,
      ...(typeof rec.ref === 'string' ? { ref: rec.ref } : {}),
    }
  if (kind === 'collage' && typeof rec.image === 'string' && /^img_[0-9a-f]{24}$/.test(rec.image) && rec.blob instanceof Blob)
    return {
      kind,
      from: rec.from,
      image: rec.image,
      name: String(rec.name ?? 'Image'),
      blob: rec.blob,
      ...(rec.keepOut && typeof rec.keepOut === 'object' ? { keepOut: rec.keepOut as Record<string, unknown> } : {}),
    }
  throw new Error('Sent from a newer copyshop. Update the app')
}

async function failure(res: Response, fallback: string): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: string }
    if (body.error) return new Error(body.error)
  } catch {
    /* not JSON */
  }
  return new Error(fallback)
}

const boxUrl = (link: Link, box: Box) => `${SERVER}/v1/links/${link.id}/${box}`

/** When the last message was left from here: the next is later, even in the same millisecond, so a box reads them in order. */
let lastStamp = 0
/** A message's name on the server: when it was left (so a box lists oldest first), and a random end. */
function messageId(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return `${lastStamp}-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`
}

/** Puts a message in a box; its id there (to take back, unread, when a newer one stands for it). */
export async function sendMessage(link: Link, box: Box, m: LinkMessage, signal?: AbortSignal): Promise<string> {
  const body = await sealMessage(m, link.key)
  const id = messageId()
  const res = await fetch(`${boxUrl(link, box)}/${id}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body, signal })
  if (!res.ok) throw await failure(res, m.kind === 'photo' ? `${m.name} could not be sent` : 'Could not reach the other side')
  return id
}

/** What is waiting in a box, oldest first. */
export async function listMessages(link: Link, box: Box, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(boxUrl(link, box), { cache: 'no-store', signal })
  if (res.status === 404) return []
  if (!res.ok) throw await failure(res, 'Could not check for photos and edits')
  const { messages } = (await res.json()) as { messages: string[] }
  return messages
}

/** A message, opened; null when it is gone already (read by another run) or can't be opened (not ours: dropped). */
export async function takeMessage(link: Link, box: Box, id: string, signal?: AbortSignal): Promise<LinkMessage | null> {
  const res = await fetch(`${boxUrl(link, box)}/${id}`, { cache: 'no-store', signal })
  if (res.status === 404) return null
  if (!res.ok) throw await failure(res, 'Could not download from the other side')
  const bytes = new Uint8Array(await res.arrayBuffer())
  try {
    return await openMessage(bytes, link.key)
  } catch {
    return null
  }
}

export const dropMessage = (link: Link, box: Box, id: string) => fetch(`${boxUrl(link, box)}/${id}`, { method: 'DELETE' }).then(() => undefined, () => undefined)

/** Everything left for the link, every box: when the computer unlinks its phones. */
/**
 * The mailbox a license's devices share: its id and key worked out from the
 * license key, so only a device holding that key finds it or opens what's in
 * it. Computers leave their offers in its box `c` (kept, not deleted when read).
 */
export async function licenseLink(licenseKey: string): Promise<Link> {
  const hash = async (label: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`copyshop ${label}\n${licenseKey.trim()}`)))
  const id = await hash('link id')
  id[6] = (id[6] & 0x0f) | 0x40
  id[8] = (id[8] & 0x3f) | 0x80
  const hex = [...id.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return { id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`, key: b64url(await hash('link key')) }
}

/** The messages in a box, opened, left where they are (offers). */
export async function peekBox(link: Link, box: Box): Promise<{ id: string; m: LinkMessage }[]> {
  const out: { id: string; m: LinkMessage }[] = []
  for (const id of await listMessages(link, box)) {
    const m = await takeMessage(link, box, id).catch(() => null)
    if (m) out.push({ id, m })
  }
  return out
}

export const dropLink = (link: Link) => fetch(`${SERVER}/v1/links/${link.id}`, { method: 'DELETE' }).then(() => undefined, () => undefined)

/** Messages fetched ahead while one is applied: a box that had filled up took a phone minutes, one at a time. */
const READ_AHEAD = 6

/**
 * Reads a box: each message opened and handed to `apply`, in order, then
 * deleted; the next few fetched meanwhile. A message `apply` fails on stays
 * for the next time; one that can't be opened is deleted. `progress`: how
 * many are left, as it goes. Returns how many were applied.
 */
export async function readBox(
  link: Link,
  box: Box,
  apply: (m: LinkMessage) => Promise<void>,
  signal?: AbortSignal,
  progress?: (left: number) => void,
): Promise<number> {
  const ids = await listMessages(link, box, signal)
  const fetched = new Map<number, Promise<LinkMessage | null>>()
  const fetchAt = (k: number) => {
    if (k < ids.length && !fetched.has(k)) {
      const p = takeMessage(link, box, ids[k], signal)
      // Read ahead: a failure is seen when its turn comes.
      p.catch(() => undefined)
      fetched.set(k, p)
    }
  }
  const drops: Promise<void>[] = []
  let applied = 0
  try {
    for (let k = 0; k < ids.length; k++) {
      signal?.throwIfAborted()
      for (let a = k; a < k + READ_AHEAD; a++) fetchAt(a)
      progress?.(ids.length - k)
      const m = await fetched.get(k)!
      fetched.delete(k)
      if (m) {
        await apply(m)
        applied++
      }
      drops.push(dropMessage(link, box, ids[k]))
    }
    if (ids.length) progress?.(0)
  } finally {
    await Promise.all(drops)
  }
  return applied
}

/** Which of two edits of the same photo to keep: the one changed last. */
export const isNewer = (incoming: EditRecord, had: { updatedAt?: unknown } | null | undefined): boolean =>
  !had || Number(incoming.updatedAt ?? 0) > Number(had.updatedAt ?? 0)
