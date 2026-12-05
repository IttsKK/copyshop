import { fitRepeat, type RepeatParams } from '../engine/repeatParams'

/**
 * Repeat's styles: ready-made looks for a repeat that already has its piece,
 * as the streak styles are for a streak (StreakSettings' Bars) and the phone
 * app's Starts are for its repeats. Pointing at one shows it on the photo;
 * clicking it sets it; the one a repeat still matches is lit. The piece, and
 * a path already drawn, are kept.
 */
export interface RepeatStyle {
  id: string
  name: string
  hint: string
  patch: Partial<RepeatParams>
}

/** What a style always sets back, so none leaves another's settings behind. */
const PLAIN: Partial<RepeatParams> = {
  both: undefined,
  mirror: undefined,
  vanish: undefined,
  angle: undefined,
  stagger: 0,
  turnEase: undefined,
  straight: undefined,
  pieceOnPath: 'start',
  centre: undefined,
  rings: undefined,
  ringSize: undefined,
  twist: undefined,
}

/** The phone's Starts (src/mobile/phoneRepeats.ts STARTS), in its order, then the circles. */
export const REPEAT_STYLES: RepeatStyle[] = [
  { id: 'stack', name: 'Stack', hint: 'Copies rising above it, fading', patch: { layout: 'grid', across: 0, up: 4, spacing: [1, 1], fitPending: 'reach', size: [1, 1], turn: [0, 0], opacity: [1, 0.3], behind: true, blend: 'normal' } },
  { id: 'shrink', name: 'Shrink', hint: 'Smaller copies into the distance', patch: { layout: 'grid', across: 0, up: 5, spacing: [0.8, 0.3], fitPending: 'reach', size: [0.85, 0.3], turn: [0, 0], opacity: [1, 0.45], behind: true, blend: 'normal' } },
  { id: 'echo', name: 'Echo', hint: 'Overlapping copies trailing off to the side', patch: { layout: 'grid', across: 5, up: 0, spacing: [0.4, 0.4], fitPending: 'within', size: [1, 1], turn: [0, 0], opacity: [0.85, 0.12], behind: true, blend: 'normal' } },
  { id: 'trail', name: 'Trail', hint: 'Copies along a path, smaller and fainter toward its end', patch: { layout: 'path', count: 8, followPath: true, size: [1, 0.6], turn: [0, 0], opacity: [1, 0.4], behind: true, blend: 'normal' } },
  { id: 'twist', name: 'Twist', hint: 'Copies turning as they rise', patch: { layout: 'grid', across: 0, up: 6, spacing: [0.7, 0.45], fitPending: 'within', size: [0.95, 0.5], turn: [15, 160], opacity: [1, 0.35], behind: true, blend: 'normal' } },
  { id: 'ghost', name: 'Ghost', hint: 'Faint copies over it, drifting to the side', patch: { layout: 'grid', across: 4, up: 0, spacing: [0.35, 0.35], fitPending: 'within', size: [1, 1.06], turn: [0, 0], opacity: [0.5, 0.08], behind: false, blend: 'normal' } },
  { id: 'circle', name: 'Wheel', hint: 'Copies all the way round a point, turning as they go, like spokes', patch: { layout: 'circle', count: 8, followPath: true, size: [1, 1], turn: [0, 0], opacity: [1, 1], behind: true, blend: 'normal' } },
  {
    id: 'mirrored',
    name: 'Mirrored',
    hint: 'Copies round a point, every other one flipped, as a kaleidoscope shows them',
    patch: { layout: 'circle', count: 8, followPath: true, mirror: true, size: [1, 1], turn: [0, 0], opacity: [1, 1], behind: true, blend: 'normal' },
  },
]

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3
const samePair = (a: [number, number], b?: [number, number]) => !!b && near(a[0], b[0]) && near(a[1], b[1])

/** The style a repeat still looks like (its layout, sizes, turn, fade, blend; a circle's mirroring), or null. */
export function repeatStyleOf(r: RepeatParams): string | null {
  for (const s of REPEAT_STYLES) {
    const p = s.patch
    if (p.layout !== r.layout || !samePair(r.size, p.size) || !samePair(r.turn, p.turn) || !samePair(r.opacity, p.opacity) || r.behind !== p.behind || r.blend !== p.blend) continue
    if (p.layout === 'circle' && !!p.mirror !== !!r.mirror) continue
    return s.id
  }
  return null
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * A repeat given a style, fitted to its piece at once (so pointing at the
 * style shows it as clicking will): the piece kept, and a path already drawn
 * kept. A circle goes round the middle of the photo, or, with the piece
 * there already, round a point just under it, so there is a ring to see.
 */
export function withRepeatStyle(r: RepeatParams, id: string, box: Box | null): RepeatParams {
  const s = REPEAT_STYLES.find((x) => x.id === id) ?? REPEAT_STYLES[0]
  let next: RepeatParams = { ...r, ...PLAIN, ...s.patch }
  for (const k of Object.keys(next) as (keyof RepeatParams)[]) if (next[k] === undefined) delete next[k]
  if (s.patch.layout === 'path') {
    if (r.layout === 'path' && r.path.length) next = { ...next, path: r.path, pieceOnPath: r.pieceOnPath }
    else next = { ...next, path: [], fitPending: 'reach' }
  }
  if (s.patch.layout === 'circle' && box) {
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const size = Math.max(box.width, box.height)
    if (Math.hypot(cx - 0.5, cy - 0.5) < size * 0.6) next = { ...next, centre: { x: cx, y: Math.min(1, cy + box.height * 0.9) } }
  }
  if (next.fitPending && box) {
    const { fitPending, ...rest } = next
    next = { ...rest, ...fitRepeat(next, box, false, fitPending === 'within', fitPending === 'any') }
  }
  return next
}
