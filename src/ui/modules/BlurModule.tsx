import type { ReactNode } from 'react'
import { AngleDial } from '../AngleDial'
import { EditBox } from '../EditBox'
import { DEFAULT_BLUR, type BlurKind, type BlurParams, type BlurShape } from '../../engine/blur'
import { Disclosure, Module, ModuleActions, percent, Slider } from '../controls'
import { PickPanel, type PickingState } from '../maskKinds'
import { FACTORY } from '../moduleCatalog'

interface Props {
  blur: BlurParams
  set: (patch: Partial<BlurParams>) => void
  hasImage: boolean
  /** No room for another mask (its own area is one). */
  masksFull: boolean
  /** Its own area, if it is there. */
  hasArea: boolean
  /** Its point, band or spot being moved on the photo (BlurOverlay). */
  editingPoint: boolean
  onEditPoint: () => void
  /** Keep sharp chosen: its own area, if any, goes with any shape but Area. */
  onShape: (shape: BlurShape) => void
  /** Making its area: the same choices as the Masks list's Add (SelectionMakers). */
  areaMakers: ReactNode
  /** Selecting its area, while it is. */
  areaPick: { view: PickingState; onReading: (r: number) => void; onDone: (keep: boolean) => void } | null
  /** Its area's own settings (MaskSettings), once there. */
  areaSettings: ReactNode
  /** Its area being made on the photo (drawn, painted or placed). */
  making: boolean
}

const degrees = (v: number) => `${Math.round(v)}°`

/**
 * Motion blur: how the photo moves (straight, spin, zoom, wave), how far,
 * and what stays sharp: nothing, a band or a spot round its point, or an
 * area of its own. Its point, band and spot are moved on the photo.
 */
export function BlurModule(p: Props) {
  const b = p.blur
  const f = FACTORY.effects.blur ?? DEFAULT_BLUR
  const set = p.set
  const straight = b.kind === 'linear' || b.kind === 'wave'
  // The point does something: spun round, zoomed from, or a band or spot sits there.
  const hasPoint = !(straight && b.shape === 'area')
  const row = <T extends string>(label: string, title: string, value: T, options: readonly (readonly [T, string, string])[], onPick: (v: T) => void, disabled?: (v: T) => string | null) => (
    <div className="field valued">
      <span title={title}>{label}</span>
      <div className="segmented">
        {options.map(([v, name, hint]) => {
          const why = disabled?.(v) ?? null
          return (
            <button key={v} className={value === v ? 'on' : ''} title={why ?? hint} disabled={!!why} onClick={() => onPick(v)}>
              {name}
            </button>
          )
        })}
      </div>
    </div>
  )
  return (
    <Module id="blur" title="Motion blur">
      {row<BlurKind>(
        'Moves',
        'How the photo moves while the shutter is open',
        b.kind,
        [
          ['linear', 'Straight', 'Along one direction, as a pan or a passing car'],
          ['spin', 'Spin', 'Round the point, as a turning wheel'],
          ['zoom', 'Zoom', 'Out from the point, as zooming during the shot'],
          ['wave', 'Wave', 'Along a wavy line'],
        ] as const,
        (kind) => set({ kind }),
      )}
      <Slider
        label="Amount"
        title={straight ? "How long the trails are: up to 30% of the photo's short side" : b.kind === 'spin' ? 'How far it turns: up to 15°' : 'How far it zooms'}
        value={b.amount}
        def={f.amount}
        min={0}
        max={1}
        step={0.01}
        format={percent}
        onChange={(amount) => set({ amount })}
      />
      {straight && (
        <AngleDial look="arrow" label="Direction" title="The way it moves: 0° across, 90° down" value={b.angle} def={f.angle} min={-180} max={180} zero={0} format={degrees} onChange={(angle) => set({ angle })} />
      )}
      {b.kind === 'wave' && (
        <>
          <Slider label="Wave size" title="How long one wave is" value={b.waveSize} def={f.waveSize} min={0.01} max={0.5} step={0.005} format={percent} onChange={(waveSize) => set({ waveSize })} />
          <Slider label="Wave height" title="How far the trail swings to each side" value={b.waveHeight} def={f.waveHeight} min={0} max={0.1} step={0.001} format={(v) => `${(v * 100).toFixed(1)}`} onChange={(waveHeight) => set({ waveHeight })} />
        </>
      )}
      {row<BlurShape>(
        'Keep sharp',
        'What stays sharp while the rest moves',
        b.shape,
        [
          ['whole', 'Nothing', 'The whole photo moves'],
          ['band', 'Band', 'A band through the point stays sharp, as tilt-shift'],
          ['spot', 'Spot', 'A spot round the point stays sharp'],
          ['area', 'Area', 'An area you choose stays sharp: selected, drawn, painted, a gradient or a circle'],
        ] as const,
        p.onShape,
        (v) => (v === 'area' && !p.hasImage ? 'Open a photo first' : v === 'area' && p.masksFull && !p.hasArea ? 'No room for another mask' : null),
      )}
      {hasPoint && (
        <ModuleActions>
          <button className={p.editingPoint ? 'on' : ''} disabled={!p.hasImage} title={straight && b.shape === 'whole' ? "Drag the arrow on the photo: its way is the direction, its length the amount" : "Drag the point on the photo, or the band's edges or the spot's ring to size them"} onClick={p.onEditPoint}>
            {b.shape === 'band' ? 'Move the band' : b.shape === 'spot' ? 'Move the spot' : straight ? 'Adjust on the photo' : 'Move the point'}
          </button>
        </ModuleActions>
      )}
      <EditBox at="blur/point" />
      {b.shape === 'band' && (
        <>
          <Slider label="Band width" title="How wide the sharp band is" value={b.bandWidth} def={f.bandWidth} min={0.01} max={1} step={0.01} format={percent} onChange={(bandWidth) => set({ bandWidth })} />
          <AngleDial look="axis" label="Band angle" title="The way the band runs: 0° level" value={b.bandAngle} def={f.bandAngle} min={-90} max={90} zero={0} format={degrees} onChange={(bandAngle) => set({ bandAngle })} />
        </>
      )}
      {b.shape === 'spot' && <Slider label="Spot size" title="How big the sharp spot is" value={b.spotSize} def={f.spotSize} min={0.01} max={1} step={0.01} format={percent} onChange={(spotSize) => set({ spotSize })} />}
      {b.shape === 'area' && (
        <>
          {!p.hasArea && p.areaMakers}
          {p.areaPick && <PickPanel p={p.areaPick.view} onPickReading={p.areaPick.onReading} onPickDone={p.areaPick.onDone} />}
          <EditBox at="blur" />
          {p.hasArea && !p.making && p.areaSettings}
        </>
      )}
      {b.shape !== 'whole' && (
        <>
          {row<'inside' | 'outside'>(
            'Blur',
            'Which side of it moves',
            b.sharp,
            [
              ['inside', 'Around it', 'It stays sharp, everything round it moves'],
              ['outside', 'Inside it', 'It moves, everything round it stays sharp'],
            ] as const,
            (sharp) => set({ sharp }),
          )}
          {b.shape !== 'area' && (
            <Disclosure id="blur-fine" title="Fine-tune">
              <Slider label="Soft edge" title="How gradually sharp turns into blurred" value={b.soft} def={f.soft} min={0} max={1} step={0.01} format={percent} onChange={(soft) => set({ soft })} />
            </Disclosure>
          )}
        </>
      )}
    </Module>
  )
}
