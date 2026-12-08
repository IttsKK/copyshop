import type { Selection } from './segment'

/**
 * Selecting a subject a click at a time: each click after the first changes
 * only the part of the selection it is on. The model reads every click again
 * each time and can answer quite differently: a click adding a missed wheel
 * dropped the roof, and a later click could lose what was fine. So its answer
 * is laid over what was showing: a click that adds keeps, of what the answer
 * adds, only the piece joined to where it clicked; a click that takes away
 * removes, of what the answer drops, only the piece joined to it. Everything
 * else stays as it was.
 */

/** What was showing before the click: one mask, its grid's size. */
export interface PickBase {
  mask: Uint8Array
  width: number
  height: number
}

/** The base on another grid (nearest cell): a sharper answer comes at a finer size than a click's. */
function onGrid(base: PickBase, width: number, height: number): Uint8Array {
  if (base.width === width && base.height === height) return base.mask
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const by = Math.min(base.height - 1, Math.floor(((y + 0.5) * base.height) / height))
    for (let x = 0; x < width; x++) out[y * width + x] = base.mask[by * base.width + Math.min(base.width - 1, Math.floor(((x + 0.5) * base.width) / width))]
  }
  return out
}

/**
 * The cells of `changed` joined (8 ways) to the click, or, where the click
 * itself isn't in it, to the nearest changed cell within `reach` cells of it.
 * Marked in `into` (1); false when there is nothing near.
 */
function joinedToClick(changed: Uint8Array, width: number, height: number, cx: number, cy: number, reach: number, into: Uint8Array): boolean {
  let start = -1
  const at = cy * width + cx
  if (changed[at]) start = at
  else {
    // Out from the click in growing rings, for the nearest changed cell.
    for (let r = 1; r <= reach && start < 0; r++)
      for (let dy = -r; dy <= r && start < 0; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
          const x = cx + dx
          const y = cy + dy
          if (x < 0 || y < 0 || x >= width || y >= height) continue
          if (changed[y * width + x]) {
            start = y * width + x
            break
          }
        }
  }
  if (start < 0) return false
  const stack = new Int32Array(width * height)
  let top = 0
  stack[top++] = start
  into[start] = 1
  while (top) {
    const i = stack[--top]
    const x = i % width
    const y = (i - x) / width
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const j = ny * width + nx
        if (changed[j] && !into[j]) {
          into[j] = 1
          stack[top++] = j
        }
      }
  }
  return true
}

/**
 * The model's answer to the clicks laid over what was showing (`base`): each
 * reading becomes the base with the piece the last click changed, added
 * (`add`) or taken away. `click` in fractions of the photo.
 */
export function combineWithBase(sel: Selection, base: PickBase, click: { x: number; y: number }, add: boolean): Selection {
  const { width, height } = sel
  const was = onGrid(base, width, height)
  const cx = Math.min(width - 1, Math.max(0, Math.floor(click.x * width)))
  const cy = Math.min(height - 1, Math.max(0, Math.floor(click.y * height)))
  // A click a little off the part it meant still finds it: 2% of the long side.
  const reach = Math.max(2, Math.round(Math.max(width, height) * 0.02))
  const masks = sel.masks.map((answer) => {
    const changed = new Uint8Array(width * height)
    for (let i = 0; i < changed.length; i++) changed[i] = add ? (answer[i] && !was[i] ? 1 : 0) : (was[i] && !answer[i] ? 1 : 0)
    const piece = new Uint8Array(width * height)
    joinedToClick(changed, width, height, cx, cy, reach, piece)
    const out = new Uint8Array(width * height)
    for (let i = 0; i < out.length; i++) out[i] = add ? (was[i] || piece[i] ? 1 : 0) : (was[i] && !piece[i] ? 1 : 0)
    return out
  })
  return { ...sel, masks }
}
