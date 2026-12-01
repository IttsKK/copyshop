import { get, put, remove } from '../storage/db'
import { SERVER } from './transfer'

/**
 * The desktop app's license, checked with Polar directly (its customer-portal
 * endpoints are made for apps), so activating never depends on copyshop's own
 * server. Each computer takes one of the key's activations; a customer can free one
 * from their Polar account.
 */

const POLAR = 'https://api.polar.sh'
const ORG = 'b6aa1011-52c5-4910-ab65-82b122112f6d'
const STORE = 'meta'
const ID = 'license'
/** How long the app keeps working on its last good check while it can't reach Polar. */
const OFFLINE_GRACE_MS = 30 * 24 * 60 * 60 * 1000

export interface License {
  id: typeof ID
  key: string
  displayKey: string
  activationId: string
  activatedAt: number
  checkedAt: number
  /** The buyer's email as Polar has it, kept once read (null: none of theirs yet; an App Store purchase starts with a stand-in). */
  email?: string | null
}

async function reason(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; detail?: unknown }
    if (res.status === 404) return "That key wasn't found. Check it against your purchase email."
    const detail = typeof body.detail === 'string' ? body.detail : ''
    if (res.status === 403 && /limit/i.test(detail))
      return 'This key is in use on three devices already. Free one under Your purchases, at the foot of getcopyshop.com, then try again.'
    if (detail) return detail
  } catch {
    /* fall through */
  }
  return `The license check didn't work just now (it answered ${res.status}). Try again in a minute, or write to hello@getcopyshop.com.`
}

/** A request that never got an answer (offline, blocked), said plainly. */
const unreachable = () => new Error("Couldn't reach the license check. Check this computer is online, then try again.")

/** What the activation is called in the buyer's account: the kind of computer it's on. */
const deviceLabel = () => {
  const ua = navigator.userAgent
  if (/iPhone|iPod/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  return /Windows/.test(ua) ? 'Windows' : /Linux|X11/.test(ua) ? 'Linux' : /Mac/.test(ua) ? 'Mac' : 'Computer'
}

/** Development: a sample license, to see Settings › License in a browser (?license-test), which keeps none. */
const LICENSE_TEST = import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('license-test')

/** The license as last read or set here (undefined: not read yet), so Settings shows it at once, not a moment later. */
let known: License | null | undefined
export const knownLicense = () => known

export const loadLicense = (): Promise<License | undefined> =>
  (LICENSE_TEST
    ? Promise.resolve<License>({ id: ID, key: 'COPYSHOP-SAMPLE', displayKey: '****-EC8FDC', activationId: 'sample', activatedAt: Date.now() - 9 * 86400000, checkedAt: Date.now() })
    : get<License>(STORE, ID)
  ).then((l) => {
    known = l ?? null
    return l
  })

export type LicenseState = 'checking' | 'valid' | 'invalid' | 'none'

/**
 * Activating, removing, and asking to change the key, heard by the app (which
 * shows the activation sheet) and by Settings.
 */
const events = new EventTarget()
export function onLicense(listener: (state: LicenseState | 'change') => void): () => void {
  const fn = (e: Event) => listener((e as CustomEvent<LicenseState | 'change'>).detail)
  events.addEventListener('license', fn)
  return () => events.removeEventListener('license', fn)
}
const emit = (detail: LicenseState | 'change') => events.dispatchEvent(new CustomEvent('license', { detail }))
/** Settings' "Change…": the app shows the activation sheet over everything. */
export const requestLicenseChange = () => emit('change')

export async function activate(key: string): Promise<License> {
  key = key.trim()
  // The same key again on this computer (after a long time offline, say):
  // its old activation is freed first, so it doesn't take a second of the
  // key's computers.
  const before = await loadLicense()
  if (before && before.key === key) await freeActivation(before)
  const res = await fetch(`${POLAR}/v1/customer-portal/license-keys/activate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key, organization_id: ORG, label: deviceLabel() }),
  }).catch(() => {
    throw unreachable()
  })
  if (!res.ok) throw new Error(await reason(res))
  const body = (await res.json()) as { id: string; license_key: { display_key: string } }
  const license: License = {
    id: ID,
    key,
    displayKey: body.license_key.display_key,
    activationId: body.id,
    activatedAt: Date.now(),
    checkedAt: Date.now(),
  }
  // A new key replaces the old one: free the old activation first.
  const old = await loadLicense()
  if (old && old.key !== key) await freeActivation(old)
  await put(STORE, license)
  known = license
  emit('valid')
  return license
}

/**
 * Whether this computer's license still stands. Asks Polar when it can; offline,
 * trusts the last good answer for a month.
 */
export async function checkLicense(): Promise<'valid' | 'invalid' | 'none'> {
  const license = await loadLicense()
  if (!license) return 'none'
  let res: Response
  try {
    res = await fetch(`${POLAR}/v1/customer-portal/license-keys/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: license.key, organization_id: ORG, activation_id: license.activationId }),
    })
  } catch {
    return Date.now() - license.checkedAt < OFFLINE_GRACE_MS ? 'valid' : 'invalid'
  }
  if (res.ok) {
    const body = (await res.json()) as { status?: string }
    if (body.status === 'granted') {
      await put(STORE, { ...license, checkedAt: Date.now() })
      return 'valid'
    }
    return 'invalid'
  }
  // Only Polar saying the key or this computer's activation is gone counts as
  // invalid. Anything else (a firewall, a captive wifi page or a bot check
  // answering 403, a server error) is treated as being offline: the last good
  // answer stands for a month.
  if (res.status === 404) return 'invalid'
  return Date.now() - license.checkedAt < OFFLINE_GRACE_MS ? 'valid' : 'invalid'
}

/** An App Store purchase's stand-in address (the server's, until the buyer gives theirs): not an email of theirs. */
const standIn = (email: string) => /^appstore-/i.test(email) && /@getcopyshop\.com$/i.test(email)

async function keep(license: License, email: string | null): Promise<License> {
  const next = { ...license, email }
  if (license.email !== email && !LICENSE_TEST) await put(STORE, next)
  known = next
  return next
}

/** The buyer's email, from Polar, kept with the license (undefined: Polar couldn't be reached). */
export async function licenseEmail(license: License): Promise<string | null | undefined> {
  try {
    const res = await fetch(`${POLAR}/v1/customer-portal/license-keys/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: license.key, organization_id: ORG, activation_id: license.activationId }),
    })
    if (!res.ok) return undefined
    const email = ((await res.json()) as { customer?: { email?: string | null } }).customer?.email ?? null
    const theirs = email && !standIn(email) ? email : null
    await keep(license, theirs)
    return theirs
  } catch {
    return undefined
  }
}

/** The license's email changed (copyshop's server checks the key, then Polar's customer takes it): where a lost key is sent. */
export async function changeLicenseEmail(license: License, email: string): Promise<string> {
  const res = await fetch(`${SERVER}/v1/license/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: license.key, email: email.trim() }),
  }).catch(() => {
    throw unreachable()
  })
  const body = (await res.json().catch(() => ({}))) as { email?: string; error?: string }
  if (!res.ok || !body.email) throw new Error(body.error ?? "The email couldn't be changed just now. Try again in a minute.")
  await keep(license, body.email)
  return body.email
}

const freeActivation = (license: License) =>
  fetch(`${POLAR}/v1/customer-portal/license-keys/deactivate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: license.key, organization_id: ORG, activation_id: license.activationId }),
  }).catch(() => undefined)

/** Frees this computer's activation and forgets the key here. */
export async function deactivate(): Promise<void> {
  const license = await loadLicense()
  if (!license) return
  await freeActivation(license)
  await remove(STORE, ID)
  known = null
  emit('none')
}
