import { useContext, useRef } from 'react'
import type { SetStateAction } from 'react'
import { MAX_PICKS, newPick, PICK_ACTIONS, type ColourPick } from '../../engine/colourPicks'
import type { Palette } from '../../engine/palette'
import type { BlendParams, Rgb } from '../../engine/types'
import { ColourField, DropperContext, toCss } from '../ColourField'
import { EditBox } from '../EditBox'
import { percent, Slider } from '../controls'
import { CloseIcon } from '../icons'

interface Props {
  picks: ColourPick[]
  palette: Palette
  setBlend: (next: SetStateAction<BlendParams>) => void
  /**
   * Black & white's Kept colours: only the picks kept as they are, each one
   * new kept too, and no What it does (the same list as Colour's, shown there).
   */
  keepOnly?: boolean
}

/**
 * Colours picked from the photo, each kept as it is in the photo, changed to
 * another colour, or greyed (engine/colourPicks.ts). Picked from the original
 * photo, which shows while picking: what the colour really is, not what the
 * look made of it.
 */
export function ColourPicks({ picks: all, palette, setBlend, keepOnly = false }: Props) {
  const NEW = keepOnly ? 'colour-pick:new-kept' : 'colour-pick:new'
  const picks = keepOnly ? all.filter((p) => p.action === 'keep') : all
  const dropper = useContext(DropperContext)
  // The newest list, for the dropper's answers (they arrive after this render).
  const now = useRef(all)
  now.current = all
  const setPicks = (next: ColourPick[]) =>
    // Picked colours are Colour's: it comes on with the first. Kept in Black & white, they work with it.
    setBlend((b) => ({
      ...b,
      modules: keepOnly ? b.modules : { ...b.modules, colour: true },
      effects: { ...b.effects, grade: { ...b.effects.grade, picks: next } },
    }))
  const change = (id: string, patch: Partial<ColourPick>) => setPicks(now.current.map((p) => (p.id === id ? { ...p, ...patch } : p)))

  const pickNew = () => {
    if (!dropper) return
    if (dropper.activeId === NEW) return dropper.cancel()
    let made: string | null = null
    dropper.start(
      NEW,
      (colour) => {
        if (!colour) {
          // Put back: the one being made goes.
          if (made) setPicks(now.current.filter((p) => p.id !== made))
          made = null
          return
        }
        if (made) return change(made, { colour })
        const p = newPick(colour, now.current.length)
        made = p.id
        setPicks([...now.current, p])
      },
      undefined,
      'original',
    )
  }
  const pickAgain = (p: ColourPick) => {
    if (!dropper) return
    const id = `colour-pick:${p.id}`
    if (dropper.activeId === id) return dropper.cancel()
    const before = p.colour
    dropper.start(id, (colour) => change(p.id, { colour: colour ?? before }), undefined, 'original')
  }

  const adding = dropper?.activeId === NEW
  return (
    <div className="colour-group colour-picks">
      {keepOnly ? (
        <h3 title="Colours that stay as they are in the photo while the rest goes black and white. They are Colour's Picked colours, kept.">Kept colours</h3>
      ) : (
        <h3 title="Colours picked from the photo: each kept as it is, changed to another, or greyed, whatever the rest of the look does">Picked colours</h3>
      )}
      {picks.map((p, i) => {
        const again = dropper?.activeId === `colour-pick:${p.id}`
        return (
          <div key={p.id} className="colour-pick">
            <div className="colour-pick-head">
              <button
                className={`colour-pick-swatch${again ? ' on' : ''}`}
                style={{ background: toCss(p.colour) }}
                title={again ? 'Click the colour on the photo (Esc stops)' : 'Pick this colour again from the photo'}
                aria-label={`Colour ${i + 1}: pick it again`}
                onClick={() => pickAgain(p)}
              />
              {keepOnly ? (
                <span className="colour-pick-what">Kept in colour</span>
              ) : (
                <span className="segmented" role="radiogroup" aria-label={`What colour ${i + 1} does`}>
                  {PICK_ACTIONS.map((a) => (
                    <button key={a.id} role="radio" aria-checked={p.action === a.id} className={p.action === a.id ? 'on' : ''} title={a.hint} onClick={() => change(p.id, { action: a.id })}>
                      {a.label}
                    </button>
                  ))}
                </span>
              )}
              <button className="icon" title="Remove this colour" aria-label={`Remove colour ${i + 1}`} onClick={() => setPicks(now.current.filter((x) => x.id !== p.id))}>
                <CloseIcon />
              </button>
            </div>
            {p.action === 'change' && (
              <ColourField
                label="Becomes"
                title="The colour it turns into; its light and shade are kept"
                value={{ source: 'manual', colour: p.to }}
                palette={palette}
                photoSources={false}
                onChange={(c) => change(p.id, { to: c.colour as Rgb })}
              />
            )}
            <Slider
              label="Range"
              title="Only this colour, or the colours near it too"
              value={p.range}
              def={0.45}
              min={0}
              max={1}
              step={0.01}
              format={percent}
              onChange={(range) => change(p.id, { range })}
            />
            {again && <EditBox at={`dropper:colour-pick:${p.id}`} />}
            <Slider label="Strength" value={p.amount} def={1} min={0} max={1} step={0.01} format={percent} onChange={(amount) => change(p.id, { amount })} />
          </div>
        )
      })}
      <button
        className={`colour-pick-add${adding ? ' on' : ''}`}
        disabled={!dropper || (all.length >= MAX_PICKS && !adding)}
        title={
          all.length >= MAX_PICKS
            ? `Up to ${MAX_PICKS} colours, kept, changed and greyed together`
            : keepOnly
              ? 'Click a colour on the original photo: it stays in colour while the rest goes black and white'
              : 'Click a colour on the original photo, then choose what it does'
        }
        onClick={pickNew}
      >
        {adding ? 'Click a colour on the photo…' : keepOnly ? (picks.length ? 'Keep another colour' : 'Keep a colour') : picks.length ? 'Pick another colour' : 'Pick a colour'}
      </button>
      {adding && <EditBox at={`dropper:${NEW}`} />}
    </div>
  )
}
