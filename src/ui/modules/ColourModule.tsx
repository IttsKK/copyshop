import type { Dispatch, SetStateAction } from 'react'
import type { Harmony, Trio } from '../../engine/harmony'
import type { Palette } from '../../engine/palette'
import type { BlendParams, ColourChoice, GradeParams, Rgb } from '../../engine/types'
import type { GrainTexture } from '../../sources/GrainSource'
import { ColourField } from '../ColourField'
import { PaletteWheel } from '../PaletteWheel'
import { RecipeEditor, RecipeGrid } from '../RecipePicker'
import { Disclosure, Module, percent, Slider, TRACKS } from '../controls'
import { WHOLE_STEP, type EditHistory } from '../history'
import type { LoadedImage } from '../loadedImage'
import { FACTORY } from '../moduleCatalog'
import type { PaletteFit } from '../paletteFit'
import { SAMPLE_FOR, signed } from './shared'
import { ColourPicks } from './ColourPicks'

interface Props {
  grade: GradeParams
  palette: Palette
  image: LoadedImage | null
  applyRecipe: (patch: Partial<GradeParams>, label: string) => void
  setPreviewGrade: Dispatch<SetStateAction<Partial<GradeParams> | null>>
  setStatus: Dispatch<SetStateAction<string | null>>
  recipeName: string | undefined
  offWheel: string[]
  grain: GrainTexture | null
  setPreviewBlend: Dispatch<SetStateAction<BlendParams | null>>
  fitNow: () => PaletteFit | null
  history: EditHistory
  setBlend: (next: SetStateAction<BlendParams>) => void
  shownColour: (c: ColourChoice) => Rgb
  wheelShown: GradeParams
  onWheel: (colours: Trio<Rgb>, mapHarmony: Harmony) => void
  setGrade: (patch: Partial<GradeParams>) => void
}

/**
 * Colour: grading with a palette from the photo or set by hand, and how much
 * colour there is overall. Film stock, Colour pop and Split tone were in it
 * until Dec 2026; they are modules of their own now.
 */
export function ColourModule({ grade, palette, image, applyRecipe, setPreviewGrade, setStatus, recipeName, offWheel, grain, setPreviewBlend, fitNow, history, setBlend, shownColour, wheelShown, onWheel, setGrade }: Props) {
  return (
    <Module
      id="colour"
      title="Colour"
      summary={grade.recipe ? 'Palette' : grade.mapAmount > 0 ? `Palette ${percent(grade.mapAmount)}` : undefined}
    >
      <div className="colour-group">
        <h3 title="A gradient map: the three colours the picture is recoloured through, by brightness: shadows, midtones, light">
          Gradient map
          <span className="muted">{grade.mapAmount <= 0 ? ' · off' : recipeName ? ` · ${recipeName}` : ' · set by hand'}</span>
        </h3>
        {/* At Strength 0 the palette's controls stay where they are, greyed: nothing moves. */}
        <>
            {grade.mapAmount > 0 && offWheel.length > 0 && (
              <div className="palette-note">
                <span>
                  Also coloured by the {offWheel.join(', ').replace(/, ([^,]*)$/, ' and $1')}
                </span>
                {image && grain && (
                  <button
                    className="link"
                    title="Work out that colour as a palette, so the wheel shows and edits all of it. Point to preview."
                    onPointerEnter={() => setPreviewBlend(fitNow()?.blend ?? null)}
                    onPointerLeave={() => setPreviewBlend(null)}
                    onClick={() => {
                      const fit = fitNow()
                      setPreviewBlend(null)
                      if (!fit) return
                      history.hint(`${WHOLE_STEP}the colour onto the palette`)
                      setBlend(fit.blend)
                    }}
                  >
                    Move it onto the palette
                  </button>
                )}
              </div>
            )}
            <div className={grade.mapAmount <= 0 ? 'is-idle-block' : undefined} title={grade.mapAmount <= 0 ? 'Turn Strength up to use the palette' : undefined}>
              <PaletteWheel
                colours={[shownColour(wheelShown.mapShadow), shownColour(wheelShown.mapMid), shownColour(wheelShown.mapHigh)]}
                harmony={grade.mapHarmony}
                balance={grade.mapBalance}
                contrast={grade.mapContrast}
                onChange={onWheel}
              />
            </div>
        </>
        <Slider
          label="Strength"
          title="How much of the photo's own colour the palette replaces. 0 is off."
          value={grade.mapAmount} def={FACTORY.effects.grade.mapAmount}
          min={0}
          max={1}
          step={0.01}
          onChange={(mapAmount) => setGrade({ mapAmount })}
        />
        <div className={grade.mapAmount <= 0 ? 'is-idle-block' : undefined} title={grade.mapAmount <= 0 ? 'Turn Strength up to use the palette' : undefined}>
            <Slider
              label="Contrast"
              title="Pulls the tones apart (or draws them together) along with the palette: deeper shadows, brighter light"
              value={grade.mapContrast} def={FACTORY.effects.grade.mapContrast}
              min={-1}
              max={1}
              step={0.01}
              format={signed}
              onChange={(mapContrast) => setGrade({ mapContrast })}
            />
            <Slider
              label="Balance"
              title="Where the midtone colour sits: toward the shadows, so more of the picture takes the light colour, or toward the light"
              value={grade.mapBalance} def={FACTORY.effects.grade.mapBalance}
              min={-1}
              max={1}
              step={0.01}
              format={signed}
              onChange={(mapBalance) => setGrade({ mapBalance })}
            />
            {grade.recipe && (
              <Disclosure id="colour-recipe" title="Palette settings" summary="Where its colours come from">
                <RecipeEditor grade={grade} palette={palette} onApply={applyRecipe} onStatus={setStatus} />
              </Disclosure>
            )}
        </div>
      </div>
      <ColourPicks picks={grade.picks ?? []} palette={palette} setBlend={setBlend} />
      <div className="colour-group">
        <h3 title="Palettes built from the photo's own colours: each one comes out differently on every photo. Point to preview, click to use.">Other palettes from the photo</h3>
        <RecipeGrid
          compact
          grade={grade}
          palette={palette}
          hasImage={!!image}
          onApply={applyRecipe}
          onPreview={setPreviewGrade}
          onStatus={setStatus}
        />
      </div>
      <div className="colour-group">
        <h3 title="On everything above, the palette included: the picture's colour as it now is">Overall</h3>
        <Slider
          track={TRACKS.colour}
          label="Vibrance"
          title="More or less colour, the palette's included. Up, the muted colours gain most and rich ones stay as they are. Down, the dullest lose most and the most vivid least, so the strongest still stand out."
          value={grade.vibrance} def={FACTORY.effects.grade.vibrance}
          min={-1}
          max={1}
          step={0.01}
          format={signed}
          onChange={(vibrance) => setGrade({ vibrance })}
        />
        <Slider
          track={TRACKS.warmth}
          label="Warmth"
          title="Blue to amber, on everything above, the palette included. Keeps brightness."
          value={grade.warmth} def={FACTORY.effects.grade.warmth}
          min={-1}
          max={1}
          step={0.01}
          format={signed}
          onChange={(warmth) => setGrade({ warmth })}
        />
        <Slider
          track={TRACKS.tint}
          label="Tint"
          title="Green to magenta, on everything above, the palette included. Keeps brightness."
          value={grade.tint} def={FACTORY.effects.grade.tint}
          min={-1}
          max={1}
          step={0.01}
          format={signed}
          onChange={(tint) => setGrade({ tint })}
        />
      </div>
      <Disclosure id="colour-exact" title="Exact colours" summary="The palette's three colours, set by hand">
        <div className="colour-group">
          <h3 title="The palette's three colours set exactly, or read from this photo. Setting one lets go of the palette.">Palette colours</h3>
          <ColourField label="Shadows" value={grade.mapShadow} palette={palette} onChange={(mapShadow) => setGrade({ mapShadow })} sampleWithout={SAMPLE_FOR.map} />
          <ColourField label="Midtones" value={grade.mapMid} palette={palette} onChange={(mapMid) => setGrade({ mapMid })} sampleWithout={SAMPLE_FOR.map} />
          <ColourField label="Highlights" value={grade.mapHigh} palette={palette} onChange={(mapHigh) => setGrade({ mapHigh })} sampleWithout={SAMPLE_FOR.map} />
        </div>
        {grade.blobs.length > 0 && (
          <p className="hint-line">
            Old colour magnets in use.{' '}
            <button className="link" onClick={() => setGrade({ blobs: [] })}>
              Clear them
            </button>
          </p>
        )}
      </Disclosure>
    </Module>
  )
}
