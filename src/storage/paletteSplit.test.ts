import { expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS, DEFAULT_DITHER } from '../engine/types'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'
import { applyPart, extractPart } from './parts'
import { inUse } from '../ui/moduleCatalog'

const doc = (effects: Record<string, unknown>) => ({
  schemaVersion: PRESET_SCHEMA_VERSION,
  name: 'x',
  grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
  blend: { modules: DEFAULT_BLEND_PARAMS.modules, effects },
  output: {},
})

const mask = { id: 'm1', name: 'Mask 1', outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }

it("an edit from before Palette left Pixel art takes its palette, its mask, and its Blend dither as Dither's", () => {
  const old = parsePreset(
    doc({
      masks: [mask],
      maskUse: { pixel: { ids: ['m1'], mode: 'exclude' } },
      pixelArt: { enabled: true, pixelate: 4, palette: 'dusk', colours: 6, amount: 0.8, dither: 0.6 },
    }),
  ).blend
  const fx = old.effects
  expect(fx.pixelArt).toEqual({ enabled: true, pixelate: 4 })
  expect(fx.palette).toEqual({ enabled: true, kind: 'dusk', colours: 6, amount: 0.8, match: 'nearest' })
  expect(fx.maskUse.palette).toEqual({ ids: ['m1'], mode: 'exclude' })
  // The same checker: ordered, on Pixel art's blocks, Spread the old strength.
  expect(fx.dither).toMatchObject({ enabled: true, amount: 1, colours: 'palette', pattern: 'ordered', pixel: 4, spread: 0.6 })
  expect(inUse('palette', old) && inUse('pixel', old) && inUse('dither', old)).toBe(true)
  // Saved and read again, it stays as it is.
  const again = parsePreset({ ...doc({}), blend: old }).blend
  expect(again.effects.palette).toEqual(fx.palette)
  expect(again.effects.dither).toEqual(fx.dither)
})

it('a Blend dither on an edit whose Dither was already stepping its tones stays on Palette, drawn as before', () => {
  const tones = { ...DEFAULT_DITHER, enabled: true, amount: 0.7, steps: 6 }
  const fx = parsePreset(doc({ dither: tones, pixelArt: { enabled: true, pixelate: 1, palette: 'gameboy', dither: 0.5 } })).blend.effects
  expect(fx.palette).toMatchObject({ kind: 'gameboy', legacyDither: 0.5 })
  expect(fx.dither).toMatchObject({ amount: 0.7, steps: 6 })
  expect(fx.dither.colours).toBeUndefined()
})

it('Pixelate on its own, or no Blend dither, changes nothing else', () => {
  const none = parsePreset(doc({})).blend.effects.dither
  const plain = parsePreset(doc({ pixelArt: { enabled: true, pixelate: 6, palette: 'off', dither: 0.6 } })).blend.effects
  expect(plain.palette.enabled).toBe(false)
  expect(plain.dither).toEqual(none)
  const flat = parsePreset(doc({ pixelArt: { enabled: true, pixelate: 1, palette: 'cga', dither: 0 } })).blend.effects
  expect(flat.palette).toMatchObject({ enabled: true, kind: 'cga' })
  expect(flat.dither).toEqual(none)
})

it('a Pixel art preset saved with a palette puts its palette on; a Palette preset its own settings only', () => {
  const blend = parsePreset(doc({})).blend
  const oldPart = { schemaVersion: PRESET_SCHEMA_VERSION, blend: { effects: { pixelArt: { enabled: true, pixelate: 3, palette: 'onebit', colours: 6, amount: 1, dither: 0.8 } } } }
  const applied = applyPart(oldPart as never, blend, { kind: 'procedural', id: 'procedural', name: 'g', params: {} } as never).blend
  expect(applied.effects.palette).toMatchObject({ enabled: true, kind: 'onebit' })
  expect(applied.effects.dither).toMatchObject({ colours: 'palette', spread: 0.8, pixel: 3 })
  const part = extractPart('palette', { ...blend, effects: { ...blend.effects, palette: { enabled: true, kind: 'neon', colours: 6, amount: 1, match: 'brightness' } } }, null)
  expect(Object.keys(part.blend.effects ?? {})).toEqual(['palette'])
})

it('keeps an edited palette with the palette it came from, and drops a "from" that makes no sense', async () => {
  const { parsePalette } = await import('./presets')
  const own = [[0, 0, 0], [0.5, 0.2, 0.3], [1, 1, 1]]
  expect(parsePalette({ enabled: true, kind: 'own', own, from: 'dusk', colours: 6, amount: 1, match: 'nearest' }, undefined)).toMatchObject({ kind: 'own', from: 'dusk' })
  expect(parsePalette({ enabled: true, kind: 'own', own, from: 'photo', colours: 6, amount: 1, match: 'nearest' }, undefined).from).toBe('photo')
  expect(parsePalette({ enabled: true, kind: 'own', own, from: 'nowhere', colours: 6, amount: 1, match: 'nearest' }, undefined).from).toBeUndefined()
  // Only an edited copy (colours of its own) says where it came from.
  expect(parsePalette({ enabled: true, kind: 'dusk', from: 'tide', colours: 6, amount: 1, match: 'nearest' }, undefined).from).toBeUndefined()
})
