import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { LightingParams, LightShape } from '../../engine/lighting'
import type { Palette } from '../../engine/palette'
import { type BlendParams, LEAK_COLOURS, type MaskShape } from '../../engine/types'
import { newId } from '../../storage/db'
import { ColourField } from '../ColourField'
import { LightingPanel, type LightTab } from '../LightingPanel'
import type { PickingState } from '../maskKinds'
import { Module } from '../controls'
import { WHOLE_STEP, type EditHistory } from '../history'
import type { LoadedImage } from '../loadedImage'
import { moduleSummary } from '../moduleSummary'
import { SAMPLE_FOR } from './shared'

interface Props {
  blend: BlendParams
  lighting: LightingParams
  image: LoadedImage | null
  lightDrawing: boolean
  setLightDrawing: Dispatch<SetStateAction<boolean>>
  setLightEditing: Dispatch<SetStateAction<boolean>>
  lightEditing: boolean
  setEditingLeaks: Dispatch<SetStateAction<boolean>>
  setEditingStreaks: Dispatch<SetStateAction<boolean>>
  setMaskEditing: Dispatch<SetStateAction<boolean>>
  selectedLight: number | null
  setSelectedLight: Dispatch<SetStateAction<number | null>>
  setLight: (i: number, patch: Partial<LightShape>, step: string) => void
  history: EditHistory
  setLighting: (patch: Partial<LightingParams>, step?: string | null) => void
  listedMasks: MaskShape[]
  /** A light's subject that is another module's (a Repeat's piece, a streak's subject): its name, and opening it there. */
  builtFrom: (mask: string) => { name: string; module: string; open: () => void } | null
  /** The Repeats light `index`'s subject can be joined with, and which are now. */
  joinable: (index: number) => { id: string; name: string; on: boolean }[]
  palette: Palette
  /** A light behind a subject: the subject selected first (Lighting's own). */
  /** Making a light behind a subject: the same choices as the Masks list's Add (SelectionMakers). */
  backlightMakers: ReactNode
  /** Light `index` removed, its own subject with it. */
  onRemove: (index: number) => void
  /** Selecting a light's subject now: the readings and Done, here in the module. */
  pick: { view: PickingState; onReading: (r: number) => void; onDone: (keep: boolean) => void } | null
  /** Light `index`'s own subject: its edge, key and brush. */
  subjectSettings: (index: number) => ReactNode
  /** The open light's tab (see LightingPanel). */
  onTab: (tab: LightTab) => void
}

/** Lighting: light drawn onto parts of the photo, in any colour. */
export function LightingModule({ blend, lighting, image, lightDrawing, setLightDrawing, setLightEditing, lightEditing, setEditingLeaks, setEditingStreaks, setMaskEditing, selectedLight, setSelectedLight, setLight, history, setLighting, listedMasks, builtFrom, joinable, palette, backlightMakers, onRemove, pick, subjectSettings, onTab }: Props) {
  return (
    <Module
      id="lighting"
      title="Lighting"
      summary={moduleSummary('lighting', blend)}
    >
      <LightingPanel
        lighting={lighting}
        hasImage={!!image}
        drawing={lightDrawing}
        onDraw={() => {
          setLightDrawing(!lightDrawing)
          setLightEditing(!lightDrawing ? true : lightEditing)
          setEditingLeaks(false)
          setEditingStreaks(false)
          setMaskEditing(false)
        }}
        editing={lightEditing}
        onEdit={() => {
          setLightEditing(!lightEditing)
          setLightDrawing(false)
          setEditingLeaks(false)
        }}
        selected={selectedLight}
        onSelect={setSelectedLight}
        onChange={setLight}
        onDuplicate={(i) => {
          const l = lighting.lights[i]
          let n = 1
          while (lighting.lights.some((x) => x.name === `Light ${n}`)) n++
          history.hint(`${WHOLE_STEP}copying ${l.name.toLowerCase()}`)
          setLighting({ lights: [...lighting.lights.slice(0, i + 1), { ...structuredClone(l), id: newId('light'), name: `Light ${n}` }, ...lighting.lights.slice(i + 1)] })
          setSelectedLight(i + 1)
        }}
        // Its edit on the photo ends with it: left open with nothing to show,
        // the next light edited would carry on in it, and its Cancel would bring this one back.
        onRemove={onRemove}
        masks={listedMasks}
        builtFrom={builtFrom}
        joinable={joinable}
        ownMasks={blend.effects.masks.filter((m) => m.owner === 'lighting').map((m) => m.id)}
        backlightMakers={backlightMakers}
        pick={pick}
        subjectSettings={subjectSettings}
        onTab={onTab}
        colourField={(value, onChange) => (
          <ColourField label="Colour" value={value} palette={palette} swatches={LEAK_COLOURS} onChange={onChange} sampleWithout={SAMPLE_FOR.leaks} />
        )}
      />
    </Module>
  )
}
