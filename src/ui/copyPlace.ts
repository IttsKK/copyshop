/**
 * Where a copy goes beside `like` (fractions of the photo): a little apart
 * from it on the right, or, with no room there, at the left of the next row
 * down (up, at the bottom), so the new one is clear of the last.
 */
export function besideOf(like: { x: number; y: number; scale: number }, box: { width: number; height: number } | null): { x: number; y: number } {
  const w = Math.min(0.9, (box?.width ?? 0.2) * like.scale)
  const h = Math.min(0.9, (box?.height ?? 0.2) * like.scale)
  const gap = 0.02
  const x = like.x + w + gap
  if (x + w / 2 <= 1) return { x, y: like.y }
  const down = like.y + h + gap
  const y = down + h / 2 <= 1 ? down : Math.max(h / 2, like.y - h - gap)
  return { x: Math.min(0.5, w / 2 + gap), y }
}
