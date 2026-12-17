import { FIXED_PALETTES } from '../engine/pixelPalettes'
import { DITHER_MODES, ditherMode } from '../engine/ditherMode'
import { MONO_TONES } from '../engine/extras'
import { DEFAULT_SURFACE, SURFACE_KINDS } from '../engine/surface'
import { STOCK_BY_ID } from '../engine/stocks'
import { acrossSet } from '../engine/gradeParts'
import { REPEAT_WHERE, repeatCopyCount, repeatKind } from '../engine/repeatParams'
import type { BlendParams } from '../engine/types'
import type { StackModuleId } from './moduleCatalog'

const pct = (v: number) => `${Math.round(v * 100)}`
const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`
const join = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * One line on what a module is doing to a photo, from its main settings: the
 * Recipe's "What's in it" list, and how it tells whether you have changed a
 * module since the recipe set it. Not every setting, only the ones that say
 * what it is: a reader should be able to picture the effect from it.
 */
export function moduleSummary(id: StackModuleId, b: BlendParams): string {
  const e = b.effects
  const g = e.grade
  switch (id) {
    case 'exposure':
      return join([
        e.base.exposure !== 0 && `Exposure ${signed(e.base.exposure, 1)}`,
        e.base.contrast !== 0 && `Contrast ${signed(e.base.contrast * 100)}`,
        e.base.highlights !== 0 && `Highlights ${signed(e.base.highlights * 100)}`,
        e.base.shadows !== 0 && `Shadows ${signed(e.base.shadows * 100)}`,
      ])
    case 'balance':
      return join([
        e.base.temperature !== 0 && `Temp ${signed(e.base.temperature * 100)}`,
        e.base.tint !== 0 && `Tint ${signed(e.base.tint * 100)}`,
        e.base.saturation !== 0 && `Saturation ${signed(e.base.saturation * 100)}`,
      ])
    case 'curve':
      return `${e.base.curve.length} points`
    case 'crop': {
      const c = e.crop
      const aspect = c.aspect === 'free' ? 'Free' : c.aspect === 'original' ? 'Original shape' : c.turned ? c.aspect.split(':').reverse().join(':') : c.aspect
      const q = ((Math.round(c.quarter ?? 0) % 4) + 4) % 4
      return join([aspect, q ? (q === 2 ? 'upside down' : q === 1 ? 'turned right' : 'turned left') : '', Math.abs(c.angle ?? 0) > 0.005 ? `straightened ${(c.angle ?? 0) > 0 ? '+' : ''}${(c.angle ?? 0).toFixed(1)}°` : '', `${Math.round(c.width * c.height * 100)}% of the photo`])
    }
    case 'blur':
      return join([
        `${{ linear: 'Straight', spin: 'Spin', zoom: 'Zoom', wave: 'Wave' }[e.blur.kind]} ${pct(e.blur.amount)}`,
        e.blur.shape !== 'whole' && `sharp ${e.blur.sharp === 'inside' ? 'inside' : 'outside'} the ${e.blur.shape}`,
      ])
    case 'prism':
      return join([`Split ${pct(e.prism.split)}`, e.prism.colours === 'spectrum' ? 'rainbow' : 'red & blue', e.prism.shape === 'radial' && 'radial', e.prism.light > 0 && 'the light only'])
    case 'lens':
      return join([
        e.lens.distortion !== 0 && (e.lens.distortion > 0 ? `Bulge ${pct(e.lens.distortion)}` : `Pinch ${pct(-e.lens.distortion)}`),
        e.lens.fringe > 0 && `Fringes ${pct(e.lens.fringe)}`,
        e.lens.softEdges > 0 && `Soft corners ${pct(e.lens.softEdges)}`,
        e.lens.diffusion > 0 && `Diffusion ${pct(e.lens.diffusion)}`,
        e.lens.tilt > 0 && `Tilt-shift ${pct(e.lens.tilt)}`,
      ])
    case 'double':
      return join([cap(e.double.mode), `${pct(e.double.amount)}%`])
    case 'stamp':
      return join([e.stamp.theme === 'digicam' ? 'Digital camera' : 'Film camera', e.stamp.corner.replace('-', ' ')])
    case 'mono': {
      const tone = MONO_TONES.find((t) => t.id === e.mono.tone)
      return join([e.mono.filter !== 'none' && `${cap(e.mono.filter)} filter`, tone && tone.id !== 'none' && `${tone.label} tone`, `${pct(e.mono.amount)}%`])
    }
    case 'halftone':
      return join([e.halftone.style === 'riso' ? 'Riso' : cap(e.halftone.style), e.halftone.inks === 'chosen' && (e.halftone.style === 'riso' ? 'Two inks' : 'One ink'), `${pct(e.halftone.amount)}%`])
    case 'surface': {
      const s = e.surface ?? DEFAULT_SURFACE
      return join([s.kind === 'image' ? (s.imageName ?? 'Image') : SURFACE_KINDS.find((k) => k.id === s.kind)?.label, `${pct(s.amount)}%`, s.relief > 0 && `Relief ${pct(s.relief)}`])
    }
    case 'tone':
      return join([
        e.exposure !== 0 && `Film exposure ${signed(e.exposure, 1)}`,
        e.fade > 0 && `Fade ${pct(e.fade)}`,
        e.shoulder > 0 && `Soft highlights ${pct(e.shoulder)}`,
        e.vignette > 0 && `Vignette ${pct(e.vignette)}`,
        e.structure > 0 && `Clarity ${pct(e.structure)}`,
      ])
    case 'colour':
      return join([
        g.mapAmount > 0 && `Palette ${pct(g.mapAmount)}`,
        g.vibrance !== 0 && `Vibrance ${signed(g.vibrance * 100)}`,
        g.warmth !== 0 && `Warmth ${signed(g.warmth * 100)}`,
        g.tint !== 0 && `Tint ${signed(g.tint * 100)}`,
      ])
    case 'stock':
      return join([e.stock.id !== 'none' ? (STOCK_BY_ID[e.stock.id]?.label ?? 'Stock') : 'Natural', e.stock.id !== 'none' && `${pct(e.stock.strength)}%`])
    case 'pop':
      return join([g.popAmount > 0 && `Changed ${pct(g.popAmount)}`, g.isolateAmount > 0 && `Rest faded ${pct(g.isolateAmount)}`, g.popKeep > 0 && g.mapAmount > 0 && 'kept from the palette'])
    case 'split':
      return join([
        g.shadowAmount > 0 && `Shadows ${pct(g.shadowAmount)}`,
        g.highlightAmount > 0 && `Light ${pct(g.highlightAmount)}`,
        acrossSet(g) && 'Across',
      ])
    case 'light':
      return join([e.halation > 0 && `Halation ${pct(e.halation)}`, e.bloom > 0 && `Bloom ${pct(e.bloom)}`])
    case 'edges':
      return join([e.rim > 0 && `Glow ${pct(e.rim)}`, e.crunch > 0 && `Crunch ${pct(e.crunch)}`])
    case 'solarize':
      return join([e.solarize > 0 && `Reverse ${pct(e.solarize)}`, e.halo > 0 && `Lines ${pct(e.halo)}`])
    case 'leaks':
      return join([`${e.leaks.spots.length} ${e.leaks.spots.length === 1 ? 'spot' : 'spots'}`, `${pct(e.leaks.amount)}%`])
    case 'grain':
      // As the sliders read: Strength on its square-root scale.
      return join([`Strength ${Math.round(Math.sqrt(b.amount) * 100)}`, b.grainScale !== 1 && `Pattern scale ${b.grainScale.toFixed(2)}×`, b.chroma < 1 && `Colour ${pct(b.chroma)}`])
    case 'dither':
      return join([DITHER_MODES.find((m) => m.id === ditherMode(e.dither))!.name, e.dither.colours === 'palette' ? 'palette colours' : `${e.dither.steps} steps`, `${pct(e.dither.amount)}%`])
    case 'pixel':
      return join([`${Math.round(e.pixelArt.pixelate)} px blocks`, (e.pixelArt.keepLines ?? 0) > 0 && `Keep lines ${pct(e.pixelArt.keepLines ?? 0)}%`])
    case 'palette': {
      const p = e.palette
      const name = p.kind === 'photo' ? `${p.colours} colours from the photo` : p.kind === 'own' ? 'Your own' : FIXED_PALETTES[p.kind].label
      return join([name, p.match === 'brightness' ? 'By brightness' : 'Nearest colour', `${pct(p.amount)}%`])
    }
    case 'streaks':
      return e.streaks.shapes.length
        ? join([`${e.streaks.shapes.length} ${e.streaks.shapes.length === 1 ? 'streak' : 'streaks'}`, `${pct(e.streaks.amount)}%`])
        : 'No streaks yet'
    case 'glass': {
      const glass = e.glass
      return glass ? join([cap(glass.kind), `${pct(glass.amount)}%`]) : ''
    }
    case 'collage':
      return e.collage.pieces.length ? `${e.collage.pieces.length} ${e.collage.pieces.length === 1 ? 'piece' : 'pieces'}` : 'No pieces yet'
    case 'lighting': {
      const n = e.lighting?.lights.filter((l) => l.enabled !== false).length ?? 0
      return n ? `${n} ${n === 1 ? 'light' : 'lights'}` : 'No lights yet'
    }
    case 'copy': {
      const items = (e.repeat?.items ?? []).filter((r) => r.tool === 'copy' && r.enabled && !!r.source && e.masks.some((m) => m.id === r.source))
      if (!items.length) return 'Nothing to copy yet'
      const n = items.reduce((k, r) => k + (r.free?.length ?? 0), 0)
      return `${items.length === 1 ? '1 part' : `${items.length} parts`}, ${n} ${n === 1 ? 'copy' : 'copies'}`
    }
    case 'repeat': {
      const items = (e.repeat?.items ?? []).filter((r) => r.tool !== 'copy' && r.enabled && !!r.source && e.masks.some((m) => m.id === r.source))
      if (!items.length) return 'Nothing to copy yet'
      if (items.length > 1) return `${items.length} repeats, ${items.reduce((n, r) => n + repeatCopyCount(r), 0)} copies`
      const r = items[0]
      const n = repeatCopyCount(r)
      const where = REPEAT_WHERE[repeatKind(r)]
      return `${n} ${n === 1 ? 'copy' : 'copies'} ${where}`
    }
    case 'recolour': {
      // Its parts in use: a mask that is there, or a Repeat's or Copy's copies that are.
      const items = (e.recolour?.items ?? []).filter((it) => it.enabled && (it.of ? (e.repeat?.items ?? []).some((r) => r.id === it.of!.repeat) : e.masks.some((m) => m.id === it.source)))
      if (!items.length) return 'Nothing recoloured yet'
      const kept = items.filter((it) => it.mode === 'asShot').length
      const changed = items.length - kept
      return join([changed > 0 && `${changed} ${changed === 1 ? 'part' : 'parts'} recoloured`, kept > 0 && `${kept} kept as shot`])
    }
    case 'kaleido': {
      const k = e.kaleido
      if (!k) return ''
      return join([
        `${k.copies} slices`,
        k.mirror && 'mirrored',
        k.rings > 1 && `${k.rings} rings`,
        k.rings > 1 && k.twist !== 0 && `twist ${signed(k.twist)}°`,
      ])
    }
    case 'border':
      return join([`Width ${pct(b.border.width)}`, b.border.bottomExtra > 0 && 'deeper at the foot'])
    case 'dust':
      return join([`${pct(e.defects.strength)}%`, e.defects.scratches > 0 && 'scratches'])
    case 'surge':
      return join([`${e.surge.count} marks`, `${pct(e.surge.strength)}%`])
  }
}

/**
 * Whether a module switched on still needs something done before it shows:
 * a streak drawn, a light placed, a piece chosen. Switched on, such a
 * module opens to show where to begin.
 */
export function needsSetup(id: StackModuleId, b: BlendParams): boolean {
  const s = moduleSummary(id, b)
  return /yet$/.test(s) || (id === 'glass' && !s) || (id === 'leaks' && b.effects.leaks.spots.length === 0)
}
