import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Palette } from '../../engine/palette'
import { FIXED_PALETTES, STARTING_OWN, paletteLuma } from '../../engine/pixelPalettes'
import { DEFAULT_PALETTE, FIXED_PALETTE_IDS, MAX_PALETTE, type BlendParams, type EffectParams, type FixedPaletteId, type PaletteKind, type PaletteParams, type Rgb } from '../../engine/types'
import { ColourField, toCss } from '../ColourField'
import { useDragOrder } from '../useDragOrder'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'

interface Props {
  blend: BlendParams
  palette: Palette
  setEffects: (patch: Partial<EffectParams>) => void
  setPreviewBlend: Dispatch<SetStateAction<BlendParams | null>>
  /** The photo's own colours as the picture is now (as the engine finds them), k of them; null without a photo. */
  photoColours: (k: number) => Promise<Rgb[] | null>
  /** Dither set to blend between these colours, and shown: one step, seen happening (Blend's Set up in Dither). */
  onBlendByDither: () => void
}

/** A palette's colours as hard stripes, darkest first: a few colours, not a gradient. */
function stripes(colours: Rgb[]): string {
  const sorted = [...colours].sort((a, b) => paletteLuma(a) - paletteLuma(b))
  const w = 100 / sorted.length
  return `linear-gradient(90deg, ${sorted.map((c, i) => `${toCss(c)} ${(i * w).toFixed(2)}% ${((i + 1) * w).toFixed(2)}%`).join(', ')})`
}

/** The photo's own, shown as a ramp from its palette (the real colours are worked out on the picture as edited). */
const photoRamp = (p: Palette): Rgb[] => [p.shadow, p.accent, p.vivid, p.light]


const TILES: { kind: PaletteKind; label: string; hint: string }[] = [
  { kind: 'photo', label: 'From photo', hint: "The photo's own colours, as edited, limited to a few" },
  { kind: 'own', label: 'Your own', hint: 'Colours you set, 2 to 16' },
  ...FIXED_PALETTE_IDS.map((kind) => ({ kind, label: FIXED_PALETTES[kind].label, hint: FIXED_PALETTES[kind].hint })),
]

/** A palette's name, as its tile has it. */
const nameOf = (kind: PaletteKind | 'photo'): string => (kind === 'photo' ? 'From photo' : kind === 'own' ? 'Your own' : FIXED_PALETTES[kind].label)

/**
 * Palette: the picture in a few colours. Every palette starts from a tile
 * and every colour of it can be changed: changed, it is an edited copy
 * ("Dusk, edited"), with a way back to the palette it came from.
 */
export function PaletteModule({ blend, palette, setEffects, setPreviewBlend, photoColours, onBlendByDither }: Props) {
  const p = blend.effects.palette ?? DEFAULT_PALETTE
  const set = (patch: Partial<PaletteParams>) => setEffects({ palette: { ...p, ...patch } })
  const own = p.own && p.own.length >= 2 ? p.own : STARTING_OWN
  // Dither blends between the palette's colours (its Between: Palette colours).
  const ditherOn = blend.effects.dither.enabled && blend.effects.dither.amount > 0 && blend.effects.dither.colours === 'palette'
  const tileColours = (kind: PaletteKind): Rgb[] => (kind === 'photo' ? photoRamp(palette) : kind === 'own' ? own : FIXED_PALETTES[kind].colours)
  // The photo's colours as the engine finds them, for editing them: asked for while From photo is chosen.
  const [fromPhoto, setFromPhoto] = useState<Rgb[] | null>(null)
  const asking = useRef(0)
  useEffect(() => {
    if (p.kind !== 'photo') return
    const n = ++asking.current
    const t = setTimeout(() => void photoColours(p.colours).then((c) => n === asking.current && setFromPhoto(c)), 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.kind, p.colours, blend])
  /** The colours shown to edit: the palette chosen, as it is now. */
  const colours: Rgb[] | null = p.kind === 'own' ? own : p.kind === 'photo' ? fromPhoto : FIXED_PALETTES[p.kind].colours
  const edited = p.kind === 'own' && !!p.from
  const label = edited ? `${nameOf(p.from!)}, edited` : nameOf(p.kind)
  /** A change to the colours: the palette chosen becomes an edited copy of itself (one of your own stays yours). */
  const change = (next: Rgb[]) => set({ kind: 'own', own: next, ...(p.kind === 'own' ? (p.from ? { from: p.from } : {}) : { from: p.kind as 'photo' | FixedPaletteId }) })
  const [chosen, setChosen] = useState(0)
  const at = colours ? Math.min(chosen, colours.length - 1) : 0
  const rowRef = useRef<HTMLDivElement>(null)
  const { dragging, startAt, dragClass } = useDragOrder(rowRef, 'x', colours && colours.length > 1 ? (from, to) => {
    const next = [...colours]
    const [c] = next.splice(from, 1)
    next.splice(to > from ? to - 1 : to, 0, c)
    change(next)
    setChosen(to > from ? to - 1 : to)
  } : null)
  return (
    <Module id="palette" title="Palette" summary={p.amount > 0 ? label : 'None'}>
      <div className="palette-grid compact" onPointerLeave={() => setPreviewBlend(null)}>
        {TILES.map((t) => {
          // An edited copy shows on the tile it came from.
          const on = edited ? p.from === t.kind : p.kind === t.kind
          return (
            <div key={t.kind} className={`palette-card${on ? ' on' : ''}`}>
              <button
                className="palette-pick"
                title={`${t.hint}. Point to preview.`}
                onPointerEnter={() => !on && setPreviewBlend({ ...blend, effects: { ...blend.effects, palette: { ...p, enabled: true, kind: t.kind } } })}
                onClick={() => {
                  setPreviewBlend(null)
                  const { from: _from, ...rest } = p
                  void _from
                  setEffects({ palette: { ...rest, kind: t.kind, ...(t.kind === 'own' && !p.own ? { own: STARTING_OWN.map((c) => [...c] as Rgb) } : {}) } })
                }}
              >
                <span className="palette-ramp" style={{ background: stripes(tileColours(t.kind)) }} />
                <span className="palette-name">{t.label}</span>
              </button>
            </div>
          )
        })}
      </div>
      {p.kind === 'photo' && (
        <Slider
          label="Colours"
          title="How many colours are taken from the photo as edited"
          value={p.colours}
          def={FACTORY.effects.palette.colours}
          min={2}
          max={16}
          step={1}
          format={String}
          onChange={(colours) => set({ colours })}
        />
      )}
      <div className="palette-own">
        <div className="palette-own-head">
          <span title="The palette's colours: change any of them, drag to reorder">{label}</span>
          {edited && (
            <button className="link" title={`Back to ${nameOf(p.from!)} as it was`} onClick={() => setEffects({ palette: { ...p, kind: p.from!, own: undefined, from: undefined } })}>
              Reset to {nameOf(p.from!)}
            </button>
          )}
        </div>
        {colours ? (
          <>
            <div className={`palette-own-row${dragging ? ' reordering' : ''}`} ref={rowRef}>
              {colours.map((c, i) => (
                <button
                  key={i}
                  data-drag
                  className={`palette-swatch${i === at ? ' on' : ''}${dragClass(i, colours.length)}`}
                  style={{ background: toCss(c) }}
                  aria-label={`Colour ${i + 1}`}
                  title={`Colour ${i + 1}: click to change it, drag to move it`}
                  onPointerDown={startAt(i)}
                  onClick={() => setChosen(i)}
                />
              ))}
            </div>
            <ColourField
              label={`Colour ${at + 1}`}
              value={{ source: 'manual', colour: colours[at] }}
              palette={palette}
              onChange={(v) => change(colours.map((c, k) => (k === at ? (v.source === 'manual' ? v.colour : palette[v.source]) : c)))}
              sampleWithout={(b) => ({ ...b, effects: { ...b.effects, palette: { ...(b.effects.palette ?? DEFAULT_PALETTE), amount: 0 } } })}
            />
            <div className="segmented">
              <button disabled={colours.length >= MAX_PALETTE} title="Another colour, after the one chosen" onClick={() => {
                const next = at < colours.length - 1 ? colours[at + 1] : colours[at - 1] ?? colours[at]
                change([...colours.slice(0, at + 1), colours[at].map((v, k) => (v + next[k]) / 2) as Rgb, ...colours.slice(at + 1)])
                setChosen(at + 1)
              }}>
                Add colour
              </button>
              <button disabled={colours.length <= 2} title="Take off the colour chosen" onClick={() => change(colours.filter((_, k) => k !== at))}>
                Remove
              </button>
            </div>
          </>
        ) : (
          <p className="muted module-note">{p.kind === 'photo' ? 'Reading the photo…' : ''}</p>
        )}
      </div>
      <div className="field valued">
        <span title="How each part of the picture takes its colour">Match</span>
        <div className="segmented" role="radiogroup" aria-label="Match">
          {(
            [
              ['nearest', 'Nearest colour', 'Each part takes the palette colour closest to its own'],
              ['brightness', 'By brightness', 'The palette darkest to lightest over the tones, so any palette covers the whole photo'],
            ] as const
          ).map(([id, text, hint]) => (
            <button key={id} role="radio" aria-checked={p.match === id} className={p.match === id ? 'on' : ''} title={hint} onClick={() => set({ match: id })}>
              {text}
            </button>
          ))}
        </div>
      </div>
      <Slider
        label="Strength"
        title="How fully the palette replaces the photo's colour"
        value={p.amount}
        def={FACTORY.effects.palette.amount}
        min={0}
        max={1}
        step={0.01}
        onChange={(amount) => set({ amount })}
      />
      {p.legacyDither !== undefined && (
        <Slider
          label="Blend dither"
          title="This edit's checker between palette colours, from before Dither could blend them. Dither, Between: Palette colours, does it now"
          value={p.legacyDither}
          def={0}
          min={0}
          max={1}
          step={0.01}
          onChange={(legacyDither) => set({ legacyDither })}
        />
      )}
      {/* Dither's setting, shown here and set there: one module doesn't change another's out of sight. */}
      <div className="field valued">
        <span title="Dots that mix two of these colours where the picture falls between them, made by the Dither module">Blend</span>
        <div className="palette-blend">
          <span className={ditherOn ? '' : 'muted'}>{ditherOn ? 'By Dither' : 'Off'}</span>
          {!ditherOn && (
            <button title="Opens Dither with Between: Palette colours set, so its dots mix these colours" onClick={onBlendByDither}>
              Set up in Dither
            </button>
          )}
        </div>
      </div>
    </Module>
  )
}
