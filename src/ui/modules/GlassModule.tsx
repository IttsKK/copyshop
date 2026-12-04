import type { ReactNode } from 'react'
import { EditBox } from '../EditBox'
import { AngleDial } from '../AngleDial'
import { type EffectParams, glassOn, type GlassParams } from '../../engine/types'
import { Disclosure, Module, ModuleActions, Slider } from '../controls'
import { PickPanel, type PickingState } from '../maskKinds'
import { FACTORY_GLASS } from '../moduleCatalog'

interface Props {
  glass: GlassParams
  setEffects: (patch: Partial<EffectParams>) => void
  hasImage: boolean
  /** No room for another mask (each of Glass's own shapes is one). */
  masksFull: boolean
  /** Its drawn area and its subject in front, if they are there (their masks are Glass's own). */
  hasArea: boolean
  hasFront: boolean
  /** The pane being moved on the photo (GlassOverlay). */
  editingPane: boolean
  onEditPane: () => void
  /** Its area being drawn round on the photo, and starting or stopping that. */
  drawing: boolean
  onDraw: () => void
  /** A subject to stand in front of the glass, being selected (again), or taken away. */
  onSelectFront: () => void
  onRemoveFront: () => void
  /** Pane or Whole photo chosen: its drawn area, if any, goes. */
  onShape: (shape: 'pane' | 'whole') => void
  /** Selecting the subject in front, while it is. */
  pick: { view: PickingState; onReading: (r: number) => void; onDone: (keep: boolean) => void } | null
  /** The drawn area's own settings and the subject's (MaskSettings), once there. */
  areaSettings: ReactNode
  frontSettings: ReactNode
}

/**
 * Glass: a pane of reeded glass standing in the scene, a shape of it drawn
 * round part of the photo, or a sheet over the whole photo. The drawn shape
 * and a subject standing in front of it are Glass's own, made and changed
 * here, never in the Masks list; its Mask row is free for anything else.
 */
export function GlassModule(p: Props) {
  const { glass, setEffects } = p
  const shape: 'pane' | 'drawn' | 'whole' = p.hasArea ? 'drawn' : glass.panel ? 'pane' : 'whole'
  return (
    <Module id="glass" title="Glass">
      <div className="field valued">
        <span title="A pane standing in front of part of the scene, a shape drawn round where the glass goes, or a sheet over all of it">Glass</span>
        <div className="segmented">
          <button className={shape === 'pane' ? 'on' : ''} title="A pane standing in front of part of the scene: drag it and its edges on the photo" onClick={() => p.onShape('pane')}>
            Pane
          </button>
          <button
            className={shape === 'drawn' || p.drawing ? 'on' : ''}
            disabled={!p.hasImage || (p.masksFull && !p.hasArea)}
            title={p.masksFull && !p.hasArea ? 'No room for another mask' : 'Click points round where the glass goes, on the photo'}
            onClick={() => (shape === 'drawn' ? undefined : p.onDraw())}
          >
            Drawn
          </button>
          <button className={shape === 'whole' && !p.drawing ? 'on' : ''} title="A sheet over the whole photo" onClick={() => p.onShape('whole')}>
            Whole photo
          </button>
        </div>
      </div>
      {shape === 'pane' && (
        <ModuleActions>
          <button className={p.editingPane ? 'on' : ''} disabled={!p.hasImage} title="Drag the pane on the photo, or its sides and ends to size it" onClick={p.onEditPane}>
            Move pane
          </button>
        </ModuleActions>
      )}
      <EditBox at="glass/pane" />
      {(shape === 'drawn' || p.drawing) && (
        <>
          <ModuleActions>
            <button className={p.drawing ? 'on' : ''} disabled={!p.hasImage} title="Click points round where the glass goes: the new outline takes the old one's place" onClick={p.onDraw}>
              {p.hasArea ? 'Draw again' : 'Draw the glass'}
            </button>
          </ModuleActions>
          <EditBox at="glass/area" />
          {!p.drawing && p.areaSettings}
        </>
      )}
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
        value={glass.amount}
        def={FACTORY_GLASS.amount}
        min={0}
        max={1}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(amount) => setEffects({ glass: { ...glass, enabled: true, amount } })}
      />
      {/* At strength 0 its settings stay where they are, greyed. */}
      <div className={glassOn(glass) ? undefined : 'is-idle-block'} title={glassOn(glass) ? undefined : 'Turn Strength up to use the glass'}>

          <Slider
            label={glass.kind === 'ripple' ? 'Wave size' : 'Rib width'}
            title="How wide each rib (or wave) is"
            value={glass.width}
            def={FACTORY_GLASS.width}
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
              value={glass.dispersion}
              def={FACTORY_GLASS.dispersion}
              min={0}
              max={1}
              step={0.01}
              format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')}
              onChange={(dispersion) => setEffects({ glass: { ...glass, dispersion } })}
            />
            <Slider
              label="Edges"
              title="Light and shade along the ribs' edges"
              value={glass.edges}
              def={FACTORY_GLASS.edges}
              min={0}
              max={1}
              step={0.01}
              format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')}
              onChange={(edges) => setEffects({ glass: { ...glass, edges } })}
            />
          </Disclosure>

      </div>
      {/* A drawn shape is where the glass is: a subject in front is brushed out of it there (its settings). */}
      {shape !== 'drawn' && !p.drawing && (
        <>
          <h3 className="streak-group" title="A person or thing that stands in front of the glass: the glass is left off it">
            In front
          </h3>
          <ModuleActions>
            <button
              className={p.pick ? 'on' : ''}
              disabled={!p.hasImage || (p.masksFull && !p.hasFront && !p.pick)}
              title={p.masksFull && !p.hasFront ? 'No room for another mask' : 'Click a person or thing to have it stand in front of the glass'}
              onClick={p.onSelectFront}
            >
              {p.hasFront ? 'Select again' : 'Select subject'}
            </button>
            {p.hasFront && !p.pick && (
              <button title="Nothing in front of the glass" onClick={p.onRemoveFront}>
                Remove
              </button>
            )}
          </ModuleActions>
          {p.pick && <PickPanel p={p.pick.view} onPickReading={p.pick.onReading} onPickDone={p.pick.onDone} />}
          <EditBox at="glass/front" />
          {p.hasFront && !p.pick && p.frontSettings}
        </>
      )}
    </Module>
  )
}
