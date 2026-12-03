import { expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import { PRESET_SCHEMA_VERSION, parsePreset } from './presets'
import { inUse } from '../ui/moduleCatalog'

const doc = (blend: Record<string, unknown>) => ({
  schemaVersion: PRESET_SCHEMA_VERSION,
  name: 'x',
  grainSource: { kind: 'procedural', id: 'procedural', name: 'g', params: {} },
  blend,
  output: {},
})

const mask = { id: 'm1', name: 'Mask 1', outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }

it('an edit from before Film stock, Colour pop and Split tone left Colour keeps its switch and mask on them', () => {
  const old = parsePreset(
    doc({
      modules: { ...DEFAULT_BLEND_PARAMS.modules, colour: false, stock: undefined, pop: undefined, split: undefined },
      effects: {
        masks: [mask],
        maskUse: { colour: { ids: ['m1'], mode: 'only' } },
        stock: { id: 'expired', strength: 1, keepTone: 0 },
        grade: { shadowAmount: 0.4, isolateAmount: 0.5 },
      },
    }),
  )
  const m = old.blend.modules
  expect([m.colour, m.stock, m.pop, m.split]).toEqual([false, false, false, false])
  const use = old.blend.effects.maskUse
  for (const s of ['stock', 'pop', 'split'] as const) expect(use[s]).toEqual({ ids: ['m1'], mode: 'only' })
  expect(old.blend.effects.splitGrade).toBe(true)
})

it('an edit made since keeps Colour masked on its own', () => {
  const now = parsePreset(
    doc({
      modules: DEFAULT_BLEND_PARAMS.modules,
      effects: { masks: [mask], maskUse: { colour: { ids: ['m1'], mode: 'only' } }, splitGrade: true, stock: { id: 'expired', strength: 1, keepTone: 0 } },
    }),
  )
  expect(now.blend.effects.maskUse.stock).toBeUndefined()
  expect(inUse('stock', now.blend)).toBe(true)
  expect(inUse('colour', now.blend)).toBe(false)
})

it('Across is read back as it was saved', () => {
  const across = { line: { x0: 0.2, y0: 0, x1: 0.4, y1: 1 }, start: { source: 'manual', colour: [0.3, 0.5, 0.95] }, startAmount: 0.5, end: { source: 'manual', colour: [0.3, 0.75, 0.35] }, endAmount: 0.3 }
  const back = parsePreset(doc({ effects: { grade: { across } } }))
  expect(back.blend.effects.grade.across).toEqual(across)
  expect(inUse('split', back.blend)).toBe(true)
})
