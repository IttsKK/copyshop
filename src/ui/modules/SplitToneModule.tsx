import type { Palette } from '../../engine/palette'
import { DEFAULT_ACROSS, type AcrossTint, type GradeParams, type Rgb } from '../../engine/types'
import { useState } from 'react'
import { ColourField } from '../ColourField'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'
import { SAMPLE_FOR } from './shared'

const SHADOW_SWATCHES: { label: string; colour: Rgb }[] = [
  { label: 'Navy', colour: [0.2, 0.3, 0.75] },
  { label: 'Teal', colour: [0.1, 0.5, 0.55] },
  { label: 'Violet', colour: [0.45, 0.25, 0.7] },
]

const LIGHT_SWATCHES: { label: string; colour: Rgb }[] = [
  { label: 'Amber', colour: [1, 0.7, 0.4] },
  { label: 'Rose', colour: [1, 0.6, 0.65] },
  { label: 'Cream', colour: [1, 0.92, 0.75] },
]

const ACROSS_SWATCHES: { label: string; colour: Rgb }[] = [
  { label: 'Sky blue', colour: [0.3, 0.5, 0.95] },
  { label: 'Green', colour: [0.3, 0.75, 0.35] },
  { label: 'Amber', colour: [1, 0.72, 0.35] },
  { label: 'Rose', colour: [1, 0.55, 0.65] },
]

interface Props {
  grade: GradeParams
  palette: Palette
  setGrade: (patch: Partial<GradeParams>) => void
  hasImage: boolean
  /** Across's line shown on the photo to drag. */
  editing: boolean
  onEdit: (on: boolean) => void
}

/**
 * Split tone: colour laid over part of the photo, picked by its tones (the
 * dark ones one colour, the light ones another) or by where it is (from one
 * end of a line to the other). Over the rest of the grade, so the colour
 * picked is the colour seen.
 */
export function SplitToneModule({ grade, palette, setGrade, hasImage, editing, onEdit }: Props) {
  const d = FACTORY.effects.grade
  const across = grade.across
  const setAcross = (patch: Partial<AcrossTint>) => setGrade({ across: { ...(across ?? DEFAULT_ACROSS), ...patch } })
  const toneSet = grade.shadowAmount > 0 || grade.highlightAmount > 0
  const acrossSet = !!across && (across.startAmount > 0 || across.endAmount > 0)
  // One way at a time on screen, each tab with a dot when it is doing something; both can be on at once.
  const [picked, setTab] = useState<'tone' | 'across' | null>(null)
  const tab = picked ?? (acrossSet && !toneSet ? 'across' : 'tone')
  const tabs: ['tone' | 'across', string, string, boolean][] = [
    ['tone', 'By tone', 'The dark tones one colour, the light ones another', toneSet],
    ['across', 'Across', 'One colour at one end of a line on the photo, another at the other end, blending between: a bluer sky at the top, a greener street at the foot', acrossSet],
  ]
  return (
    <Module id="split" title="Split tone">
      <div className="segmented" role="tablist">
        {tabs.map(([id, label, hint, set]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            title={hint}
            onClick={() => {
              setTab(id)
              if (id !== 'across') onEdit(false)
            }}
          >
            {label}
            <i className={`tab-dot${set ? ' on' : ''}`} aria-hidden />
          </button>
        ))}
      </div>
      {tab === 'tone' && (
      <div className="colour-group">
        <ColourField
          label="Shadows"
          title="The colour laid over the dark tones"
          value={grade.shadowTint}
          palette={palette}
          swatches={SHADOW_SWATCHES}
          onChange={(shadowTint) => setGrade({ shadowTint })}
          sampleWithout={SAMPLE_FOR.shadowTint}
        />
        <Slider
          label="Strength"
          value={grade.shadowAmount}
          def={d.shadowAmount}
          min={0}
          max={1}
          step={0.01}
          onChange={(shadowAmount) => setGrade({ shadowAmount })}
        />
        <ColourField
          label="Light"
          title="The colour laid over the light tones"
          value={grade.highlightTint}
          palette={palette}
          swatches={LIGHT_SWATCHES}
          onChange={(highlightTint) => setGrade({ highlightTint })}
          sampleWithout={SAMPLE_FOR.highlightTint}
        />
        <Slider
          label="Strength"
          value={grade.highlightAmount}
          def={d.highlightAmount}
          min={0}
          max={1}
          step={0.01}
          onChange={(highlightAmount) => setGrade({ highlightAmount })}
        />
      </div>
      )}
      {tab === 'across' && (
      <div className="colour-group">
        {!across ? (
          <button
            disabled={!hasImage}
            title="A colour at each end of a line on the photo, blending between: drag the line's ends to where each colour is strongest"
            onClick={() => {
              setGrade({ across: DEFAULT_ACROSS })
              onEdit(true)
            }}
          >
            Tint across the photo
          </button>
        ) : (
          <>
            <div className="module-actions-row">
              <button className={editing ? 'on' : ''} disabled={!hasImage} title="Drag the line's ends on the photo: each colour is strongest at its end" onClick={() => onEdit(!editing)}>
                {editing ? 'Done' : 'Move the line'}
              </button>
              <button
                title="Take the tint across the photo away"
                onClick={() => {
                  onEdit(false)
                  setGrade({ across: undefined })
                }}
              >
                Remove
              </button>
            </div>
            <ColourField
              label="Start"
              title="The colour at the line's start (where its arrow begins)"
              value={across.start}
              palette={palette}
              swatches={ACROSS_SWATCHES}
              photoSources={false}
              onChange={(start) => setAcross({ start })}
              sampleWithout={SAMPLE_FOR.across}
            />
            <Slider label="Strength" value={across.startAmount} def={DEFAULT_ACROSS.startAmount} min={0} max={1} step={0.01} onChange={(startAmount) => setAcross({ startAmount })} />
            <ColourField
              label="End"
              title="The colour at the line's end (where its arrow points)"
              value={across.end}
              palette={palette}
              swatches={ACROSS_SWATCHES}
              photoSources={false}
              onChange={(end) => setAcross({ end })}
              sampleWithout={SAMPLE_FOR.across}
            />
            <Slider label="Strength" value={across.endAmount} def={DEFAULT_ACROSS.endAmount} min={0} max={1} step={0.01} onChange={(endAmount) => setAcross({ endAmount })} />
          </>
        )}
      </div>
      )}
    </Module>
  )
}
