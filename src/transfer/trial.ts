import { get, put } from '../storage/db'
import type { LicenseState } from './license'

/**
 * The desktop app's 7-day trial of everything (copyshop's own builds only:
 * a build from the source has no license at all, platform/build.ts).
 *
 * Its start is kept with the license, in the 'meta' records on disk. Nothing
 * more: a reinstall that clears them starts it again, which is accepted.
 * When it ends the app still opens, with every photo, edit and the Library
 * there to look at; editing and exporting wait for a license.
 */

export const TRIAL_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
const STORE = 'meta'

interface TrialRecord {
  id: 'trial'
  startedAt: number
  /** The trial's end said once, when the app first opened after it. */
  endSeen?: boolean
}

export interface TrialState {
  active: boolean
  /** Whole days left, counting today: 7 on the first day, 1 on the last, 0 once over. */
  daysLeft: number
  endsAt: number
}

export function trialState(startedAt: number, now = Date.now()): TrialState {
  const endsAt = startedAt + TRIAL_DAYS * DAY_MS
  const active = now < endsAt
  // A clock set back before the start still counts no more than the trial's length.
  return { active, endsAt, daysLeft: active ? Math.min(TRIAL_DAYS, Math.max(1, Math.ceil((endsAt - now) / DAY_MS))) : 0 }
}

/**
 * What this computer may do: 'paid' (a license, or a build that needs none),
 * 'trial' (everything, for now), 'ended' (the trial is over: look, don't
 * edit or export), 'none' (the first screen: start the trial or enter a key),
 * 'invalid' (the license stopped working: asks for a key, as before),
 * 'checking' (reading the license at launch).
 */
export type Access = 'paid' | 'trial' | 'ended' | 'none' | 'invalid' | 'checking'

export function accessOf(license: LicenseState, trialStartedAt: number | null, now = Date.now()): Access {
  if (license === 'valid') return 'paid'
  if (license === 'checking') return 'checking'
  if (license === 'invalid') return 'invalid'
  if (trialStartedAt === null) return 'none'
  return trialState(trialStartedAt, now).active ? 'trial' : 'ended'
}

/** Editing and exporting: with a license or in the trial. */
export const canEdit = (access: Access): boolean => access === 'paid' || access === 'trial'

/** The license sheet over everything, nothing else answering: before the trial, and for a license that stopped working. */
export const blocksApp = (access: Access): boolean => access === 'none' || access === 'invalid'

export const loadTrial = () => get<TrialRecord>(STORE, 'trial')

/** When the trial started on this computer, if it did. */
export const trialStartedAt = async (): Promise<number | null> => (await loadTrial())?.startedAt ?? null

/** Starts the trial from now (once: a trial already started keeps its start). */
export async function startTrial(now = Date.now()): Promise<number> {
  const had = await loadTrial()
  if (had) return had.startedAt
  await put<TrialRecord>(STORE, { id: 'trial', startedAt: now })
  return now
}

/**
 * Whether to say the trial has ended now: true the first time it's asked
 * after the end, and never again.
 */
export async function takeEndNotice(now = Date.now()): Promise<boolean> {
  const rec = await loadTrial()
  if (!rec || rec.endSeen || trialState(rec.startedAt, now).active) return false
  await put<TrialRecord>(STORE, { ...rec, endSeen: true })
  return true
}

/** "3 days left in trial", for the top bar and Settings. */
export const trialLabel = (t: TrialState) => (t.active ? `${t.daysLeft === 1 ? '1 day' : `${t.daysLeft} days`} left in trial` : 'Trial ended')

/* ------------------------------------------------- shared with Settings */

/** What the app goes by now (App works it out), for Settings' license section. */
export interface TrialView {
  access: Access
  trial: TrialState | null
}
let view: TrialView = { access: 'paid', trial: null }
const subscribers = new Set<() => void>()
export const trialView = {
  get: (): TrialView => view,
  subscribe: (fn: () => void) => {
    subscribers.add(fn)
    return () => void subscribers.delete(fn)
  },
}
export function publishTrialView(next: TrialView): void {
  if (next.access === view.access && next.trial?.daysLeft === view.trial?.daysLeft && next.trial?.active === view.trial?.active) return
  view = next
  subscribers.forEach((fn) => fn())
}

const buyRequests = new Set<() => void>()
/** Settings' Buy: the app shows the buying sheet. */
export const requestBuy = () => buyRequests.forEach((fn) => fn())
export function onBuyRequest(fn: () => void): () => void {
  buyRequests.add(fn)
  return () => void buyRequests.delete(fn)
}
