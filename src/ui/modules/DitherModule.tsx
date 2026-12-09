import type { Dispatch, SetStateAction } from 'react'
import { EditBox } from '../EditBox'
import type { BlendParams, EffectParams } from '../../engine/types'
import { ItemList } from '../ItemList'
import { Disclosure, Module, Slider, ToneGauge, toneTrack } from '../controls'
import type { LoadedImage } from '../loadedImage'
import { FACTORY } from '../moduleCatalog'
import { DITHER_MODES, ditherMode, oldRandomPixels, spreadRange, withDitherMode, type DitherMode } from '../../engine/ditherMode'

/** Each mode's look, small: the dots it makes across a band's edge. */
function DitherGlyph({ mode }: { mode: DitherMode }) {
  // 6 × 4 cells of 3 px: which are dark, left (dark) to right (light).
  const on: Record<DitherMode, string> = {
    stipple: '110100' + '101010' + '110001' + '100100',
    clumps: '110010' + '111000' + '100011' + '110010',
    ordered: '110100' + '111010' + '110100' + '111010',
    lines: '101010' + '000000' + '101010' + '111111',
    pixel: '',
  }
  if (mode === 'pixel')
    return (
      <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden="true">
        <rect x="1" y="0" width="6" height="6" fill="currentColor" />
        <rect x="7" y="6" width="6" height="6" fill="currentColor" />
        <rect x="1" y="6" width="6" height="6" fill="currentColor" opacity="0.35" />
        <rect x="13" y="0" width="6" height="6" fill="currentColor" opacity="0.35" />
      </svg>
    )
  return (
    <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden="true">
      {[...on[mode]].map((c, i) => (c === '1' ? <rect key={i} x={1 + (i % 6) * 3} y={Math.floor(i / 6) * 3} width={mode === 'clumps' ? 3 : 2} height={mode === 'clumps' ? 3 : 2} rx={mode === 'clumps' ? 1 : 0} fill="currentColor" /> : null))}
    </svg>
  )
}

interface Props {
  blend: BlendParams
  setEffects: (patch: Partial<EffectParams>) => void
  setEditingGuides: Dispatch<SetStateAction<boolean>>
  editingGuides: boolean
  image: LoadedImage | null
  setEditingBands: Dispatch<SetStateAction<boolean>>
  setEditingLeaks: Dispatch<SetStateAction<boolean>>
  guideSign: 1 | -1
  setGuideSign: Dispatch<SetStateAction<1 | -1>>
  selectedGuide: number | null
  setSelectedGuide: Dispatch<SetStateAction<number | null>>
  editingBands: boolean
  /** Palette's Set up in Dither: the Between row lit (a new number each time). */
  flashBetween?: number
}

/** Dither: the photo in brightness bands (or Palette's colours), stippled or ordered, with guides and a band shape that steer them. */
export function DitherModule({ blend, setEffects, setEditingGuides, editingGuides, image, setEditingBands, setEditingLeaks, guideSign, setGuideSign, selectedGuide, setSelectedGuide, editingBands, flashBetween = 0 }: Props) {
  const dither = blend.effects.dither
  // Dithering between Palette's colours in place of steps of brightness; it waits on Palette.
  const toPalette = dither.colours === 'palette'
  const paletteOn = !!blend.effects.palette?.enabled && blend.effects.palette.amount > 0
  const mode = ditherMode(dither)
  return (
    <Module
      id="dither"
      title="Dither"
      summary={dither.amount > 0 ? `${DITHER_MODES.find((m) => m.id === mode)!.name}${mode === 'pixel' ? ` ${dither.pixel} px` : ''} · ${toPalette ? (paletteOn ? 'palette colours' : 'waits on Palette') : `${dither.steps} steps`}` : 'None'}
    >
      <Slider
        label="Amount"
        value={blend.effects.dither.amount} def={FACTORY.effects.dither.amount}
        min={0}
        max={1}
        step={0.01}
        onChange={(amount) => setEffects({ dither: { ...blend.effects.dither, amount } })}
      />
      <div key={`between-${flashBetween}`} className={`field valued${flashBetween ? ' found' : ''}`}>
        <span title="What its dots mix between: steps of the picture's brightness, or the Palette module's colours">Between</span>
        <div className="segmented" role="radiogroup" aria-label="Dither between">
          <button role="radio" aria-checked={!toPalette} className={!toPalette ? 'on' : ''} title="Steps of brightness, set by Steps" onClick={() => setEffects({ dither: { ...dither, colours: 'tones' } })}>
            Tones
          </button>
          <button
            role="radio"
            aria-checked={toPalette}
            className={`${toPalette ? 'on' : ''}${paletteOn ? '' : ' is-idle'}`}
            title={paletteOn ? "Dots of two of the Palette module's colours where the picture falls between them" : 'Waits on Palette: switch the Palette module on'}
            onClick={() => setEffects({ dither: { ...dither, colours: 'palette' } })}
          >
            Palette colours
          </button>
        </div>
      </div>
      <Slider
        idle={toPalette && "Palette's colours are the steps"}
        label="Steps"
        title="How many brightness bands. Fewer steps, bigger bands."
        value={blend.effects.dither.steps} def={FACTORY.effects.dither.steps}
        min={2}
        max={24}
        step={1}
        format={String}
        onChange={(steps) => setEffects({ dither: { ...blend.effects.dither, steps } })}
      />
      {/* The look first: five modes, as Streaks' kinds are. */}
      <div className="segmented streak-kinds dither-modes" role="radiogroup" aria-label="Kind of dither">
        {DITHER_MODES.map((m) => (
          <button key={m.id} role="radio" aria-checked={mode === m.id} className={mode === m.id ? 'on' : ''} title={m.title} onClick={() => setEffects({ dither: withDitherMode(dither, m.id) })}>
            <DitherGlyph mode={m.id} />
            <span>{m.name}</span>
          </button>
        ))}
      </div>
      {mode === 'pixel' && oldRandomPixels(dither) && (
        <p className="muted module-note" title="Random square dots, as an edit made before the modes had them. Pick Pixel to make them ordered">
          Random dots, an older edit
        </p>
      )}
      {mode === 'pixel' && (
        <Slider
          label="Pixel size"
          title="Size of each dot. 2–4 px survives a phone screen and Instagram and reads as pixel art."
          value={dither.pixel} def={4}
          min={2}
          max={16}
          step={1}
          format={(v) => `${v} px`}
          onChange={(pixel) => setEffects({ dither: { ...dither, pixel } })}
        />
      )}
      {mode === 'clumps' && (
        <Slider
          label="Clumps"
          title="How large the clumps are, in fine dots"
          value={dither.clumps ?? 1}
          def={2.5}
          min={1.2}
          max={4}
          step={0.1}
          format={(v) => `${v.toFixed(1)}×`}
          onChange={(clumps) => setEffects({ dither: { ...dither, clumps } })}
        />
      )}
      {mode === 'pixel' && (
        <label className="check-row" title="Each dot one solid colour, read from the photo in blocks the dots' size, so no dot is split. Off, the photo shows through each dot.">
          {/* On, it starts keeping the photo's detail (Keep detail) unless that was set already. */}
          <input
            type="checkbox"
            checked={!!dither.blocks}
            onChange={(e) => setEffects({ dither: { ...dither, blocks: e.target.checked, ...(e.target.checked && !dither.keepLines ? { keepLines: 0.6 } : {}) } })}
          />
          Whole blocks
        </label>
      )}
      {mode === 'pixel' && (
        <label className="check-row" title="The pattern only where it blends two colours, and never into black; thin strips and areas that only just reach a colour stay solid. Off, it goes everywhere.">
          <input type="checkbox" checked={!!dither.blendOnly} onChange={(e) => setEffects({ dither: { ...dither, blendOnly: e.target.checked } })} />
          Only where it blends
        </label>
      )}
      {mode === 'pixel' && dither.blocks && (
        <Slider
          label="Keep detail"
          title="Blocks only where the photo is smooth, which is where the dither's pattern shows (sky, walls); a block with detail in it (an edge, leaves, a window) keeps its own pixels. Higher keeps more of the photo's detail; Off makes everything blocks."
          value={dither.keepLines ?? 0}
          def={0}
          min={0}
          max={1}
          step={0.01}
          format={(v) => (v <= 0 ? 'Off' : `${Math.round(v * 100)}%`)}
          onChange={(keepLines) => setEffects({ dither: { ...dither, keepLines } })}
        />
      )}
      {(mode === 'stipple' || mode === 'clumps') && (
        <label className="check-row" title="The dots taken from the grain, at its size, so changing the grain changes them too. Edits made before 26 Nov 2026 have it on.">
          <input type="checkbox" checked={!!dither.followGrain} onChange={(e) => setEffects({ dither: { ...dither, followGrain: e.target.checked } })} />
          Dots from the grain
        </label>
      )}
      <Disclosure id="dither-more" title="Fine-tune">
        <Slider
        label="Spread"
        title={mode === 'lines' ? 'How many tones the lines mix: more, a busier crosshatch' : 'How wide the dotted edge between two bands is'}
        value={blend.effects.dither.spread} def={mode === 'lines' ? 2 : mode === 'ordered' ? 0.6 : FACTORY.effects.dither.spread}
        min={spreadRange(mode)[0]}
        max={spreadRange(mode)[1]}
        step={0.01}
        onChange={(spread) => setEffects({ dither: { ...blend.effects.dither, spread } })}
      />
        <Slider
        label="Transitions only"
        title="Keep the pattern to where colours change. Over an area sitting flat between two bands the pattern is a uniform checker; this turns those into solid bands and leaves the pattern on the transitions."
        value={blend.effects.dither.transitionsOnly} def={FACTORY.effects.dither.transitionsOnly}
        min={0}
        max={1}
        step={0.01}
        onChange={(transitionsOnly) =>
          setEffects({ dither: { ...blend.effects.dither, transitionsOnly } })
        }
      />
        <Slider
        label="Spare pop colour"
        title="Leave the standout colour (Colour → Pop) smooth, so a subject like a red chair keeps its shading instead of breaking into bands"
        value={blend.effects.dither.sparePop} def={FACTORY.effects.dither.sparePop}
        min={0}
        max={1}
        step={0.01}
        onChange={(sparePop) => setEffects({ dither: { ...blend.effects.dither, sparePop } })}
      />
        <ToneGauge range={{ lo: blend.effects.dither.toneLo, hi: blend.effects.dither.toneHi, soft: 0.06, label: 'Dithered' }} />
        <Slider
        track={toneTrack(0, 1)}
        label="Darkest"
        title="Only dither tones at least this bright"
        touches={(lo) => ({ lo, hi: blend.effects.dither.toneHi, soft: 0.06, label: 'Dithered' })}
        value={blend.effects.dither.toneLo} def={FACTORY.effects.dither.toneLo}
        min={0}
        max={1}
        step={0.01}
        onChange={(toneLo) =>
          setEffects({
            dither: { ...blend.effects.dither, toneLo: Math.min(toneLo, blend.effects.dither.toneHi) },
          })
        }
      />
        <Slider
        track={toneTrack(0, 1)}
        label="Brightest"
        title="Only dither tones at most this bright"
        touches={(hi) => ({ lo: blend.effects.dither.toneLo, hi, soft: 0.06, label: 'Dithered' })}
        value={blend.effects.dither.toneHi} def={FACTORY.effects.dither.toneHi}
        min={0}
        max={1}
        step={0.01}
        onChange={(toneHi) =>
          setEffects({
            dither: { ...blend.effects.dither, toneHi: Math.max(toneHi, blend.effects.dither.toneLo) },
          })
        }
      />
      </Disclosure>
      <Disclosure
        id="band-guides"
        title="Band guides"
        summary={blend.effects.dither.guides.length ? `${blend.effects.dither.guides.length}` : 'No guides yet'}
        // On with a guide to use, or while the first is being placed (switching it on with none starts that).
        enabled={blend.effects.dither.guidesOn && (blend.effects.dither.guides.length > 0 || editingGuides)}
        onToggle={() => {
          const on = !(blend.effects.dither.guidesOn && (blend.effects.dither.guides.length > 0 || editingGuides))
          setEffects({ dither: { ...blend.effects.dither, guidesOn: on } })
          // On with none yet: straight to placing the first. Off: placing stops.
          if (!on) setEditingGuides(false)
          else if (!blend.effects.dither.guides.length && image) {
            setEditingGuides(true)
            setEditingBands(false)
          }
        }}
      >
        <div className="row">
          <button
            className={editingGuides ? 'on' : ''}
            disabled={!image}
            title="Steer the picture's own bands: click the photo to add a guide, drag it to move, drag its ring to resize"
            onClick={() => {
              setEditingGuides(!editingGuides)
              setEditingBands(false)
              setEditingLeaks(false)
            }}
          >
            Guide bands on photo
          </button>
        </div>
        <EditBox at="dither/guides" />
        {editingGuides && (
          <div className="field valued">
            <span>Click adds</span>
            <div className="segmented">
              <button
                className={guideSign === 1 ? 'on' : ''}
                title="Bands treat the area as brighter: rings move toward it"
                onClick={() => setGuideSign(1)}
              >
                Lift
              </button>
              <button
                className={guideSign === -1 ? 'on' : ''}
                title="Bands treat the area as darker: rings move away"
                onClick={() => setGuideSign(-1)}
              >
                Lower
              </button>
            </div>
          </div>
        )}
        <ItemList
          open={selectedGuide}
          onOpen={(i) => {
            setSelectedGuide(i)
            if (i === null) setEditingGuides(false)
          }}
          items={blend.effects.dither.guides.map((g, i) => ({
            key: String(i),
            name: `${g.strength >= 0 ? 'Lift' : 'Lower'} ${i + 1}`,
            label: `guide ${i + 1}`,
            editing: editingGuides && selectedGuide === i,
            onEdit: () => {
              const on = !(editingGuides && selectedGuide === i)
              setSelectedGuide(i)
              setEditingGuides(on && !!image)
            },
            onDuplicate: () => {
              const guides = blend.effects.dither.guides
              setEffects({ dither: { ...blend.effects.dither, guides: [...guides.slice(0, i + 1), structuredClone(guides[i]), ...guides.slice(i + 1)] } })
              setSelectedGuide(i + 1)
            },
            onRemove: () => {
              setEffects({ dither: { ...blend.effects.dither, guides: blend.effects.dither.guides.filter((_, j) => j !== i) } })
              setSelectedGuide(null)
            },
          }))}
        >
          {selectedGuide !== null && blend.effects.dither.guides[selectedGuide] && (
          <>
            <Slider
              label="Strength"
              title="Positive lifts, negative lowers"
              value={blend.effects.dither.guides[selectedGuide].strength}
              min={-1}
              max={1}
              step={0.01}
              format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`}
              onChange={(strength) =>
                setEffects({
                  dither: {
                    ...blend.effects.dither,
                    guides: blend.effects.dither.guides.map((g, i) =>
                      i === selectedGuide ? { ...g, strength } : g,
                    ),
                  },
                })
              }
            />
          </>
          )}
        </ItemList>
      </Disclosure>
      <Disclosure
        id="geometric-bands"
        title="Band shape"
        enabled={blend.effects.dither.follow > 0}
        onToggle={() => {
          const on = blend.effects.dither.follow > 0
          setEffects({ dither: { ...blend.effects.dither, follow: on ? 0 : 1 } })
          if (on) setEditingBands(false)
        }}
        summary={
          blend.effects.dither.follow > 0
            ? blend.effects.dither.shape === 'oval'
              ? 'Oval'
              : 'Line'
            : 'Off'
        }
      >
        <Slider
          label="Band by"
          title="0: the bands follow brightness and ring round bright areas. 100: they run straight along the line you set on the photo."
          value={blend.effects.dither.follow} def={FACTORY.effects.dither.follow}
          min={0}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}`}
          onChange={(follow) => setEffects({ dither: { ...blend.effects.dither, follow } })}
        />
        <div className="field valued">
          <span>Shape</span>
          <div className="segmented">
            <button
              className={blend.effects.dither.shape === 'line' ? 'on' : ''}
              title="Straight bands stepping from the start handle to the end"
              onClick={() => setEffects({ dither: { ...blend.effects.dither, shape: 'line' } })}
            >
              Line
            </button>
            <button
              className={blend.effects.dither.shape === 'oval' ? 'on' : ''}
              title="Rings centred on the start handle, reaching the end handle"
              onClick={() => setEffects({ dither: { ...blend.effects.dither, shape: 'oval' } })}
            >
              Oval
            </button>
          </div>
        </div>
        {blend.effects.dither.shape === 'oval' && (
          <Slider
            label="Stretch"
            title="How wide the rings are across, relative to how far they reach"
            value={blend.effects.dither.stretch} def={FACTORY.effects.dither.stretch}
            min={0.2}
            max={5}
            step={0.05}
            format={(v) => `${v.toFixed(1)}×`}
            onChange={(stretch) => setEffects({ dither: { ...blend.effects.dither, stretch } })}
          />
        )}
        <button
          className={editingBands ? 'on' : ''}
          disabled={!image}
          title="Drag the start handle where the banding begins and the end handle where it stops"
          onClick={() => {
            const next = !editingBands
            setEditingBands(next)
            setEditingGuides(false)
            if (next) {
              setEditingLeaks(false)
              // Setting a line only means something when the bands follow it.
              if (blend.effects.dither.follow < 0.5 || blend.effects.dither.amount <= 0)
                setEffects({
                  dither: {
                    ...blend.effects.dither,
                    follow: Math.max(blend.effects.dither.follow, 1),
                    amount: blend.effects.dither.amount || 0.5,
                  },
                })
            }
          }}
        >
          Set bands on photo
        </button>
        <EditBox at="dither/bands" />
      </Disclosure>
    </Module>
  )
}
