import { EditBox } from '../EditBox'
import { AngleDial } from '../AngleDial'
import { DEFAULT_KALEIDO, KALEIDO_COPIES, KALEIDO_RINGS, type KaleidoParams } from '../../engine/kaleido'
import type { BlendParams } from '../../engine/types'
import { Module, Slider } from '../controls'
import type { LoadedImage } from '../loadedImage'
import { moduleSummary } from '../moduleSummary'

interface Props {
  blend: BlendParams
  kaleido: KaleidoParams
  image: LoadedImage | null
  setKaleido: (patch: Partial<KaleidoParams>, step?: string | null) => void
  /** Its centre being moved on the photo. */
  editingCentre: boolean
  onEditCentre: () => void
}

/**
 * Kaleidoscope: the whole photo folded round a point, as a kaleidoscope's
 * mirrors fold what is in front of it: a slice of the photo from the point
 * out, copied all the way round. A part of the photo copied round a point
 * is Repeat's Circle.
 */
export function KaleidoModule({ blend, kaleido: k, image, setKaleido, editingCentre, onEditCentre }: Props) {
  const d = DEFAULT_KALEIDO
  // Mirrored, an odd number would leave one seam where two copies don't meet.
  const evenOnly = k.mirror
  const set = (patch: Partial<KaleidoParams>, step?: string | null) => setKaleido(k.enabled || 'enabled' in patch ? patch : { ...patch, enabled: true }, step)
  return (
    <Module id="kaleido" title="Kaleidoscope" summary={moduleSummary('kaleido', blend)}>
      <Slider
        label="Copies"
        title={evenOnly ? 'How many there are all the way round, the original among them. Mirrored, always an even number, so every copy meets its neighbour.' : 'How many there are all the way round, the original among them'}
        value={k.copies}
        def={d.copies}
        min={KALEIDO_COPIES.min}
        max={KALEIDO_COPIES.max}
        step={evenOnly ? 2 : 1}
        format={(v) => `${Math.round(v)}`}
        onChange={(copies) => set({ copies: Math.round(copies) })}
      />
      <label className="check-row" title="Every other copy flipped, so the copies meet edge to edge, as a kaleidoscope's mirrors show it">
        <input
          type="checkbox"
          checked={k.mirror}
          onChange={(e) => set(e.target.checked ? { mirror: true, copies: Math.min(KALEIDO_COPIES.max, k.copies + (k.copies % 2)) } : { mirror: false }, `${e.target.checked ? 'mirroring' : 'not mirroring'} the Kaleidoscope's copies`)}
        />
        Mirror every other copy
      </label>
      <AngleDial
        look="turn"
        label="Angle"
        title="Which part of the photo the slice is cut from: the way it points from the centre"
        value={k.angle}
        def={d.angle}
        min={-180}
        max={180}
        zero={-90}
        onChange={(angle) => set({ angle })}
      />
      <Slider
        label="Rings"
        title="The whole of it again inside itself, smaller, toward the centre: how many rings there are, the outer one among them"
        value={k.rings}
        def={d.rings}
        min={KALEIDO_RINGS.min}
        max={KALEIDO_RINGS.max}
        step={1}
        format={(v) => (v <= 1 ? 'One' : `${Math.round(v)}`)}
        onChange={(rings) => set({ rings: Math.round(rings) })}
      />
      <Slider
        label="Ring size"
        title="Each ring's size against the one round it"
        value={k.ringSize}
        def={d.ringSize}
        min={0.2}
        max={0.95}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        idle={k.rings <= 1 ? 'With two rings or more' : false}
        onChange={(ringSize) => set({ ringSize })}
      />
      <AngleDial
        look="turn"
        label="Twist"
        title="How far each ring is turned from the one round it"
        value={k.twist}
        def={d.twist}
        min={-180}
        max={180}
        zero={-90}
        idle={k.rings <= 1 ? 'With two rings or more' : false}
        onChange={(twist) => set({ twist })}
      />
      <div className="module-actions-row">
        <button className={editingCentre ? 'on' : ''} disabled={!image} title="Drag the centre the copies go round, or click where it goes" onClick={onEditCentre}>
          Move centre
        </button>
        <button disabled={!k.centre} title="The centre back in the middle of the picture" onClick={() => set({ centre: null }, "the Kaleidoscope's centre back in the middle")}>
          Centre in middle
        </button>
      </div>
      <EditBox at="kaleido/centre" />
    </Module>
  )
}
