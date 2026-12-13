import type { RecolourTarget } from '../engine/recolour'
import { takesCopy } from '../engine/recolourCopies'
import type { RepeatParams } from '../engine/repeatParams'
import type { MaskShape, Rect, Size } from '../engine/types'
import { copyMarks, pieceCorners, type CopyKey, type PlacedPiece } from './copyHit'
import { toView } from './lensView'

/**
 * Repeat's and Copy's pieces marked on the photo for Recolour: a number at
 * each copy and a mark on each original, filled when the part takes it.
 * With `onToggle` (a part open in the list) a mark is clicked in or out of
 * it; without (Select picking), the marks only show what a click there
 * does, and the piece under the pointer is outlined.
 */
export interface RecolourCopiesEditor {
  items: {
    repeat: RepeatParams & { id: string }
    /** Its piece's mask, and the box round it (pieceBoxOf), fractions of the mask frame. */
    mask: MaskShape
    box: { x: number; y: number; width: number; height: number }
    /** What the part takes of it; none, nothing yet. */
    of?: RecolourTarget | null
    /** Its numbers shown (false: only outlined under the pointer, Recolour open with nothing else on the photo). */
    marks?: boolean
  }[]
  /** The piece under the pointer, outlined; `at` (frame pixels), where to say what a click does. */
  hover?: { repeat: string; key: CopyKey; at?: { x: number; y: number }; hint?: string } | null
  onToggle?: (repeat: string, k: CopyKey) => void
}

interface Props {
  editor: RecolourCopiesEditor
  /** The frame masks (and Repeat's points) are kept in, in print pixels. */
  frame: Rect
  region: Rect
  css: Size
}

/** A piece's own outline where it is drawn (frame pixels): its drawn outline moved there, or its box for a selection. */
function placedOutline(mask: MaskShape, c: PlacedPiece, centre: { x: number; y: number }, piece: Size, frame: Size): { x: number; y: number }[] {
  if (mask.raster || mask.outline.length < 3) return pieceCorners(c, piece)
  const cos = Math.cos(c.turn)
  const sin = Math.sin(c.turn)
  const sx = c.scale * (c.flipX ? -1 : 1)
  const sy = c.scale * (c.flipY ? -1 : 1)
  return mask.outline.map((q) => {
    const u = (q.x * frame.width - centre.x) * sx
    const v = (q.y * frame.height - centre.y) * sy
    return { x: c.x + cos * u - sin * v, y: c.y + sin * u + cos * v }
  })
}

export function RecolourCopiesOverlay({ editor, frame, region, css }: Props) {
  const sx = css.width / region.width
  const sy = css.height / region.height
  const toCss = (p: { x: number; y: number }) => {
    const v = toView({ x: frame.x + p.x, y: frame.y + p.y })
    return { x: (v.x - region.x) * sx, y: (v.y - region.y) * sy }
  }
  const live = !!editor.onToggle
  const click = (repeat: string, k: CopyKey) => (e: React.PointerEvent) => {
    if (!editor.onToggle) return
    e.stopPropagation()
    e.preventDefault()
    editor.onToggle(repeat, k)
  }
  return (
    <svg className={`repeat-overlay recolour-copies${live ? '' : ' passive'}`} width={css.width} height={css.height}>
      {editor.items.map(({ repeat, mask, box, of, marks: numbered = true }) => {
        const marks = copyMarks(repeat, box, frame)
        const hovered = editor.hover?.repeat === repeat.id ? editor.hover.key : null
        const hoverPiece = hovered === null ? null : hovered === 'original' ? marks.original : marks.copies.find((c) => c.key === hovered)
        const O = numbered && marks.original && toCss(marks.original)
        const originalOn = !!of?.original
        return (
          <g key={repeat.id}>
            {hoverPiece && <path className="recolour-hover" d={`M${placedOutline(mask, hoverPiece, marks.centre, marks.piece, frame).map((p) => { const q = toCss(p); return `${q.x.toFixed(1)} ${q.y.toFixed(1)}` }).join(' L')} Z`} />}
            {O && (
              <g className={`recolour-mark original${originalOn ? ' on' : ''}`} transform={`translate(${O.x} ${O.y})`} onPointerDown={click(repeat.id, 'original')}>
                <rect x={-27} y={-10} width={54} height={20} rx={10} />
                <text y={0.5}>Original</text>
                {live && <title>{originalOn ? 'Click to leave the original as it is' : 'Click to recolour the original too'}</title>}
              </g>
            )}
            {numbered && marks.copies.map((c) => {
              const k = c.key as number
              const P = toCss(c)
              const on = !!of && takesCopy(of, k)
              return (
                <g key={k} className={`recolour-mark${on ? ' on' : ''}`} transform={`translate(${P.x} ${P.y})`} onPointerDown={click(repeat.id, k)}>
                  <circle r={10} />
                  <text y={0.5}>{k + 1}</text>
                  {live && <title>{on ? `Click to leave copy ${k + 1} as it is` : `Click to recolour copy ${k + 1}`}</title>}
                </g>
              )
            })}
          </g>
        )
      })}
      {editor.hover?.at && editor.hover.hint && (() => {
        const P = toCss(editor.hover.at)
        return (
          <text className="recolour-hint" x={P.x + 14} y={P.y + 26}>
            {editor.hover.hint}
          </text>
        )
      })()}
    </svg>
  )
}
