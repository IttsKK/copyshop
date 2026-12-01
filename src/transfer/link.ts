import { pack, unpack, type BundleContents } from './bundle'
import { newKey, seal, unseal } from './seal'
import { SERVER } from './transfer'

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

export type LinkMessage =
  /**
   * A phone linked, or received photos through a code the computer showed:
   * its id, what to call it, and those photos. `phonePurchase`: the App Store
   * transaction of its copyshop for phone, so the computer can offer the
   * computer at the difference (the server checks it with Apple).
   */
  | { kind: 'hello'; from: string; name: string; shas?: string[]; phonePurchase?: string; license?: string }
  /** A phone unlinked itself. */
  | { kind: 'bye'; from: string }
  /** A photo, whole, with its edit if it has one. */
  | { kind: 'photo'; from: string; sha: string; name: string; blob: Blob; edit: EditRecord | null }
  /** A shared photo's edit changed. */
  | { kind: 'edit'; from: string; sha: string; edit: EditRecord }

/**
 * Edits kept in step by themselves (each shared photo's edit sent whenever it
 * changes, both ways). Off for now: photos and their edits go across when
 * they are sent, either way. Kept for later (perhaps a paid or free tier).
 */
export const AUTO_SYNC = false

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
  if (kind === 'edit' && typeof rec.sha === 'string' && rec.edit && typeof rec.edit === 'object') return { kind, from: rec.from, sha: rec.sha, edit: rec.edit as EditRecord }
  if (kind === 'photo' && typeof rec.sha === 'string' && rec.blob instanceof Blob)
    return { kind, from: rec.from, sha: rec.sha, name: String(rec.name ?? 'Photo'), blob: rec.blob, edit: rec.edit && typeof rec.edit === 'object' ? (rec.edit as EditRecord) : null }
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

export async function sendMessage(link: Link, box: Box, m: LinkMessage, signal?: AbortSignal): Promise<void> {
  const body = await sealMessage(m, link.key)
  const res = await fetch(`${boxUrl(link, box)}/${messageId()}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body, signal })
  if (!res.ok) throw await failure(res, m.kind === 'photo' ? `${m.name} could not be sent` : 'Could not reach the other side')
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
export const dropLink = (link: Link) => fetch(`${SERVER}/v1/links/${link.id}`, { method: 'DELETE' }).then(() => undefined, () => undefined)

/**
 * Reads a box: each message opened and handed to `apply`, then deleted. A
 * message `apply` fails on stays for the next time; one that can't be opened
 * is deleted. Returns how many were applied.
 */
export async function readBox(link: Link, box: Box, apply: (m: LinkMessage) => Promise<void>, signal?: AbortSignal): Promise<number> {
  let applied = 0
  for (const id of await listMessages(link, box, signal)) {
    signal?.throwIfAborted()
    const m = await takeMessage(link, box, id, signal)
    if (m) {
      await apply(m)
      applied++
    }
    await dropMessage(link, box, id)
  }
  return applied
}

/** Which of two edits of the same photo to keep: the one changed last. */
export const isNewer = (incoming: EditRecord, had: { updatedAt?: unknown } | null | undefined): boolean =>
  !had || Number(incoming.updatedAt ?? 0) > Number(had.updatedAt ?? 0)
