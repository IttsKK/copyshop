import { pack, unpack, type BundleContents } from './bundle'
import { newKey, seal, unseal } from './seal'
import { SERVER } from './transfer'

/**
 * Sending photos from copyshop on a computer to the phone app.
 *
 * The computer makes a pairing id and key, shows them as a QR code, and
 * uploads the send in parts under the id, each sealed with the key: part 0
 * says what's coming (the photos' names, the license, saved recipes), then
 * one part per photo with its edit. The phone scans the code, downloads the
 * parts as they arrive and opens them. The server only ever holds what it
 * can't open, and deletes it all when the phone is done (or after 7 days).
 */

export interface PhonePairing {
  id: string
  key: string
}

/** What the QR code says: a link to the site (a phone's own camera opens it there), carrying the pairing in its #fragment. */
export const pairingText = (p: PhonePairing) => `https://getcopyshop.com/phone#${p.id}.${p.key}`

/** The pairing in a scanned or pasted code, if it is one. */
export function parsePairing(text: string): PhonePairing | null {
  const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})/.exec(text.trim())
  return m ? { id: m[1], key: m[2] } : null
}

export const newPhonePairing = (): PhonePairing => ({ id: crypto.randomUUID(), key: newKey() })

/** Part 0: what the phone is about to get. */
export interface SendManifest {
  version: 1
  sentAt: number
  /** The photos, in the order their parts follow (part 1 is the first). */
  photos: { sha: string; name: string; size: number }[]
  /** The computer's license key, for a phone without one. */
  license: string | null
  /** The computer's link (transfer/link.ts), so the phone can send photos back and keep edits in step. Older computers send none. */
  link?: { id: string; key: string; computer: string; computerId?: string }
}

/** A photo part: the photo (a RAW file developed to a JPEG), and its edit record if it has one. */
export interface PhotoPart {
  sha: string
  name: string
  blob: Blob
  edit: Record<string, unknown> | null
}

const MANIFEST = '_send'
const PHOTO = '_photo'
const EDIT = '_edit'

export async function sealManifest(m: SendManifest, key: string): Promise<Uint8Array<ArrayBuffer>> {
  const contents: BundleContents = { local: {}, stores: { [MANIFEST]: [{ id: 'manifest', ...m }] } }
  return (await seal(await pack(contents), key)).sealed
}

export async function openManifest(sealed: Uint8Array<ArrayBuffer>, key: string): Promise<SendManifest> {
  const c = unpack(await unseal(sealed, key))
  const rec = c.stores[MANIFEST]?.[0] as unknown as SendManifest | undefined
  if (!rec || rec.version !== 1 || !Array.isArray(rec.photos)) throw new Error('Sent from a newer copyshop. Update the app and try again')
  return rec
}

export async function sealPhoto(p: PhotoPart, key: string): Promise<Uint8Array<ArrayBuffer>> {
  const contents: BundleContents = {
    local: {},
    stores: { [PHOTO]: [{ id: p.sha, name: p.name, blob: p.blob }], [EDIT]: p.edit ? [{ ...p.edit, id: p.sha }] : [] },
  }
  return (await seal(await pack(contents), key)).sealed
}

export async function openPhoto(sealed: Uint8Array<ArrayBuffer>, key: string): Promise<PhotoPart> {
  const c = unpack(await unseal(sealed, key))
  const rec = c.stores[PHOTO]?.[0]
  if (!rec || !(rec.blob instanceof Blob)) throw new Error('A photo in this send is damaged')
  return { sha: rec.id, name: String(rec.name ?? 'Photo'), blob: rec.blob, edit: c.stores[EDIT]?.[0] ?? null }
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

const partUrl = (id: string, n: number) => `${SERVER}/v1/pairs/${id}/${n}`

export async function putPart(id: string, n: number, sealed: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<void> {
  const res = await fetch(partUrl(id, n), { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: sealed, signal })
  if (!res.ok) throw await failure(res, 'The photos could not be sent.')
}

/** A part, once it is there: waits (polling) while the computer is still sending. */
export async function getPart(id: string, n: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  for (let wait = 1000; ; wait = Math.min(3000, wait * 1.3)) {
    signal.throwIfAborted()
    const res = await fetch(partUrl(id, n), { cache: 'no-store', signal }).catch((e) => {
      if (signal.aborted) throw e
      return null // offline for a moment: keep trying
    })
    if (res?.ok) return new Uint8Array(await res.arrayBuffer())
    if (res && res.status !== 404) throw await failure(res, 'The photos could not be downloaded.')
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, wait)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t)
          reject(signal.reason)
        },
        { once: true },
      )
    })
  }
}

/** Everything sent under the pairing gone from the server. */
export const deleteSend = (id: string) => fetch(`${SERVER}/v1/pairs/${id}`, { method: 'DELETE' }).catch(() => undefined)
