import { expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'

it('a crop straightened and turned by quarters keeps its turn when the edit is read back', () => {
  const crop = { enabled: true, x: 0.1, y: 0.1, width: 0.7, height: 0.6, aspect: 'free' as const, turned: false, angle: 7.2, quarter: 3 }
  const doc = { schemaVersion: PRESET_SCHEMA_VERSION, name: 'x', grainSource: { kind: 'procedural', id: 'p', name: 'g' }, blend: { ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, crop } }, output: {} }
  const back = parsePreset(JSON.parse(JSON.stringify(doc))).blend.effects.crop
  expect(back).toMatchObject({ angle: 7.2, quarter: 3 })
  const straight = parsePreset(JSON.parse(JSON.stringify({ ...doc, blend: { ...doc.blend, effects: { ...doc.blend.effects, crop: { ...crop, angle: 0, quarter: 0 } } } }))).blend.effects.crop
  expect(straight.angle).toBeUndefined()
  expect(straight.quarter).toBeUndefined()
})
