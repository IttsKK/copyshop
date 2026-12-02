/**
 * Undo while a window is open over the app (Parts not to use, Settings): the
 * window's own steps, if it has them, never the photo's edit behind it.
 */
type Steps = { undo: () => void; redo: () => void }
let current: Steps | null = null

/** A window that has steps of its own takes Undo and Redo while it is open; returns its letting go. */
export function holdUndo(steps: Steps): () => void {
  current = steps
  return () => {
    if (current === steps) current = null
  }
}

/** Undo or Redo for a window open over the app: true when one took it (or it went nowhere), false for the photo's. */
export function windowUndo(redo: boolean): boolean {
  if (current) {
    if (redo) current.redo()
    else current.undo()
    return true
  }
  // Any other window open over the app: the photo behind it stays as it is.
  return !!document.querySelector('.overlay [role="dialog"], .settings-window')
}
