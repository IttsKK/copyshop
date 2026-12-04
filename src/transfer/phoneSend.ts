import type { PhotoFile } from '../platform/native'
import { developRaw, isRawName } from '../pipeline/raw'
import { EDIT_STORE, get } from '../storage/db'
import { readPhoto, shaOf } from '../storage/library'
import { loadLicense } from './license'
import { computerId, computerName, phoneLink, sendToLinkedPhone } from './linkComputer'
import { putPart, sealManifest, sealPhoto, type PhonePairing } from './phone'

/** Most a phone is sent at once. */
export const MAX_SEND = 200

/** A photo as the phone gets it: a RAW file as the JPEG it develops to, under the RAW's own SHA-256, so its edit still finds it. */
async function forPhone(f: PhotoFile, sha: string): Promise<{ sha: string; name: string; blob: Blob }> {
  const original = await readPhoto(f)
  if (!original) throw new Error(`Could not read ${f.name}`)
  const raw = isRawName(f.name)
  return { sha, name: raw ? f.name.replace(/\.[^.]+$/, '.jpg') : f.name, blob: raw ? await developRaw(original, f.name, sha) : original }
}

/**
 * The computer's side of a send to the phone through a code it shows: part 0
 * first (so the phone can show what's coming, with this computer's link),
 * then each photo with its edit. No photos: the code only links the phone.
 * `progress` hears each photo uploaded.
 */
export async function sendToPhone(files: PhotoFile[], pairing: PhonePairing, progress: (done: number, of: number) => void, signal: AbortSignal): Promise<void> {
  const list = files.slice(0, MAX_SEND)
  const shas: string[] = []
  for (const f of list) shas.push(await shaOf(f))
  const license = (await loadLicense())?.key ?? null
  const link = { ...(await phoneLink()), computer: computerName(), computerId: await computerId() }
  await putPart(
    pairing.id,
    0,
    await sealManifest({ version: 1, sentAt: Date.now(), license, link, photos: list.map((f, i) => ({ sha: shas[i], name: f.name, size: f.size })) }, pairing.key),
    signal,
  )
  progress(0, list.length)
  for (const [i, f] of list.entries()) {
    signal.throwIfAborted()
    const p = await forPhone(f, shas[i])
    const edit = (await get<Record<string, unknown>>(EDIT_STORE, shas[i])) ?? null
    await putPart(pairing.id, i + 1, await sealPhoto({ ...p, edit }, pairing.key), signal)
    progress(i + 1, list.length)
  }
}

/** Photos sent straight to a phone linked before: it picks them up when copyshop is open there. `asked`: each tagged with its path, which the phone asked for it by. */
export async function sendToLinked(phoneId: string, files: PhotoFile[], progress: (done: number, of: number) => void, signal: AbortSignal, asked = false): Promise<void> {
  const list = files.slice(0, MAX_SEND)
  let done = 0
  progress(0, list.length)
  for (const f of list) {
    signal.throwIfAborted()
    const p = await forPhone(f, await shaOf(f))
    await sendToLinkedPhone(phoneId, [{ ...p, ...(asked ? { ref: f.path } : {}) }], () => undefined, signal)
    progress(++done, list.length)
  }
}
