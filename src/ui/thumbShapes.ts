import { useSyncExternalStore } from 'react'

/**
 * Each photo's shape (width over height) as its thumbnail showed it, by path,
 * for the Library's rows: every photo at its own shape, a row as high as fits
 * them across. Kept between runs, so a folder opened before is laid out at
 * once; a photo not seen yet counts as 3:2 until its thumbnail is in.
 */
const KEY = 'ui.library.shapes'
const MAX = 4000
export const UNKNOWN_SHAPE = 1.5

let shapes: Record<string, number> = (() => {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : null
    return v && typeof v === 'object' ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
})()
const listeners = new Set<() => void>()
let saving = 0

/** A thumbnail came in at this size: its photo's shape, kept (the rows move only if it changed). */
export function noteShape(path: string, width: number, height: number): void {
  if (!width || !height) return
  const r = Math.round((width / height) * 1000) / 1000
  if (Math.abs((shapes[path] ?? 0) - r) < 0.005) return
  shapes = { ...shapes, [path]: r }
  const keys = Object.keys(shapes)
  if (keys.length > MAX) for (const k of keys.slice(0, keys.length - MAX)) delete shapes[k]
  listeners.forEach((l) => l())
  // Saved once a burst of thumbnails is in, not once each.
  clearTimeout(saving)
  saving = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(shapes))
    } catch {
      /* storage full: kept for this run */
    }
  }, 800)
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Every shape known, re-rendering when one comes in. */
export function useThumbShapes(): Record<string, number> {
  return useSyncExternalStore(subscribe, () => shapes)
}
