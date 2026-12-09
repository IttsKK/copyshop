import type { BlendParams, EffectParams } from '../../engine/types'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'

interface Props {
  blend: BlendParams
  setEffects: (patch: Partial<EffectParams>) => void
}

/** Pixel art: the picture in square blocks. (Its colours are Palette's, since Dec 2026.) */
export function PixelModule({ blend, setEffects }: Props) {
  const art = blend.effects.pixelArt
  return (
    <Module id="pixel" title="Pixel art" summary={art.pixelate > 1 ? `${art.pixelate} px` : 'None'}>
      <Slider
        label="Pixelate"
        title="Block size: the photo, grain and dither are all drawn in blocks this many pixels across"
        value={art.pixelate}
        def={FACTORY.effects.pixelArt.pixelate}
        min={1}
        max={24}
        step={1}
        format={(v) => (v <= 1 ? 'off' : `${v} px`)}
        onChange={(pixelate) => setEffects({ pixelArt: { ...art, pixelate } })}
      />
      <Slider
        idle={art.pixelate <= 1 && 'Waits on Pixelate'}
        label="Keep lines"
        title="Wires, branches and edges kept sharp through the blocks. Higher keeps fainter lines too."
        value={art.keepLines ?? 0}
        def={0}
        min={0}
        max={1}
        step={0.01}
        format={(v) => (v <= 0 ? 'Off' : `${Math.round(v * 100)}%`)}
        onChange={(keepLines) => setEffects({ pixelArt: { ...art, keepLines } })}
      />
    </Module>
  )
}
