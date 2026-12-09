import type { Dispatch, SetStateAction } from 'react'
import type { Palette } from '../../engine/palette'
import { FIXED_PALETTES, STARTING_OWN, paletteLuma } from '../../engine/pixelPalettes'
import { DEFAULT_PALETTE, FIXED_PALETTE_IDS, MAX_PALETTE, type BlendParams, type EffectParams, type PaletteKind, type PaletteParams, type Rgb } from '../../engine/types'
import { toCss } from '../ColourField'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'

interface Props {
  blend: BlendParams
  palette: Palette
  setEffects: (patch: Partial<EffectParams>) => void
  setPreviewBlend: Dispatch<SetStateAction<BlendParams | null>>
}

/** A palette's colours as hard stripes, darkest first: a few colours, not a gradient. */
function stripes(colours: Rgb[]): string {
  const sorted = [...colours].sort((a, b) => paletteLuma(a) - paletteLuma(b))
  const w = 100 / sorted.length
  return `linear-gradient(90deg, ${sorted.map((c, i) => `${toCss(c)} ${(i * w).toFixed(2)}% ${((i + 1) * w).toFixed(2)}%`).join(', ')})`
}

/** The photo's own, shown as a ramp from its palette (the real colours are worked out on the picture as edited). */
const photoRamp = (p: Palette): Rgb[] => [p.shadow, p.accent, p.vivid, p.light]

const toHex = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`
const fromHex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb

const TILES: { kind: PaletteKind; label: string; hint: string }[] = [
  { kind: 'photo', label: 'From photo', hint: "The photo's own colours, as edited, limited to a few" },
  { kind: 'own', label: 'Your own', hint: 'Colours you set, 2 to 16' },
  ...FIXED_PALETTE_IDS.map((kind) => ({ kind, label: FIXED_PALETTES[kind].label, hint: FIXED_PALETTES[kind].hint })),
]

/** Palette: the picture in a few colours, from a palette, the photo's own or your own. */
export function PaletteModule({ blend, palette, setEffects, setPreviewBlend }: Props) {
  const p = blend.effects.palette ?? DEFAULT_PALETTE
  const set = (patch: Partial<PaletteParams>) => setEffects({ palette: { ...p, ...patch } })
  const own = p.own && p.own.length >= 2 ? p.own : STARTING_OWN
  // Dither blends between the palette's colours (its Colours: Palette).
  const ditherOn = blend.effects.dither.enabled && blend.effects.dither.amount > 0 && blend.effects.dither.colours === 'palette'
  const tileColours = (kind: PaletteKind): Rgb[] => (kind === 'photo' ? photoRamp(palette) : kind === 'own' ? own : FIXED_PALETTES[kind].colours)
  const label = p.kind === 'photo' ? 'From photo' : p.kind === 'own' ? 'Your own' : FIXED_PALETTES[p.kind].label
  return (
    <Module id="palette" title="Palette" summary={p.amount > 0 ? label : 'None'}>
      <div className="palette-grid compact" onPointerLeave={() => setPreviewBlend(null)}>
        {TILES.map((t) => (
          <div key={t.kind} className={`palette-card${p.kind === t.kind ? ' on' : ''}`}>
            <button
              className="palette-pick"
              title={`${t.hint}. Point to preview.`}
              onPointerEnter={() => p.kind !== t.kind && setPreviewBlend({ ...blend, effects: { ...blend.effects, palette: { ...p, enabled: true, kind: t.kind } } })}
              onClick={() => {
                setPreviewBlend(null)
                set({ kind: t.kind, ...(t.kind === 'own' && !p.own ? { own: STARTING_OWN.map((c) => [...c] as Rgb) } : {}) })
              }}
            >
              <span className="palette-ramp" style={{ background: stripes(tileColours(t.kind)) }} />
              <span className="palette-name">{t.label}</span>
            </button>
          </div>
        ))}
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
      {p.kind === 'own' && (
        <div className="palette-own">
          <div className="palette-own-row">
            {own.map((c, i) => (
              <input
                key={i}
                type="color"
                aria-label={`Colour ${i + 1}`}
                title={`Colour ${i + 1}: click to change`}
                value={toHex(c)}
                onChange={(e) => set({ own: own.map((o, k) => (k === i ? fromHex(e.target.value) : o)) })}
              />
            ))}
          </div>
          <div className="segmented">
            <button disabled={own.length >= MAX_PALETTE} title="Another colour, between the last two" onClick={() => set({ own: [...own, own[own.length - 1].map((v, k) => (v + own[own.length - 2][k]) / 2) as Rgb] })}>
              Add colour
            </button>
            <button disabled={own.length <= 2} title="Take off the last colour" onClick={() => set({ own: own.slice(0, -1) })}>
              Remove last
            </button>
          </div>
        </div>
      )}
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
          title="This edit's checker between palette colours, from before Dither could blend them. Dither, Colours: Palette, does it now"
          value={p.legacyDither}
          def={0}
          min={0}
          max={1}
          step={0.01}
          onChange={(legacyDither) => set({ legacyDither })}
        />
      )}
      {!ditherOn && (
        <div className="segmented">
          <button
            title="Switch Dither on with Colours: Palette, so the in-betweens become dots of two palette colours"
            onClick={() =>
              setEffects({
                palette: { ...p, enabled: true },
                dither: { ...blend.effects.dither, enabled: true, colours: 'palette', amount: blend.effects.dither.amount > 0 ? blend.effects.dither.amount : 1 },
              })
            }
          >
            Dither between its colours
          </button>
        </div>
      )}
    </Module>
  )
}
