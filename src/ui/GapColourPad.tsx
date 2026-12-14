import { useEffect } from 'react'
import { CloseIcon } from './icons'
import { PieceColour, type PieceColourPatch } from './PieceColour'
import type { CollagePiece } from '../engine/types'

interface Props {
  /** Where it was clicked on the screen: the pad opens beside it. */
  at: { x: number; y: number }
  piece: Pick<CollagePiece, 'colour' | 'colourAmount' | 'warmth' | 'magenta'>
  onChange: (patch: PieceColourPatch) => void
  onClose: () => void
  /** Whose colour it is, as numbered on the photo ("Piece 2"). */
  name?: string
}

const WIDTH = 196

/**
 * A piece's colour, beside it on the photo, opened with its Colour button: a
 * colour to tint its image toward and how strongly, the gap changing as it
 * is chosen. The same as Colour in the piece's settings, without going to
 * the panel.
 */
export function GapColourPad({ at, piece, onChange, onClose, name }: Props) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  // Beside the click, kept on the screen.
  const left = Math.min(window.innerWidth - WIDTH - 40, at.x + 18)
  const top = Math.min(window.innerHeight - 200, Math.max(8, at.y - 60))
  return (
    <div className="gap-colour" style={{ left, top, width: WIDTH }} role="group" aria-label="Its colour" onPointerDown={(e) => e.stopPropagation()}>
      <div className="gap-colour-head">
        <b>{name ? `${name} colour` : 'Colour'}</b>
        <span />
        <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
          <CloseIcon size={10} />
        </button>
      </div>
      <PieceColour piece={piece} onChange={onChange} />
    </div>
  )
}
