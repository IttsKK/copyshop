import { expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'

it('an edit copied onto a larger copy keeps its pixel scale and seed when read back', () => {
  const doc = { schemaVersion: PRESET_SCHEMA_VERSION, name: 'x', grainSource: { kind: 'procedural', id: 'p', name: 'g' }, blend: { ...DEFAULT_BLEND_PARAMS, pixelScale: 3.11, photoSeed: 3068759182 }, output: {} }
  const back = parsePreset(JSON.parse(JSON.stringify(doc)))
  expect(back.blend.pixelScale).toBe(3.11)
  expect(back.blend.photoSeed).toBe(3068759182)
  expect(parsePreset({ ...doc, blend: DEFAULT_BLEND_PARAMS }).blend.pixelScale).toBeUndefined()
})
