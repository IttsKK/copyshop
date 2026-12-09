/**
 * The photo open for editing here, if any. A linked device is sent a photo's
 * edit once you're done with it (another photo opened, the editor closed, the
 * app put away), not after every pause while you work on it.
 */
let open: string | null = null
const listeners = new Set<(closed: string) => void>()

/** Called by the editor as a photo opens (its SHA-256) or closes (null). */
export function photoOpen(sha: string | null): void {
  if (sha === open) return
  const closed = open
  open = sha
  if (closed) for (const l of listeners) l(closed)
}

export const openPhoto = (): string | null => open

export function onPhotoClosed(listener: (sha: string) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
