import { keyWords } from '../../platform/os'
import { EditBox } from '../EditBox'
import { AngleDial } from '../AngleDial'
import { type BlendParams, DEFAULT_GLASS_PANEL, type EffectParams, glassOn, type GlassParams, MAX_MASKS } from '../../engine/types'
import { Disclosure, Module, ModuleActions, Slider } from '../controls'
import type { LoadedImage } from '../loadedImage'
import { PickPanel, type NewMaskTarget } from '../maskKinds'
import type { MaskPick } from '../controls'
import { FACTORY_GLASS } from '../moduleCatalog'

interface Props {
  glass: GlassParams
  blend: BlendParams
  setEffects: (patch: Partial<EffectParams>) => void
  maskDrawing: boolean
  newTarget: NewMaskTarget | null
  image: LoadedImage | null
  drawMask: (target: NewMaskTarget | null) => void
  /** The pane is being moved on the photo (GlassOverlay). */
  editingPane: boolean
  onEditPane: () => void
  /** A subject standing in front of the glass: selected, it is left out of the glass's area. */
  front: { making: boolean; start: () => void; pick: MaskPick | null }
}

/** Glass: a pane of reeded glass standing in the scene, or a sheet of it over the whole photo. */
export function GlassModule({ glass, blend, setEffects, maskDrawing, newTarget, image, drawMask, editingPane, onEditPane, front }: Props) {
  const pane = !!glass.panel
  return (
    <Module
      id="glass"
      title="Glass"
    >
      <div className="field valued">
        <span title="A pane standing in front of part of the scene, or a sheet over all of it">Glass</span>
        <div className="segmented">
          <button
            className={pane ? 'on' : ''}
            title="A pane standing in front of part of the scene: drag it and its edges on the photo"
            onClick={() => setEffects({ glass: { ...glass, enabled: true, panel: glass.panel ?? DEFAULT_GLASS_PANEL } })}
          >
            Pane
          </button>
          <button
            className={!pane ? 'on' : ''}
            title="A sheet over the whole photo"
            onClick={() => {
              const { panel: _, ...rest } = glass
              setEffects({ glass: { ...rest, enabled: true } })
            }}
          >
            Whole photo
          </button>
        </div>
      </div>
      <div className="field valued">
        <span>Type</span>
        <div className="segmented">
          {(
            [
              ['reeded', 'Reeded', 'Ribs of half-cylinders: each squeezes and flips a strip of what is behind'],
              ['facets', 'Facets', 'Flat-cut strips, each shifting what is behind by its own amount'],
              ['ripple', 'Ripple', 'Poured glass: a soft wave'],
            ] as const
          ).map(([kind, label, hint]) => (
            <button
              key={kind}
              title={hint}
              className={glass.kind === kind ? 'on' : ''}
              onClick={() => setEffects({ glass: { ...glass, enabled: true, kind, amount: glassOn(glass) || glass.amount > 0 ? glass.amount : 0.5 } })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Slider
        label="Amount"
        title="How strongly the glass bends what is behind it"
        value={glass.amount} def={FACTORY_GLASS.amount}
        min={0}
        max={1}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(amount) => setEffects({ glass: { ...glass, enabled: true, amount } })}
      />
      {glassOn(glass) && (
        <>
          <Slider
            label={glass.kind === 'ripple' ? 'Wave size' : 'Rib width'}
            title="How wide each rib (or wave) is"
            value={glass.width} def={FACTORY_GLASS.width}
            min={0.006}
            max={0.25}
            step={0.001}
            format={(v) => `${(v * 100).toFixed(1)}%`}
            onChange={(width) => setEffects({ glass: { ...glass, width } })}
          />
          <AngleDial
            look="axis"
            label="Angle"
            title="The way the ribs run: 0° upright, 90° level"
            value={glass.angle}
            def={FACTORY_GLASS.angle}
            min={-90}
            max={90}
            zero={-90}
            onChange={(angle) => setEffects({ glass: { ...glass, angle } })}
          />
          <Slider
            label="Soft"
            title="How out of focus what is behind the glass is: glass close to the lens is soft"
            value={glass.soft ?? 0}
            def={0.45}
            min={0}
            max={1}
            step={0.01}
            format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Sharp')}
            onChange={(soft) => setEffects({ glass: { ...glass, soft } })}
          />
          <Disclosure id="glass-more" title="Fine-tune">
            <Slider
            label="Dispersion"
            title="Colour fringes where the glass bends most: red and blue bent apart, as a prism splits light"
            value={glass.dispersion} def={FACTORY_GLASS.dispersion}
            min={0}
            max={1}
            step={0.01}
            format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')}
            onChange={(dispersion) => setEffects({ glass: { ...glass, dispersion } })}
          />
            <Slider
            label="Edges"
            title="Light and shade along the ribs' edges"
            value={glass.edges} def={FACTORY_GLASS.edges}
            min={0}
            max={1}
            step={0.01}
            format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')}
            onChange={(edges) => setEffects({ glass: { ...glass, edges } })}
          />
          </Disclosure>
        </>
      )}
      <ModuleActions>
        {pane && (
          <button className={editingPane ? 'on' : ''} disabled={!image} title="Drag the pane on the photo, or its sides and ends to size it" onClick={onEditPane}>
            Move pane
          </button>
        )}
        <button
          className={front.making ? 'on' : ''}
          disabled={!image || (blend.effects.masks.length >= MAX_MASKS && !front.making)}
          title="Click a person or thing to have it stand in front of the glass: it is left out of the glass's area (a mask, in Glass's Mask)"
          onClick={front.start}
        >
          Subject in front
        </button>
        <button
          className={maskDrawing && newTarget?.section === 'glass' ? 'on' : ''}
          disabled={!image || (blend.effects.masks.length >= MAX_MASKS && !(maskDrawing && newTarget?.section === 'glass'))}
          title={
            blend.effects.masks.length >= MAX_MASKS
              ? `Up to ${MAX_MASKS} masks`
              : keyWords('Click points round where the glass should be (Option-drag to trace), double-click to close. It becomes a mask you can change in Masks.')
          }
          onClick={() => {
            // Glass switches on when the area is closed (App), so cancelling leaves it as it was.
            drawMask({ section: 'glass', mode: 'only' })
          }}
        >
          Draw glass area
        </button>
      </ModuleActions>
      {front.pick && <PickPanel p={front.pick.view} onPickReading={front.pick.onReading} onPickDone={front.pick.onDone} />}
      <EditBox at="glass/pane" />
      <EditBox at="newmask:glass" />
    </Module>
  )
}
