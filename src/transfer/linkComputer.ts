import { EDIT_STORE, get, put, remove } from '../storage/db'
import { noteEditMark, onEditSaved } from '../storage/photoEdits'
import { loadLibrary, rememberSha, saveLibrary } from '../storage/library'
import { isNative, joinPath, listDir, makeDir, photoStats, writeFile, type PhotoFile } from '../platform/native'
import {
  COMPUTER_BOX,
  FROM_COMPUTER,
  dropLink,
  editForLink,
  isNewer,
  newLink,
  phoneBox,
  readBox,
  sendMessage,
  type EditRecord,
  type Link,
  type LinkMessage,
  AUTO_SYNC,
} from './link'

/**
 * The computer's side of its links with the phone app (transfer/link.ts).
 *
 * Its own link is made the first time the Library's Phone dialog is shown,
 * and goes in every code it shows; each phone that scans one says hello. A
 * phone can make a link too (Open on computer, for a computer that hasn't
 * got copyshop yet): its copyshop://link address hands it here, and the
 * computer adopts it beside its own.
 *
 * From then on, on every link: photos sent from a phone are saved in
 * Pictures/copyshop/From phone (a folder in the Library) with their edits,
 * photos can be sent straight to a linked phone, and every photo both have
 * keeps the same edit, whichever side changed it last.
 */

export interface LinkedPhone {
  id: string
  name: string
  linkedAt: number
  /** Its copyshop for phone purchase (the App Store transaction), when its hello said. */
  phonePurchase?: string
}

/** One link and the phones on it. `own`: the link this computer made, the one in its codes. */
interface LinkEntry {
  link: Link
  phones: LinkedPhone[]
  own?: boolean
}

interface LinksRecord {
  id: 'phone-links'
  links: LinkEntry[]
}

/** Before a computer kept several links: its one link and its phones. Moved over when first read. */
interface OldLinkRecord {
  id: 'phone-link'
  link: Link
  phones: LinkedPhone[]
}

/** A linked phone's copyshop for phone purchase, kept after unlinking: the computer is offered at the difference. */
interface PurchaseRecord {
  id: 'phone-purchase'
  transactionId: string
  phone: string
}

/** The photos a phone has too (by SHA-256), so their edits go to it. */
interface Shared {
  id: string
  shas: string[]
}
const sharedId = (phoneId: string) => `phone-shared:${phoneId}`

const META = 'meta'

const listeners = new Set<(e: PhoneLinkEvent) => void>()
export type PhoneLinkEvent =
  | { kind: 'phones'; phones: LinkedPhone[] }
  | { kind: 'edit'; sha: string; phone: string }
  | { kind: 'photos'; count: number; phone: string; folder: string }
  /** A phone just linked that has a license: its key, for this computer if it has none (App.tsx). */
  | { kind: 'license'; key: string; phone: string }
/** Hear about linked phones: who is linked, an edit from one, photos from one. */
export function onPhoneLink(listener: (e: PhoneLinkEvent) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const emit = (e: PhoneLinkEvent) => listeners.forEach((l) => l(e))

/** What the phone calls this computer ("Your Mac"). */
export function computerName(): string {
  const ua = navigator.userAgent
  return /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'PC' : 'computer'
}

/**
 * Changes to the links, one at a time: a check reads the record, applies
 * what came in and writes it back, so a link adopted or made meanwhile
 * would otherwise be written over.
 */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

/** Every link, the old single record moved over the first time. */
async function loadRecord(): Promise<LinksRecord | undefined> {
  const rec = await get<LinksRecord>(META, 'phone-links')
  if (rec) return rec
  const old = await get<OldLinkRecord>(META, 'phone-link')
  if (!old) return undefined
  const moved: LinksRecord = { id: 'phone-links', links: [{ link: old.link, phones: old.phones ?? [], own: true }] }
  await put(META, moved)
  await remove(META, 'phone-link')
  return moved
}
const saveRecord = (rec: LinksRecord) => put(META, rec)
const emptyRecord = (): LinksRecord => ({ id: 'phone-links', links: [] })
const allPhones = (rec: LinksRecord | undefined): LinkedPhone[] => rec?.links.flatMap((e) => e.phones) ?? []

/** This computer's own link, made the first time. */
export const phoneLink = (): Promise<Link> =>
  serial(async () => {
    const rec = (await loadRecord()) ?? emptyRecord()
    const own = rec.links.find((e) => e.own)
    if (own) return own.link
    const made: LinkEntry = { link: newLink(), phones: [], own: true }
    await saveRecord({ ...rec, links: [made, ...rec.links] })
    return made.link
  })

/** Every linked phone, on every link. */
export const linkedPhones = async (): Promise<LinkedPhone[]> => allPhones(await loadRecord())

/**
 * A link a phone made (Open on computer), kept beside this computer's own,
 * and checked at once so the photos waiting in it come in (each phone's also
 * heard as a 'photos' event). `added`: the link is new here; `photos`: how
 * many came in.
 */
export async function adoptLink(link: Link): Promise<{ added: boolean; photos: number }> {
  const added = await serial(async () => {
    const rec = (await loadRecord()) ?? emptyRecord()
    if (rec.links.some((e) => e.link.id === link.id)) return false
    await saveRecord({ ...rec, links: [...rec.links, { link, phones: [] }] })
    return true
  })
  let photos = 0
  const off = onPhoneLink((e) => {
    if (e.kind === 'photos') photos += e.count
  })
  try {
    await checkPhones()
  } finally {
    off()
  }
  return { added, photos }
}

/** The copyshop for phone purchase of a phone linked here (now or before), if one said. */
export const phonePurchase = async (): Promise<string | null> => (await get<PurchaseRecord>(META, 'phone-purchase'))?.transactionId ?? null

/** Every phone unlinked and every link let go: a new link next time, so a code shown before no longer works. */
export const unlinkPhones = (): Promise<void> =>
  serial(async () => {
    const rec = await loadRecord()
    if (!rec) return
    for (const p of allPhones(rec)) await remove(META, sharedId(p.id))
    await remove(META, 'phone-links')
    for (const e of rec.links) await dropLink(e.link)
    emit({ kind: 'phones', phones: [] })
  })

async function sharedWith(phoneId: string): Promise<Set<string>> {
  return new Set((await get<Shared>(META, sharedId(phoneId)))?.shas ?? [])
}
async function share(phoneId: string, shas: string[]): Promise<void> {
  const now = await sharedWith(phoneId)
  for (const s of shas) now.add(s)
  await put<Shared>(META, { id: sharedId(phoneId), shas: [...now] })
}

/** Photos sent straight to a linked phone, each whole with its edit (RAW files as the JPEG they develop to). */
export async function sendToLinkedPhone(
  phoneId: string,
  photos: { sha: string; name: string; blob: Blob }[],
  progress: (done: number, of: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const entry = (await loadRecord())?.links.find((e) => e.phones.some((p) => p.id === phoneId))
  if (!entry) throw new Error('No phone is linked')
  progress(0, photos.length)
  for (const [i, p] of photos.entries()) {
    signal?.throwIfAborted()
    const edit = await get<Record<string, unknown>>(EDIT_STORE, p.sha)
    await sendMessage(entry.link, phoneBox(phoneId), { kind: 'photo', from: FROM_COMPUTER, sha: p.sha, name: p.name, blob: p.blob, edit: edit ? editForLink(edit) : null }, signal)
    await share(phoneId, [p.sha])
    progress(i + 1, photos.length)
  }
}

/* ------------------------------------------------------------- edits out */

/** Edits written here from a phone, by their settings: not sent back. */
const received = new Map<string, string>()
const docOf = (edit: Record<string, unknown> | null | undefined) => JSON.stringify(edit?.doc ?? null)
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** Edits still to go, when a phone couldn't be reached: tried again at the next check. */
const waiting = new Set<string>()
const SETTLE_MS = 2500

async function pushEdit(sha: string): Promise<void> {
  const rec = await loadRecord()
  const edit = await get<Record<string, unknown>>(EDIT_STORE, sha)
  if (!rec || !edit) return
  if (received.get(sha) === docOf(edit)) return
  for (const entry of rec.links)
    for (const phone of entry.phones) {
      if (!(await sharedWith(phone.id)).has(sha)) continue
      await sendMessage(entry.link, phoneBox(phone.id), { kind: 'edit', from: FROM_COMPUTER, sha, edit: editForLink(edit) })
    }
}

function editChanged(sha: string): void {
  clearTimeout(timers.get(sha))
  timers.set(
    sha,
    setTimeout(() => {
      timers.delete(sha)
      waiting.add(sha)
      void pushEdit(sha).then(
        () => waiting.delete(sha),
        () => undefined,
      )
    }, SETTLE_MS),
  )
}

/* -------------------------------------------------------------- coming in */

/** Where photos from the phone are saved: Pictures/copyshop/From phone. */
async function phoneFolder(): Promise<string> {
  const { pictureDir, homeDir } = await import('@tauri-apps/api/path')
  const pictures = await pictureDir().catch(async () => joinPath(await homeDir(), 'Pictures'))
  const folder = joinPath(joinPath(pictures, 'copyshop'), 'From phone')
  await makeDir(folder)
  return folder
}

/** A name free in the folder: the photo's own, or with " 2", " 3"… before its extension. */
function freeName(name: string, taken: Set<string>): string {
  const safe = name.replace(/[/\\:*?"<>|]/g, '-') || 'Photo.jpg'
  if (!taken.has(safe.toLowerCase())) return safe
  const dot = safe.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, '']
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}${ext}`.toLowerCase())) return `${stem} ${n}${ext}`
}

async function applyEdit(sha: string, edit: EditRecord): Promise<boolean> {
  const had = await get<Record<string, unknown>>(EDIT_STORE, sha)
  if (!isNewer(edit, had)) return false
  received.set(sha, docOf(edit))
  // The thumbnail is drawn here again (thumbFor no longer matches).
  await put(EDIT_STORE, { ...edit, id: sha, thumb: '' })
  noteEditMark(sha, { thumb: '', updatedAt: Number(edit.updatedAt ?? 0) })
  return true
}

/** The photos that came in this check, by phone, and where they went. */
let arrived = new Map<string, number>()
let savedTo = ''

async function apply(m: LinkMessage, entry: LinkEntry, rec: LinksRecord): Promise<void> {
  if (m.from === FROM_COMPUTER) return
  // A link let go earlier in this check (its phone said bye): the rest of it is left.
  if (!rec.links.includes(entry)) return
  let phone = entry.phones.find((p) => p.id === m.from)
  if (m.kind === 'hello') {
    const purchase = m.phonePurchase ?? phone?.phonePurchase
    const next: LinkedPhone = { id: m.from, name: m.name, linkedAt: phone?.linkedAt ?? Date.now(), ...(purchase ? { phonePurchase: purchase } : {}) }
    entry.phones = phone ? entry.phones.map((p) => (p.id === m.from ? next : p)) : [...entry.phones, next]
    // A phone keeps one link: saying hello on this one, it has left any other here.
    // A link it made and has left has no one on it any more.
    const left = rec.links.filter((e) => e !== entry && e.phones.some((p) => p.id === m.from))
    for (const e of left) e.phones = e.phones.filter((p) => p.id !== m.from)
    rec.links = rec.links.filter((e) => !left.includes(e) || e.own || e.phones.length)
    await saveRecord(rec)
    if (m.phonePurchase) await put<PurchaseRecord>(META, { id: 'phone-purchase', transactionId: m.phonePurchase, phone: m.name })
    if (m.shas?.length) await share(m.from, m.shas)
    emit({ kind: 'phones', phones: allPhones(rec) })
    // Its license, offered once: as it links, never again after (a license removed here stays removed).
    if (m.license && !phone) emit({ kind: 'license', key: m.license, phone: m.name })
    return
  }
  if (m.kind === 'bye') {
    entry.phones = entry.phones.filter((p) => p.id !== m.from)
    // A link a phone made goes with its phone.
    if (!entry.own && !entry.phones.length) {
      rec.links = rec.links.filter((e) => e !== entry)
      await dropLink(entry.link)
    }
    await saveRecord(rec)
    await remove(META, sharedId(m.from))
    emit({ kind: 'phones', phones: allPhones(rec) })
    return
  }
  // On a link a phone made, whatever is in it is from that phone, even before its hello.
  if (!phone && !entry.own) {
    phone = { id: m.from, name: 'phone', linkedAt: Date.now() }
    entry.phones = [...entry.phones, phone]
    await saveRecord(rec)
    emit({ kind: 'phones', phones: allPhones(rec) })
  }
  // On this computer's own link, only from a phone that said hello (one unlinked since is ignored).
  if (!phone) return
  if (m.kind === 'edit') {
    if (!(await sharedWith(phone.id)).has(m.sha)) await share(phone.id, [m.sha])
    if (await applyEdit(m.sha, m.edit)) emit({ kind: 'edit', sha: m.sha, phone: phone.name })
    return
  }
  // A photo: saved in the folder (once: the same photo again keeps the file there), and its edit.
  const folder = await phoneFolder()
  const there = await listDir(folder)
  const taken = new Set(there.map((e) => e.name.toLowerCase()))
  const name = freeName(m.name, taken)
  const path = joinPath(folder, name)
  await writeFile(path, m.blob)
  const [file] = await photoStats([path])
  if (file) await rememberSha(file as PhotoFile, m.sha)
  await share(phone.id, [m.sha])
  if (m.edit) await applyEdit(m.sha, m.edit)
  arrived.set(phone.name, (arrived.get(phone.name) ?? 0) + 1)
  savedTo = folder
}

/** The Library shows the folder photos from the phone go to. */
async function showFolder(folder: string): Promise<void> {
  const lib = await loadLibrary()
  if (lib.folders.some((f) => f.path === folder)) return
  await saveLibrary({ ...lib, folders: [...lib.folders, { path: folder, name: 'From phone' }] })
}

let checking: Promise<void> | null = null

/** Picks up what the phones left on every link, and sends the edits still waiting to go. */
export function checkPhones(): Promise<void> {
  checking ??= serial(async () => {
    try {
      const rec = await loadRecord()
      if (!rec) return
      arrived = new Map()
      for (const entry of [...rec.links]) {
        if (!rec.links.includes(entry)) continue
        // One link out of reach doesn't keep the others waiting.
        await readBox(entry.link, COMPUTER_BOX, (m) => apply(m, entry, rec)).catch(() => undefined)
      }
      if (arrived.size) {
        await showFolder(savedTo)
        for (const [phone, count] of arrived) emit({ kind: 'photos', count, phone, folder: savedTo })
      }
      for (const sha of [...waiting]) await pushEdit(sha).then(() => waiting.delete(sha))
    } catch {
      /* offline: next time */
    } finally {
      checking = null
    }
  })
  return checking
}

const EVERY_MS = 30_000

/**
 * While the app is open (the desktop app only): checks every half minute and
 * when its window comes to the front, once this computer has a link; and
 * sends each shared photo's edit a moment after it changes.
 */
export function startPhoneSync(): () => void {
  if (!isNative()) return () => undefined
  // Edits go across by themselves only with AUTO_SYNC; else a photo sent again carries its edit.
  const stopSaves = AUTO_SYNC
    ? onEditSaved((sha, mark) => {
        // A thumbnail drawn for an edit already sent is not a change.
        if (mark && !timers.has(sha)) editChanged(sha)
      })
    : () => undefined
  void checkPhones()
  const t = setInterval(() => {
    if (document.visibilityState === 'visible') void checkPhones()
  }, EVERY_MS)
  const onShow = () => {
    if (document.visibilityState === 'visible') void checkPhones()
  }
  document.addEventListener('visibilitychange', onShow)
  window.addEventListener('focus', onShow)
  return () => {
    stopSaves()
    clearInterval(t)
    document.removeEventListener('visibilitychange', onShow)
    window.removeEventListener('focus', onShow)
  }
}
