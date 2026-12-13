import { freeCopyAt, repeatCopies } from '../engine/repeat'
import type { RecolourTarget } from '../engine/recolour'
import { takesCopy } from '../engine/recolourCopies'
import type { RepeatParams, RepeatPoint } from '../engine/repeatParams'
import type { Rect, Size } from '../engine/types'
import { toView } from './lensView'

/** A Recolour part that is a repeat's copies, open in its list: its copies marked on the photo, each clicked in or out of it. */
export interface RecolourCopiesEditor {
  repeat: RepeatParams
  /** The box round the repeat's piece (pieceBoxOf), fractions of the mask frame. */
  box: { x: number; y: number; width: number; height: number }
  of: RecolourTarget
  /** Copy `k` (0-based) or the original, in the part or out of it. */
  onToggle: (k: number | 'original') => void
}

interface Props {
  editor: RecolourCopiesEditor
  /** The frame masks (and Repeat's points) are kept in, in print pixels. */
  frame: Rect
  region: Rect
  css: Size
}

/**
 * Where a repeat's copies and its original are, in frame pixels, as the
 * engine lays them out (repeatCopies): copies in their order, the original
 * null when it is out of the photo.
 */
export function copyMarks(r: RepeatParams, box: RecolourCopiesEditor['box'], frame: Size): { copies: { x: number; y: number }[]; original: { x: number; y: number } | null } {
  const toPx = (p: RepeatPoint) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const piece = { width: box.width * frame.width, height: box.height * frame.height }
  const centre = { x: (box.x + box.width / 2) * frame.width, y: (box.y + box.height / 2) * frame.height }
  const copies = repeatCopies(r, centre, piece, toPx, { x: frame.width / 2, y: frame.height / 2 })
  const original = r.layout === 'free' ? (r.original === null ? null : r.original ? freeCopyAt(r.original, piece, toPx) : centre) : r.hideOriginal ? null : centre
  return { copies, original }
}

/**
 * A Recolour part's copies on the photo: a number at each of its repeat's
 * copies (as its chips have them) and a mark on the original, filled when
 * the part takes it. A click puts it in the part or takes it out; the
 * photo round them is left to the other tools.
 */
export function RecolourCopiesOverlay({ editor, frame, region, css }: Props) {
  const sx = css.width / region.width
  const sy = css.height / region.height
  const toCss = (p: { x: number; y: number }) => {
    const v = toView({ x: frame.x + p.x, y: frame.y + p.y })
    return { x: (v.x - region.x) * sx, y: (v.y - region.y) * sy }
  }
  const { copies, original } = copyMarks(editor.repeat, editor.box, frame)
  const click = (k: number | 'original') => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    editor.onToggle(k)
  }
  const O = original && toCss(original)
  return (
    <svg className="repeat-overlay recolour-copies" width={css.width} height={css.height}>
      {O && (
        <g className={`recolour-mark original${editor.of.original ? ' on' : ''}`} transform={`translate(${O.x} ${O.y})`} onPointerDown={click('original')}>
          <rect x={-27} y={-10} width={54} height={20} rx={10} />
          <text y={0.5}>Original</text>
          <title>{editor.of.original ? 'Click to leave the original as it is' : 'Click to recolour the original too'}</title>
        </g>
      )}
      {copies.map((c, k) => {
        const P = toCss(c)
        const on = takesCopy(editor.of, k)
        return (
          <g key={k} className={`recolour-mark${on ? ' on' : ''}`} transform={`translate(${P.x} ${P.y})`} onPointerDown={click(k)}>
            <circle r={10} />
            <text y={0.5}>{k + 1}</text>
            <title>{on ? `Click to leave copy ${k + 1} as it is` : `Click to recolour copy ${k + 1}`}</title>
          </g>
        )
      })}
    </svg>
  )
}
