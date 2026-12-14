import type { CollagePiece } from '../engine/types'
import { PIECE_COLOUR_AMOUNT } from '../engine/collage'
import { Slider } from './controls'

/** The colours a collage piece can be tinted toward in one click; any other from the picker. */
const SWATCHES: [string, string][] = [
  ['#e8b04a', 'Gold'],
  ['#e57a3c', 'Orange'],
  ['#d93a3a', 'Red'],
  ['#e8689f', 'Pink'],
  ['#8a58d6', 'Violet'],
  ['#3a78e0', 'Blue'],
  ['#2bb3a6', 'Teal'],
  ['#4aa84e', 'Green'],
]

export type PieceColourPatch = Pick<CollagePiece, 'colour' | 'colourAmount' | 'warmth' | 'magenta'>

interface Props {
  piece: Pick<CollagePiece, 'colour' | 'colourAmount' | 'warmth' | 'magenta'>
  onChange: (patch: PieceColourPatch) => void
}

/**
 * A collage piece's colour: a colour to tint its image toward (a swatch, or
 * any from the picker), and how strongly. Choosing one lets go of Warmth and
 * Tint set before (the earlier way to colour a piece).
 */
export function PieceColour({ piece, onChange }: Props) {
  const chosen = piece.colour?.toLowerCase()
  const named = SWATCHES.find(([hex]) => hex === chosen)
  const own = !!chosen && !named
  const choose = (colour: string | undefined) => onChange({ colour, warmth: undefined, magenta: undefined })
  return (
    <div className="piece-colour">
      <div className="piece-colour-swatches" role="radiogroup" aria-label="Tint toward">
        <button
          className={`piece-colour-swatch none${!chosen && !piece.warmth && !piece.magenta ? ' on' : ''}`}
          role="radio"
          aria-checked={!chosen}
          title={piece.warmth || piece.magenta ? 'Its own colour (also clears the warmth and tint set before)' : 'Its own colour'}
          onClick={() => choose(undefined)}
        />
        {SWATCHES.map(([hex, name]) => (
          <button
            key={hex}
            className={`piece-colour-swatch${chosen === hex ? ' on' : ''}`}
            role="radio"
            aria-checked={chosen === hex}
            title={name}
            style={{ background: hex }}
            onClick={() => choose(hex)}
          />
        ))}
        <label className={`piece-colour-swatch pick${own ? ' on' : ''}`} title="Any colour" style={own ? { background: chosen } : undefined}>
          <input type="color" value={chosen ?? '#e8b04a'} onChange={(e) => choose(e.target.value)} />
        </label>
      </div>
      {chosen && (
        <Slider
          label="Strength"
          title="How strongly the image is tinted toward the colour; its light and shade stay"
          value={piece.colourAmount ?? PIECE_COLOUR_AMOUNT}
          def={PIECE_COLOUR_AMOUNT}
          min={0.05}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(colourAmount) => onChange({ colourAmount })}
        />
      )}
    </div>
  )
}
