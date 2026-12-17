import { COLLAGE_STORE, EDIT_STORE, get, put, remove } from '../storage/db'
import { keptOf, noteOutsideChange } from '../storage/editHistory'
import { noteEditMark, onEditSaved } from '../storage/photoEdits'
import { RECENT, knownSha, listPhotos, loadLibrary, loadRecent, rememberSha, saveLibrary, thumbBytes, PHOTO_EXTENSIONS } from '../storage/library'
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
  type RemoteFolder,
  type RemotePhoto,
  AUTO_SYNC,
  LISTING_PAGE,
  dropMessage,
  licenseLink,
  listMessages,
  peekBox,
} from './link'
import { loadLicense } from './license'
import { openBell, type Bell } from './bell'
import { onPhotoClosed, openPhoto } from './editOpen'
import { listHash, partPresets, takeIntoParts } from './presetSync'
import { PARTS_CHANGED } from '../storage/parts'
import { packKeepOut, readKeepOut, type CollageImageRecord } from '../storage/collageImages'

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
  /** A phone asked for photos from here: how many are going to it. */
  | { kind: 'sending'; count: number; phone: string }
  /** Which linked phones have copyshop open now (their doorbells connected). */
  | { kind: 'online'; phones: string[] }
/** Hear about linked phones: who is linked, an edit from one, photos from one. */
export function onPhoneLink(listener: (e: PhoneLinkEvent) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const emit = (e: PhoneLinkEvent) => listeners.forEach((l) => l(e))

/** This computer's own id, the same across its links: a phone that let it go knows it again. */
export async function computerId(): Promise<string> {
  const had = await get<{ id: string; value: string }>(META, 'computer-id')
  if (had?.value) return had.value
  const value = crypto.randomUUID()
  await put(META, { id: 'computer-id', value })
  return value
}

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
    for (const e of rec.links) await letGo(e)
    for (const p of allPhones(rec)) {
      await remove(META, sharedId(p.id))
      await remove(META, collageSentId(p.id))
    }
    await remove(META, 'phone-links')
    emit({ kind: 'phones', phones: [] })
  })

/**
 * A link's phones told they're let go (a bye in each one's box, which it
 * reads at once if it's open, or when copyshop opens there), and what was
 * left here for this computer deleted. The phones' boxes stay until their
 * bye is read (or the bucket's 7 days).
 */
async function letGo(e: LinkEntry, only?: string): Promise<void> {
  for (const p of e.phones) if (!only || p.id === only) await sendMessage(e.link, phoneBox(p.id), { kind: 'bye', from: FROM_COMPUTER }).catch(() => undefined)
  if (only && e.phones.some((p) => p.id !== only)) return
  for (const id of await listMessages(e.link, COMPUTER_BOX).catch(() => [] as string[])) await dropMessage(e.link, COMPUTER_BOX, id)
}

/** One phone let go: told so, and forgotten here. A link it made goes with it. */
export const unlinkPhone = (phoneId: string): Promise<void> =>
  serial(async () => {
    const rec = await loadRecord()
    const entry = rec?.links.find((e) => e.phones.some((p) => p.id === phoneId))
    if (!rec || !entry) return
    await letGo(entry, phoneId)
    entry.phones = entry.phones.filter((p) => p.id !== phoneId)
    if (!entry.own && !entry.phones.length) rec.links = rec.links.filter((e) => e !== entry)
    await saveRecord(rec)
    await remove(META, sharedId(phoneId))
    await remove(META, collageSentId(phoneId))
    emit({ kind: 'phones', phones: allPhones(rec) })
  })

/* --------------------------------------------- phones on the same license */

let offeredAt = 0
/**
 * With a license here: this computer's link left on the license's mailbox
 * (licenseLink), so a phone using the same license links by itself. The
 * offer is left again each time the app opens (at most hourly): the bucket
 * keeps messages 7 days. Earlier offers from this computer are taken away.
 */
export async function offerToPhones(force = false): Promise<void> {
  if (!force && Date.now() - offeredAt < 60 * 60 * 1000) return
  const key = (await loadLicense())?.key
  if (!key) return
  offeredAt = Date.now()
  try {
    const board = await licenseLink(key)
    const me = await computerId()
    for (const { id, m } of await peekBox(board, COMPUTER_BOX)) if (m.kind === 'offer' && m.computerId === me) await dropMessage(board, COMPUTER_BOX, id)
    await sendMessage(board, COMPUTER_BOX, { kind: 'offer', from: FROM_COMPUTER, computerId: me, name: computerName(), link: await phoneLink(), at: Date.now() })
  } catch {
    offeredAt = 0 // offline: next time
  }
}

/** The linked phones with copyshop open now, by id. */
let online: string[] = []
export const phonesOnline = (): string[] => online

async function sharedWith(phoneId: string): Promise<Set<string>> {
  return new Set((await get<Shared>(META, sharedId(phoneId)))?.shas ?? [])
}
async function unshare(phoneId: string, shas: string[]): Promise<void> {
  const now = await sharedWith(phoneId)
  for (const s of shas) now.delete(s)
  await put<Shared>(META, { id: sharedId(phoneId), shas: [...now] })
}
async function share(phoneId: string, shas: string[]): Promise<void> {
  const now = await sharedWith(phoneId)
  for (const s of shas) now.add(s)
  await put<Shared>(META, { id: sharedId(phoneId), shas: [...now] })
}

/* ------------------------------------------------------ collage images */

/** The Collage images a phone has been sent (by id): each goes once. */
const collageSentId = (phoneId: string) => `phone-collage:${phoneId}`
/** An image larger than this on its long side goes at this size: the phone draws photos no larger than 2160. */
const COLLAGE_LONG = 2048

/** The images an edit's Collage lays in: read from the edit as saved (a collage turned off has none). */
function collageImagesOf(edit: Record<string, unknown> | null | undefined): string[] {
  const c = (edit?.doc as { blend?: { effects?: { collage?: { enabled?: unknown; pieces?: unknown } } } } | undefined)?.blend?.effects?.collage
  if (c?.enabled !== true || !Array.isArray(c.pieces)) return []
  const ids = c.pieces.map((p) => (p as { image?: unknown } | null)?.image).filter((id): id is string => typeof id === 'string' && /^img_[0-9a-f]{24}$/.test(id))
  return [...new Set(ids)]
}

async function collageBlob(rec: CollageImageRecord): Promise<Blob> {
  const long = Math.max(rec.width, rec.height)
  if (long <= COLLAGE_LONG && /^image\/(jpeg|png)$/.test(rec.blob.type)) return rec.blob
  const { decodePhoto } = await import('../pipeline/decode')
  const full = await decodePhoto(rec.blob, rec.name)
  try {
    const k = Math.min(1, COLLAGE_LONG / Math.max(full.width, full.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(full.width * k))
    c.height = Math.max(1, Math.round(full.height * k))
    c.getContext('2d')!.drawImage(full, 0, 0, c.width, c.height)
    return await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare a Collage image'))), 'image/jpeg', 0.92))
  } finally {
    full.close()
  }
}

/**
 * The Collage images these edits use that the phone hasn't got, sent ahead of
 * them: a collage drawn there without its images showed the photo bare
 * (Dec 17). One that can't be found here is left out; its pieces stay empty there.
 */
async function sendCollageImages(link: Link, phoneId: string, edits: (Record<string, unknown> | null | undefined)[], signal?: AbortSignal): Promise<void> {
  const ids = [...new Set(edits.flatMap(collageImagesOf))]
  if (!ids.length) return
  const sentRec = (await get<{ id: string; ids: string[] }>(META, collageSentId(phoneId))) ?? { id: collageSentId(phoneId), ids: [] }
  const sent = new Set(sentRec.ids)
  for (const image of ids) {
    if (sent.has(image)) continue
    signal?.throwIfAborted()
    const rec = await get<CollageImageRecord>(COLLAGE_STORE, image).catch(() => undefined)
    if (!rec?.blob) continue
    const keepOut = readKeepOut(rec.keepOut)
    await sendMessage(
      link,
      phoneBox(phoneId),
      { kind: 'collage', from: FROM_COMPUTER, image, name: rec.name, blob: await collageBlob(rec), ...(keepOut ? { keepOut: packKeepOut(keepOut) as unknown as Record<string, unknown> } : {}) },
      signal,
    )
    sent.add(image)
    await put(META, { id: collageSentId(phoneId), ids: [...sent] })
  }
}

/** Photos sent straight to a linked phone, each whole with its edit (RAW files as the JPEG they develop to). */
export async function sendToLinkedPhone(
  phoneId: string,
  photos: { sha: string; name: string; blob: Blob; ref?: string }[],
  progress: (done: number, of: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const entry = (await loadRecord())?.links.find((e) => e.phones.some((p) => p.id === phoneId))
  if (!entry) throw new Error('No phone is linked')
  progress(0, photos.length)
  for (const [i, p] of photos.entries()) {
    signal?.throwIfAborted()
    const edit = await get<Record<string, unknown>>(EDIT_STORE, p.sha)
    await sendCollageImages(entry.link, phoneId, [edit], signal)
    await sendMessage(entry.link, phoneBox(phoneId), { kind: 'photo', from: FROM_COMPUTER, sha: p.sha, name: p.name, blob: p.blob, edit: edit ? editForLink(edit) : null, ...(p.ref ? { ref: p.ref } : {}) }, signal)
    await share(phoneId, [p.sha])
    progress(i + 1, photos.length)
  }
}

/**
 * A post from the Library sent to a linked phone, where it arrives as a
 * post: the post first (its name, its photos in order by SHA-256, and a small
 * picture of each), so the phone shows it coming at once, then the photos it
 * hasn't got, each with its edit, filling it in. Sent again, the same post
 * is changed there; one still unread there is taken back.
 */
export async function sendPostToPhone(
  phoneId: string,
  post: { id: string; name: string; shape?: string },
  files: PhotoFile[],
  progress: (done: number, of: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const entry = (await loadRecord())?.links.find((e) => e.phones.some((p) => p.id === phoneId))
  if (!entry) throw new Error('No phone is linked')
  const { shaOf } = await import('../storage/library')
  const shas: string[] = []
  for (const f of files) shas.push(await shaOf(f))
  const there = await sharedWith(phoneId)
  const missing = files.filter((_, i) => !there.has(shas[i]))
  // Only for the photos still to go: those there already show as they are.
  const previews: Record<string, string> = {}
  for (const [i, f] of files.entries()) {
    if (there.has(shas[i]) || previews[shas[i]]) continue
    const t = await remoteThumb(f, POST_PREVIEW).catch(() => null)
    if (t) previews[shas[i]] = t
  }
  signal.throwIfAborted()
  // The photos it has already: their Collage images, if it hasn't got them (those still to go take theirs with them).
  const already = [...new Set(shas.filter((s) => there.has(s)))]
  await sendCollageImages(entry.link, phoneId, await Promise.all(already.map((s) => get<Record<string, unknown>>(EDIT_STORE, s))), signal)
  const box = phoneBox(phoneId)
  const sent = await sendMessage(
    entry.link,
    box,
    { kind: 'post', from: FROM_COMPUTER, id: post.id, name: post.name, shas, ...(post.shape ? { shape: post.shape } : {}), ...(missing.length ? { previews } : {}) },
    signal,
  )
  const out = await editsOut()
  const key = `${entry.link.id}/${box}/post:${post.id}`
  const before = out.sent[key]
  out.sent[key] = sent
  await saveOut()
  if (before) await dropMessage(entry.link, box, before).catch(() => undefined)
  const { sendToLinked } = await import('./phoneSend')
  await sendToLinked(phoneId, missing, progress, signal)
}
/** A post's pictures while its photos are on the way: as large as the phone's list shows them. */
const POST_PREVIEW = 240

/* ------------------------------------------------------------- edits out */

/** Edits written here from a phone, by their settings: not sent back. */
const received = new Map<string, string>()
const docOf = (edit: Record<string, unknown> | null | undefined) => JSON.stringify(edit?.doc ?? null)
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** A photo edited while not open (pasted, a recipe put on from the Library) goes a moment after the last change. */
const SETTLE_MS = 2500

/**
 * Edits changed since they last went, kept across restarts: each goes once
 * you're done with its photo (editOpen.ts), when the app is put away, or when
 * a phone opens copyshop; one that can't go waits for the next check.
 */
const OUT_ID = 'phone-edits-out'
interface EditsOut {
  id: string
  shas: string[]
  /**
   * The last edit sent to each phone for each photo (`link/box/sha`: its
   * message id): taken back when a newer one goes, if it is still unread.
   * One went after every change, and a phone away for days found hundreds
   * waiting (309 on Dec 8), read before the photo it had just asked for.
   */
  sent: Record<string, string>
}
let outRec: Promise<EditsOut> | null = null
const editsOut = (): Promise<EditsOut> =>
  (outRec ??= get<EditsOut>(META, OUT_ID).then((r) => ({ id: OUT_ID, shas: r?.shas ?? [], sent: r?.sent ?? {} })))
const saveOut = async (): Promise<void> => void (await put(META, await editsOut()))
/** Each photo's edit as it last went (its settings): a thumbnail saved after is not a change. */
const sentDoc = new Map<string, string>()

async function pushEdit(sha: string): Promise<void> {
  const rec = await loadRecord()
  const edit = await get<Record<string, unknown>>(EDIT_STORE, sha)
  if (!rec || !edit) return
  const doc = docOf(edit)
  if (received.get(sha) === doc || sentDoc.get(sha) === doc) return
  const out = await editsOut()
  for (const entry of rec.links)
    for (const phone of entry.phones) {
      if (!(await sharedWith(phone.id)).has(sha)) continue
      const box = phoneBox(phone.id)
      const key = `${entry.link.id}/${box}/${sha}`
      await sendCollageImages(entry.link, phone.id, [edit])
      const sent = await sendMessage(entry.link, box, { kind: 'edit', from: FROM_COMPUTER, sha, edit: editForLink(edit) })
      const before = out.sent[key]
      out.sent[key] = sent
      await saveOut()
      if (before) await dropMessage(entry.link, box, before)
    }
  sentDoc.set(sha, doc)
}

let sending: Promise<void> = Promise.resolve()
/** One at a time: two at once (a phone opening during a check) sent the same edit twice. */
function sendEdit(sha: string): Promise<void> {
  clearTimeout(timers.get(sha))
  timers.delete(sha)
  const next = sending.then(async () => {
    await pushEdit(sha)
    const out = await editsOut()
    out.shas = out.shas.filter((s) => s !== sha)
    await saveOut()
  })
  sending = next.catch(() => undefined)
  return next
}

function sendSoon(sha: string): void {
  clearTimeout(timers.get(sha))
  timers.set(
    sha,
    setTimeout(() => void sendEdit(sha).catch(() => undefined), SETTLE_MS),
  )
}

async function editChanged(sha: string): Promise<void> {
  const out = await editsOut()
  if (!out.shas.includes(sha)) {
    out.shas.push(sha)
    await saveOut()
  }
  if (openPhoto() !== sha) sendSoon(sha)
}

/** For the tests: the edits-out steps, and forgetting what is kept in memory. */
export const editsOutForTest = {
  editChanged,
  sendEditsOut: (all: boolean) => sendEditsOut(all),
  closed: (sha: string) => void editsOut().then((o) => o.shas.includes(sha) && sendSoon(sha)),
  reset: () => {
    outRec = null
    sentDoc.clear()
  },
}

/** Sends the edits waiting to go; the open photo's too when `all` (the app put away, a phone opened). */
async function sendEditsOut(all: boolean): Promise<void> {
  for (const sha of [...(await editsOut()).shas]) if (all || sha !== openPhoto()) await sendEdit(sha)
}

/* ---------------------------------------------------------- presets out */

/**
 * Your own saved presets go to each linked phone when they change (presetSync.ts):
 * the whole list, a few KB, in place of the last one if still unread; one
 * already there as it is now doesn't go again.
 */
const PRESETS_OUT = 'phone-presets-out'
interface PresetsOut {
  id: string
  /** `link/box`: the message last sent there, and the list it had (listHash). */
  sent: Record<string, { msg: string; hash: string }>
}
let presetsGoing: Promise<void> = Promise.resolve()
function sendPresets(): Promise<void> {
  const next = presetsGoing.then(async () => {
    const rec = await loadRecord()
    if (!rec) return
    const list = await partPresets()
    const hash = listHash(list)
    const out = (await get<PresetsOut>(META, PRESETS_OUT)) ?? { id: PRESETS_OUT, sent: {} }
    for (const entry of rec.links)
      for (const phone of entry.phones) {
        const box = phoneBox(phone.id)
        const key = `${entry.link.id}/${box}`
        const before = out.sent[key]
        // None saved, none ever sent: nothing to tell.
        if (before?.hash === hash || (!before && !list.length)) continue
        const msg = await sendMessage(entry.link, box, { kind: 'presets', from: FROM_COMPUTER, presets: list })
        out.sent[key] = { msg, hash }
        await put(META, out)
        if (before) await dropMessage(entry.link, box, before.msg)
      }
  })
  presetsGoing = next.catch(() => undefined)
  return next
}
let presetsTimer: ReturnType<typeof setTimeout> | undefined
/** A preset saved, renamed or removed (one after another, as a list is tidied): the list goes once they stop. */
function presetsSoon(): void {
  clearTimeout(presetsTimer)
  presetsTimer = setTimeout(() => void sendPresets().catch(() => undefined), 2000)
}
export const presetsOutForTest = { sendPresets }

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

async function applyEdit(sha: string, edit: EditRecord, phone: string): Promise<boolean> {
  const had = await get<Record<string, unknown>>(EDIT_STORE, sha)
  if (!isNewer(edit, had)) return false
  received.set(sha, docOf(edit))
  // A step in the photo's History, named as on the photo open (App's fromPhone).
  await noteOutsideChange(sha, keptOf(had), keptOf(edit), `the edit from your ${phone}`).catch(() => undefined)
  // The thumbnail is drawn here again (thumbFor no longer matches).
  await put(EDIT_STORE, { ...edit, id: sha, thumb: '' })
  noteEditMark(sha, { thumb: '', updatedAt: Number(edit.updatedAt ?? 0) })
  return true
}

/** The photos that came in this check, by phone, and where they went. */
let arrived = new Map<string, number>()
/**
 * The photos whose edits came in this check, and from which phone: each
 * saved as it comes, the open photo told once at the end, for the last. A
 * phone sends an edit after each change settles, so a computer that was off
 * found one for every change, and the open photo showed each in turn.
 */
let edited = new Map<string, string>()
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
    await remove(META, collageSentId(m.from))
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
  if (m.kind === 'drop') {
    await unshare(phone.id, m.shas)
    return
  }
  if (m.kind === 'presets') {
    // Kept here; the other phones hear at the end of the check (sendPresets).
    await takeIntoParts(m.presets)
    return
  }
  if (m.kind === 'edit') {
    if (!(await sharedWith(phone.id)).has(m.sha)) await share(phone.id, [m.sha])
    if (await applyEdit(m.sha, m.edit, phone.name)) edited.set(m.sha, phone.name)
    return
  }
  // The phone looking at this computer's photos, or asking for some: answered once this check is done.
  if (m.kind === 'browse' || m.kind === 'want') {
    const asker = phone
    const link = entry.link
    answers.push(() => (m.kind === 'browse' ? answerBrowse(link, asker, m) : answerWant(link, asker, m)))
    return
  }
  if (m.kind !== 'photo') return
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
  if (m.edit) await applyEdit(m.sha, m.edit, phone.name)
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

/** Asked again while a check was going: once it's done, another (what came meanwhile wasn't in its list). */
let again = false

/** Picks up what the phones left on every link, and sends the edits still waiting to go. */
export function checkPhones(): Promise<void> {
  if (checking) {
    again = true
    return checking
  }
  checking = serial(async () => {
    try {
      const rec = await loadRecord()
      if (!rec) return
      arrived = new Map()
      edited = new Map()
      for (const entry of [...rec.links]) {
        if (!rec.links.includes(entry)) continue
        // One link out of reach doesn't keep the others waiting.
        await readBox(entry.link, COMPUTER_BOX, (m) => apply(m, entry, rec)).catch(() => undefined)
      }
      for (const [sha, phone] of edited) emit({ kind: 'edit', sha, phone })
      if (arrived.size) {
        await showFolder(savedTo)
        for (const [phone, count] of arrived) emit({ kind: 'photos', count, phone, folder: savedTo })
      }
      await sendEditsOut(false)
      await sendPresets()
    } catch {
      /* offline: next time */
    } finally {
      checking = null
      runAnswers()
      if (again) {
        again = false
        void checkPhones()
      }
    }
  })
  return checking
}

/* ------------------------------------------------- the phone browsing here */

/** Browses and wants heard in a check, answered one after another (thumbnails take a while). */
const answers: (() => Promise<void>)[] = []
let answering: Promise<void> = Promise.resolve()
function runAnswers(): void {
  for (const fn of answers.splice(0)) answering = answering.then(fn).catch((e) => console.warn('Answering the phone:', e))
}
/** Wait for the answers going out (tests). */
export const answersSent = (): Promise<void> => answering

/** Each phone's latest browse: thumbnails for an older one stop going. */
const latest = new Map<string, string>()

type Browse = Extract<LinkMessage, { kind: 'browse' }>
type Want = Extract<LinkMessage, { kind: 'want' }>

/** Thumbnails go a dozen to a message, 320 px on the long side. */
const THUMBS_AT_ONCE = 12
const REMOTE_THUMB = 320

function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/** A data: URL's bytes and type (an edit's thumbnail, as the Library keeps it). */
function dataUrlBytes(url: string): { bytes: Uint8Array; type: string } | null {
  const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(url)
  if (!m) return null
  const bin = atob(m[2])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return { bytes, type: m[1] }
}

/**
 * The photo's thumbnail made small for the phone's grid (as it is where it
 * can't be drawn smaller): its edit's, as the Library shows it, when it has
 * one; the file's own picture sent with its edit's mark showed the phone the
 * photo unedited (COPYSHOP-9W).
 */
async function remoteThumb(f: PhotoFile, size = REMOTE_THUMB): Promise<string> {
  const sha = await knownSha(f).catch(() => null)
  const rec = sha ? await get<{ thumb?: unknown }>(EDIT_STORE, sha).catch(() => null) : null
  const edited = typeof rec?.thumb === 'string' && rec.thumb ? dataUrlBytes(rec.thumb) : null
  const bytes = edited?.bytes ?? (await thumbBytes(f))
  try {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: edited?.type ?? 'image/jpeg' }))
    const k = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)))
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return toBase64(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 })).arrayBuffer()))
  } catch {
    return toBase64(bytes)
  }
}

/** Sends `photos`' thumbnails (by id) to the phone a few at a time, while this is still its latest browse. */
async function sendThumbs(link: Link, phoneId: string, req: string, photos: { id: string; file: PhotoFile }[]): Promise<void> {
  for (let i = 0; i < photos.length; i += THUMBS_AT_ONCE) {
    if (latest.get(phoneId) !== req) return
    const thumbs: Record<string, string> = {}
    for (const p of photos.slice(i, i + THUMBS_AT_ONCE)) {
      const t = await remoteThumb(p.file).catch((e) => (console.warn('Thumbnail for the phone:', e), null))
      if (t) thumbs[p.id] = t
    }
    if (Object.keys(thumbs).length) await sendMessage(link, phoneBox(phoneId), { kind: 'thumbs', from: FROM_COMPUTER, req, thumbs })
  }
}

/** The places the phone can look: Recent, then the Library's folders. */
async function places(): Promise<{ id: string; name: string }[]> {
  const lib = await loadLibrary()
  return [{ id: RECENT, name: 'Recent' }, ...lib.folders.map((f) => ({ id: f.path, name: f.name }))]
}

/** A folder's photos as the phone sees them: Recent newest first as it is, a folder's newest first too. */
async function photosIn(place: string): Promise<PhotoFile[]> {
  const files = await listPhotos(place).catch(() => [] as PhotoFile[])
  return place === RECENT ? files : [...files].sort((a, b) => b.modified - a.modified)
}

async function answerBrowse(link: Link, phone: LinkedPhone, m: Browse): Promise<void> {
  latest.set(phone.id, m.req)
  const box = phoneBox(phone.id)
  const all = await places()
  if (m.folder === null) {
    const folders: RemoteFolder[] = []
    const covers: { id: string; file: PhotoFile }[] = []
    for (const p of all) {
      const files = await photosIn(p.id)
      if (!files.length && p.id === RECENT) continue
      folders.push({ ...p, count: files.length })
      if (files[0]) covers.push({ id: p.id, file: files[0] })
    }
    await sendMessage(link, box, { kind: 'listing', from: FROM_COMPUTER, req: m.req, folder: null, folders, photos: [], offset: 0, total: folders.length })
    await sendThumbs(link, phone.id, m.req, covers)
    return
  }
  // Only the Library's own places: the phone can't name any other folder here.
  const files = all.some((p) => p.id === m.folder) ? await photosIn(m.folder) : []
  const page = files.slice(m.offset, m.offset + LISTING_PAGE)
  const photos: RemotePhoto[] = []
  for (const f of page) {
    const sha = await knownSha(f).catch(() => null)
    const edited = sha ? !!(await get(EDIT_STORE, sha)) : false
    photos.push({ id: f.path, name: f.name, ...(sha ? { sha } : {}), ...(edited ? { edited: true } : {}) })
  }
  await sendMessage(link, box, { kind: 'listing', from: FROM_COMPUTER, req: m.req, folder: m.folder, folders: [], photos, offset: m.offset, total: files.length })
  await sendThumbs(link, phone.id, m.req, page.map((f) => ({ id: f.path, file: f })))
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path
const parentOf = (path: string) => path.slice(0, Math.max(0, path.length - fileName(path).length - 1))
const isPhoto = (path: string) => PHOTO_EXTENSIONS.includes(fileName(path).split('.').pop()?.toLowerCase() ?? '')

async function answerWant(link: Link, phone: LinkedPhone, m: Want): Promise<void> {
  // Photos in the Library's folders or Recent only: a linked phone can't ask for any other file here.
  const lib = await loadLibrary()
  const recent = new Set((await loadRecent()).map((r) => r.path))
  const allowed = m.ids.filter((p) => isPhoto(p) && (recent.has(p) || lib.folders.some((f) => parentOf(p) === f.path)))
  const files = await photoStats(allowed)
  const found = new Set(files.map((f) => f.path))
  const missing = m.ids.filter((p) => !found.has(p)).map(fileName)
  await sendMessage(link, phoneBox(phone.id), { kind: 'sending', from: FROM_COMPUTER, req: m.req, count: files.length, missing })
  if (!files.length) return
  emit({ kind: 'sending', count: files.length, phone: phone.name })
  const { sendToLinked } = await import('./phoneSend')
  await sendToLinked(phone.id, files, () => undefined, new AbortController().signal, true)
}

const EVERY_MS = 30_000

/**
 * While the app is open (the desktop app only): checks every half minute and
 * when its window comes to the front, once this computer has a link; and
 * sends each shared photo's edit once you're done with it (see editsOut).
 */
export function startPhoneSync(): () => void {
  if (!isNative()) return () => undefined
  // Edits go across by themselves only with AUTO_SYNC; else a photo sent again carries its edit.
  const stopSaves = AUTO_SYNC
    ? onEditSaved((sha, mark) => {
        if (mark) void editChanged(sha)
      })
    : () => undefined
  // Done with a photo: its edit goes a moment later (the last save comes as it closes).
  const stopClosed = onPhotoClosed((sha) => void editsOut().then((o) => o.shas.includes(sha) && sendSoon(sha)))
  window.addEventListener(PARTS_CHANGED, presetsSoon)
  void checkPhones()
  // Each link's doorbell: a phone's message is read the moment it's left, window showing or not.
  const bells = new Map<string, Bell>()
  /** Who each link's doorbell says is there. */
  const here = new Map<string, string[]>()
  void offerToPhones()
  const ringBells = async () => {
    const rec = await loadRecord()
    const want = new Map((rec?.links ?? []).filter((e) => e.phones.length || e.own).map((e) => [e.link.id, e.link]))
    for (const [id, bell] of bells) if (!want.has(id)) (bell.close(), bells.delete(id))
    for (const [id, link] of want)
      if (!bells.has(id))
        bells.set(
          id,
          openBell(link, COMPUTER_BOX, {
            ring: () => void checkPhones(),
            open: () => void checkPhones(),
            present: (p) => {
              // A phone just opened copyshop: it gets the edits waiting, the open photo's too.
              if (p.phones.some((ph) => !online.includes(ph))) void sendEditsOut(true).catch(() => undefined)
              here.set(id, p.phones)
              online = [...new Set([...here.values()].flat())]
              emit({ kind: 'online', phones: online })
            },
            lost: () => {
              here.delete(id)
              online = [...new Set([...here.values()].flat())]
              emit({ kind: 'online', phones: online })
            },
          }),
        )
  }
  void ringBells()
  const offPhones = onPhoneLink((e) => e.kind === 'phones' && void ringBells())
  const t = setInterval(() => {
    // With the doorbell connected, this only catches a ring missed.
    const rung = [...bells.values()].some((b) => b.connected())
    if (document.visibilityState === 'visible' || !rung) void checkPhones()
  }, EVERY_MS)
  const onShow = () => {
    // Put away (hidden, minimised): done for now, so the edits waiting go.
    if (document.visibilityState !== 'visible') return void sendEditsOut(true).catch(() => undefined)
    for (const b of bells.values()) b.wake()
    void checkPhones()
    void offerToPhones()
  }
  document.addEventListener('visibilitychange', onShow)
  window.addEventListener('focus', onShow)
  return () => {
    stopSaves()
    stopClosed()
    window.removeEventListener(PARTS_CHANGED, presetsSoon)
    clearTimeout(presetsTimer)
    offPhones()
    for (const b of bells.values()) b.close()
    bells.clear()
    clearInterval(t)
    document.removeEventListener('visibilitychange', onShow)
    window.removeEventListener('focus', onShow)
  }
}
