import type { Palette } from '../../engine/palette'
import type { GradeParams, Rgb } from '../../engine/types'
import { ColourField } from '../ColourField'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'
import { SAMPLE_FOR } from './shared'

const TO_SWATCHES: { label: string; colour: Rgb }[] = [
  { label: 'Ember', colour: [1, 0.42, 0.12] },
  { label: 'Gold', colour: [1, 0.72, 0.2] },
  { label: 'Red', colour: [0.9, 0.12, 0.12] },
  { label: 'Magenta', colour: [0.9, 0.2, 0.6] },
  { label: 'Teal', colour: [0.1, 0.65, 0.7] },
]

const REST_SWATCHES: { label: string; colour: Rgb }[] = [
  { label: 'Graphite', colour: [0.5, 0.5, 0.5] },
  { label: 'Silver', colour: [0.42, 0.5, 0.62] },
  { label: 'Teal', colour: [0.25, 0.5, 0.55] },
  { label: 'Navy', colour: [0.25, 0.3, 0.6] },
  { label: 'Sepia', colour: [0.62, 0.5, 0.38] },
]

interface Props {
  grade: GradeParams
  palette: Palette
  setGrade: (patch: Partial<GradeParams>) => void
}

/**
 * Colour pop: one colour in the photo picked out, then changed to another,
 * the rest faded, or both. In Colour (as Pop) until Dec 2026.
 */
export function PopModule({ grade, palette, setGrade }: Props) {
  const d = FACTORY.effects.grade
  return (
    <Module id="pop" title="Colour pop">
      <div className="colour-group">
        <h3 title="The colour that stands out: which one it is, and how many colours near it count">The colour</h3>
        <ColourField
          label="Which colour"
          title="The colour in the photo to pick out. Vivid finds the photo's most vivid colour by itself; the dropper picks one."
          value={grade.isolateColour}
          palette={palette}
          onChange={(isolateColour) => setGrade({ isolateColour })}
          sampleWithout={SAMPLE_FOR.isolate}
        />
        <Slider
          label="Range"
          title="How many colours near it count as it"
          value={grade.isolateWidth}
          def={d.isolateWidth}
          min={0.05}
          max={1}
          step={0.01}
          onChange={(isolateWidth) => setGrade({ isolateWidth })}
        />
        <ColourField
          label="Change to"
          title="The colour it turns into; it keeps its own brightness"
          value={grade.popColour}
          palette={palette}
          swatches={TO_SWATCHES}
          onChange={(popColour) => setGrade({ popColour })}
          sampleWithout={SAMPLE_FOR.isolate}
        />
        <Slider
          label="Change"
          title="0 keeps it as it is; 100 turns it fully into Change to"
          value={grade.popAmount}
          def={d.popAmount}
          min={0}
          max={1}
          step={0.01}
          onChange={(popAmount) => setGrade({ popAmount })}
        />
        <Slider
          idle={grade.mapAmount <= 0 && "Only with Colour's palette on: it keeps this colour from it"}
          label="Keep from palette"
          title="Shields it from Colour's palette, so it keeps its own colour (or its Change to colour) while the palette recolours the rest"
          value={grade.popKeep}
          def={d.popKeep}
          min={0}
          max={1}
          step={0.01}
          onChange={(popKeep) => setGrade({ popKeep })}
        />
      </div>
      <div className="colour-group">
        <h3 title="Everything that is not the colour picked out">The rest</h3>
        <Slider
          label="Fade"
          title="How much colour everything else loses. 100 leaves only the colour picked out."
          value={grade.isolateAmount}
          def={d.isolateAmount}
          min={0}
          max={1}
          step={0.01}
          onChange={(isolateAmount) => setGrade({ isolateAmount })}
        />
        <ColourField
          label="Fades to"
          title="The tint the faded colours take: grey for graphite, a blue for silver, a teal for cyanotype"
          value={grade.restColour}
          palette={palette}
          swatches={REST_SWATCHES}
          photoSources={false}
          onChange={(restColour) => setGrade({ restColour })}
          sampleWithout={SAMPLE_FOR.isolate}
        />
      </div>
    </Module>
  )
}
