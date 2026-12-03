import type { Palette } from '../../engine/palette'
import { DEFAULT_ACROSS, type AcrossTint, type GradeParams, type Rgb } from '../../engine/types'
import { useState } from 'react'
import { ColourField } from '../ColourField'
import { Module, Slider, TRACKS } from '../controls'
import { FACTORY } from '../moduleCatalog'
import { SAMPLE_FOR, signed } from './shared'
import { acrossSet } from '../../engine/gradeParts'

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
 * dark ones one colour, the light ones another), or the grade nudged warmer
 * or cooler by where it is (from one end of a line to the other). Over the
 * rest of the grade, which stays.
 */
export function SplitToneModule({ grade, palette, setGrade, hasImage, editing, onEdit }: Props) {
  const d = FACTORY.effects.grade
  const across = grade.across
  const setAcross = (patch: Partial<AcrossTint>) => setGrade({ across: { ...(across ?? DEFAULT_ACROSS), ...patch } })
  const toneSet = grade.shadowAmount > 0 || grade.highlightAmount > 0
  const acrossOn = acrossSet(grade)
  // An end's Warmth and Tint: as Colour's Overall, by how far along the line.
  const end = (which: 'start' | 'end') => {
    const e = (across ?? DEFAULT_ACROSS)[which]
    return (
      <>
        <Slider
          track={TRACKS.warmth}
          label="Warmth"
          title="Cooler (blue) or warmer (amber) here, on top of the grade"
          value={e.warmth}
          def={0}
          min={-1}
          max={1}
          step={0.01}
          format={signed}
          onChange={(warmth) => setAcross({ [which]: { ...e, warmth } })}
        />
        <Slider
          track={TRACKS.tint}
          label="Tint"
          title="Greener or more magenta here, on top of the grade"
          value={e.tint}
          def={0}
          min={-1}
          max={1}
          step={0.01}
          format={signed}
          onChange={(tint) => setAcross({ [which]: { ...e, tint } })}
        />
      </>
    )
  }
  // One way at a time on screen, each tab with a dot when it is doing something; both can be on at once.
  const [picked, setTab] = useState<'tone' | 'across' | null>(null)
  const tab = picked ?? (acrossOn && !toneSet ? 'across' : 'tone')
  const tabs: ['tone' | 'across', string, string, boolean][] = [
    ['tone', 'By tone', 'The dark tones one colour, the light ones another', toneSet],
    ['across', 'Across', 'Warmer or cooler, greener or more magenta, by a different amount at each end of a line on the photo, blending between: the grade kept, the sky a little cooler, the street a little warmer', acrossOn],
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
            title="Warmer or cooler at each end of a line on the photo, blending between: drag the line's ends to where each is strongest"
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
              <button className={editing ? 'on' : ''} disabled={!hasImage} title="Drag the line's ends on the photo: each end's Warmth and Tint are full there" onClick={() => onEdit(!editing)}>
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
            <div className="colour-group">
              <h3 title="Where the line starts (its arrow's tail): the nudge is full here">Start</h3>
              {end('start')}
            </div>
            <div className="colour-group">
              <h3 title="Where the line ends (its arrow's point): the nudge is full here">End</h3>
              {end('end')}
            </div>
          </>
        )}
      </div>
      )}
    </Module>
  )
}
