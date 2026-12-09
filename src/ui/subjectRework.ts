import type { MaskShape } from '../engine/types'

/**
 * What a change to a streak's subject, made in the app, means for where the
 * streak starts (its outline):
 * - 'none': nothing that moves it (no change, or one the outline doesn't follow);
 * - 'drawn': a drawn subject reshaped, no key: taken in from its outline at once;
 * - 'selection': a selection re-made or brushed, keyed or not: traced from it at once;
 * - 'later': a drawn subject's tone key or edge changed, or it is keyed and its
 *   shape changed: worked out from the photo just after (App's subjectChanged).
 *
 * Only ever asked of a change made to the subject here: opening a photo, undo
 * and redo never ask it, so they never move a streak.
 */
export function subjectRework(before: MaskShape | undefined, now: MaskShape): 'none' | 'drawn' | 'selection' | 'later' {
  if (!before || now === before) return 'none'
  // A selection is the subject itself: its streak starts round it, keyed or
  // not, and Limit to only says how much of it is held in front. Traced from
  // the key, the streak started somewhere else with every change to it, a
  // different streak with hard lines (Dec 8).
  if (now.raster) return now.raster === before.raster ? 'none' : 'selection'
  const keyOf = (m: MaskShape) => JSON.stringify([m.key, m.keyAt, m.keyBand, m.keyOn, m.keyColour, m.keyLevel, m.keySoftness])
  if (keyOf(now) !== keyOf(before)) return 'later'
  if (now.outline === before.outline || now.outline.length < 3) return 'none'
  return now.key !== 'off' ? 'later' : 'drawn'
}
