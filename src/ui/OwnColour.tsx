import { ColourPicker } from './ColourPicker'

type Rgb = [number, number, number]

const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`
/** What a copy is given first: a red to see on most photos. */
const START_COLOUR: Rgb = [0.85, 0.27, 0.22]

/**
 * A colour of their own for copies (a Copy's one, a Repeat's all): its swatch
 * (None until given one), Clear, and the picker under it while open. Their
 * light and shade are kept, the colour's hue and saturation laid on, as a
 * Color layer. `plural`: said of copies, not one.
 */
export function OwnColour({ value, open, onOpen, onChange, plural }: { value?: Rgb; open: boolean; onOpen: (open: boolean) => void; onChange: (colour: Rgb | undefined) => void; plural?: boolean }) {
  return (
    <>
      <div className="field valued copy-colour">
        <span title={`A colour of ${plural ? 'their' : 'its'} own: ${plural ? 'their' : 'its'} light and shade kept, the colour's hue and strength, as a Color layer`}>Colour</span>
        <button
          className={`copy-swatch${value ? '' : ' none'}${open ? ' on' : ''}`}
          style={value ? { background: hex(value) } : undefined}
          title={value ? `Change ${plural ? 'their' : 'its'} colour` : `Give ${plural ? 'them a colour of their' : 'it a colour of its'} own`}
          onClick={() => {
            if (!value) onChange(START_COLOUR)
            onOpen(!(open && value))
          }}
        >
          {value ? '' : 'None'}
        </button>
        {value && (
          <button
            className="link"
            title={`Back to ${plural ? 'their' : 'its'} own colours`}
            onClick={() => {
              onChange(undefined)
              onOpen(false)
            }}
          >
            Clear
          </button>
        )}
      </div>
      {open && value && <ColourPicker value={value} onChange={onChange} />}
    </>
  )
}
