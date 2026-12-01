import { persistedStore, useStore } from './state/store'
import { reduceMotionStore } from './state/settings'

/*
 * A little ceremony at the moments something is finished: in copyshop's own
 * print-shop terms (paper, ink, halftone, stamps, registration marks), never
 * confetti. How much is a setting while it's tried out (Settings › About ›
 * Advanced): safe, bold, or wild. Reduce motion (the app's or the system's)
 * turns it all off.
 */

export type DelightLevel = 'off' | 'safe' | 'bold' | 'wild'

export const delightStore = persistedStore<DelightLevel>('settings.delight', 'safe')
export const useDelight = () => useStore(delightStore)

const systemReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The level now: off while motion is reduced. */
export const delightNow = (): DelightLevel => (reduceMotionStore.get() || systemReduced() ? 'off' : delightStore.get())

/** A moment to mark: a photo exported (its picture, an object URL, for the print), a recipe put on. */
export type Moment = { kind: 'export'; picture: string | null } | { kind: 'recipe' }

const listeners = new Set<(m: Moment) => void>()

export function celebrate(moment: Moment): void {
  if (delightNow() === 'off') return
  for (const l of listeners) l(moment)
}

export function onMoment(listener: (m: Moment) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
