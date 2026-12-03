import { expect, it } from 'vitest'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'

it('a streak whose subject mask is gone becomes a drawn streak, its shape kept', () => {
  const outline = [{ x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.6, y: 0.9 }]
  const doc = parsePreset({
    schemaVersion: PRESET_SCHEMA_VERSION,
    name: 'x',
    grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
    blend: { effects: { masks: [], streaks: { enabled: true, shapes: [{ mode: 'trail', outline, maskIds: ['gone'], maskMode: 'exclude', subject: { mask: 'gone', inset: 0.008 } }] } } },
    output: {},
  })
  const sh = doc.blend.effects.streaks.shapes[0]
  expect(sh.subject).toBeUndefined()
  expect(sh.maskIds).toEqual([])
  expect(sh.maskMode).toBe('off')
  expect(sh.outline).toEqual(outline)
})
