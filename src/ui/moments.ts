import { reduceMotionStore } from './state/settings'

/*
 * A little ceremony at a few finished moments, in copyshop's print-shop terms
 * (Delight.tsx): an export's ink stamp, a recipe saved as its card. Photos
 * coming into the Library are dealt in (Filmstrip's PhotoThumb, delight.css).
 * Reduce motion (the app's or the system's) leaves it all out.
 */

const systemReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether moments are marked now: not while motion is reduced. */
export const momentsOn = (): boolean => !reduceMotionStore.get() && !systemReduced()

/** A moment to mark: a photo exported, a recipe of your own saved. */
export type Moment = { kind: 'export' } | { kind: 'recipe-saved' }

const listeners = new Set<(m: Moment) => void>()

export function celebrate(moment: Moment): void {
  if (!momentsOn()) return
  for (const l of listeners) l(moment)
}

export function onMoment(listener: (m: Moment) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
