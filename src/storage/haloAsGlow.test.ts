import { expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'

const doc = (blend: Record<string, unknown>) => ({
  schemaVersion: PRESET_SCHEMA_VERSION,
  name: 'x',
  grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
  blend,
  output: {},
})

const mask = { id: 'm1', name: 'Mask 1', outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }
const { edges: _e, solarize: _s, ...oldModules } = DEFAULT_BLEND_PARAMS.modules

it('halo lines from before Solarize had a switch keep Glow’s mask and switch (PA255245, Nov 4)', () => {
  const old = parsePreset(doc({ modules: { ...oldModules, light: false }, effects: { halo: 0.2, masks: [mask], maskUse: { light: { ids: ['m1'], mode: 'only' } } } }))
  expect(old.blend.effects.maskUse.solarize).toEqual({ ids: ['m1'], mode: 'only' })
  expect(old.blend.modules.solarize).toBe(false)
})

it('solarize itself, and newer edits, keep what they have', () => {
  const both = parsePreset(doc({ modules: oldModules, effects: { halo: 0.2, solarize: 0.5, masks: [mask], maskUse: { light: { ids: ['m1'], mode: 'only' } } } }))
  expect(both.blend.effects.maskUse.solarize).toBeUndefined()
  const newer = parsePreset(doc({ modules: DEFAULT_BLEND_PARAMS.modules, effects: { halo: 0.2, masks: [mask], maskUse: { light: { ids: ['m1'], mode: 'only' } } } }))
  expect(newer.blend.effects.maskUse.solarize).toBeUndefined()
})
