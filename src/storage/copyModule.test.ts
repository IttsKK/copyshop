import { describe, expect, it } from 'vitest'
import { parsePreset, parseRepeatModule, presetToJson } from './presets'
import { DEFAULT_REPEAT, itemModuleOn, newCopyItem, repeatsActive, type RepeatModule } from '../engine/repeatParams'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import { inUse, startModule, stopModule } from '../ui/moduleCatalog'
import { STARTING_LOOK } from '../ui/looks'

const freeItem = { ...DEFAULT_REPEAT, id: 'r1', enabled: true, source: 'm', layout: 'free', free: [{ x: 0.3, y: 0.5, scale: 0.6, turn: 0 }] }
const gridItem = { ...DEFAULT_REPEAT, id: 'r2', enabled: true, source: 'm', layout: 'grid', across: 3, up: 0 }

describe('Copy (placed by hand), apart from Repeat', () => {
  it("reads a repeat placed by hand as Copy's, switched on as Repeat was", () => {
    const m = parseRepeatModule({ enabled: true, items: [freeItem, gridItem] })
    expect(m.items[0].tool).toBe('copy')
    expect(m.items[1].tool).toBeUndefined()
    expect(m.copiesOn).toBe(true)
    expect(m.enabled).toBe(true)
  })

  it('reads copies placed before Free as Copy too', () => {
    const m = parseRepeatModule({ enabled: true, items: [{ ...DEFAULT_REPEAT, id: 'p', enabled: true, source: 'm', layout: 'placed', placed: [{ x: 0.2, y: 0.5 }] }] })
    expect(m.items[0]).toMatchObject({ tool: 'copy', layout: 'free' })
    expect(m.copiesOn).toBe(true)
  })

  it("keeps Copy's own switch as saved, and gives nothing Copy's that isn't placed by hand", () => {
    expect(parseRepeatModule({ enabled: true, copiesOn: false, items: [{ ...freeItem, tool: 'copy' }] }).copiesOn).toBe(false)
    expect(parseRepeatModule({ enabled: true, items: [{ ...gridItem, tool: 'copy' }] }).items[0].tool).toBeUndefined()
    expect(parseRepeatModule({ enabled: true, items: [gridItem] }).copiesOn).toBeUndefined()
  })

  it('keeps each copy’s colour through a save and open', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    const item = { ...newCopyItem('c1'), source: 'm', free: [{ x: 0.4, y: 0.5, scale: 0.5, turn: 10, colour: [0.9, 0.2, 0.1] as [number, number, number], colourAmount: 0.6 }, { x: 0.7, y: 0.5, scale: 0.5, turn: 0 }] }
    doc.blend.effects.repeat = { enabled: false, copiesOn: true, items: [item] }
    const back = parsePreset(JSON.parse(presetToJson(doc))).blend.effects.repeat!
    expect(back.copiesOn).toBe(true)
    expect(back.items[0].tool).toBe('copy')
    expect(back.items[0].free?.[0]).toMatchObject({ colour: [0.9, 0.2, 0.1], colourAmount: 0.6 })
    expect(back.items[0].free?.[1].colour).toBeUndefined()
  })

  it("each module's switch draws only its own items", () => {
    const mod: RepeatModule = { enabled: true, copiesOn: false, items: [{ ...freeItem, tool: 'copy' } as never, gridItem as never] }
    const ids = ['m']
    expect(itemModuleOn(mod, mod.items[0])).toBe(false)
    expect(itemModuleOn(mod, mod.items[1])).toBe(true)
    expect(repeatsActive(mod, ids, 'repeat')).toBe(true)
    expect(repeatsActive(mod, ids, 'copy')).toBe(false)
    const copyOnly = { ...mod, enabled: false, copiesOn: true }
    expect(repeatsActive(copyOnly, ids, 'repeat')).toBe(false)
    expect(repeatsActive(copyOnly, ids, 'copy')).toBe(true)
    expect(repeatsActive(copyOnly, ids)).toBe(true)
  })

  it('switches Copy without touching Repeat', () => {
    const b = { ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, repeat: { enabled: true, items: [] } } }
    const withCopy = startModule('copy', b)
    expect(inUse('copy', withCopy)).toBe(true)
    expect(inUse('repeat', withCopy)).toBe(true)
    const repeatOff = stopModule('repeat', withCopy)
    expect(inUse('copy', repeatOff)).toBe(true)
    expect(inUse('repeat', repeatOff)).toBe(false)
  })
})
