import { describe, expect, it } from 'vitest'
import { parsePreset, presetToJson } from './presets'
import { DEFAULT_REPEAT } from '../engine/repeatParams'
import { STARTING_LOOK } from '../ui/looks'

describe("Repeat's copies kept out of the Glow", () => {
  it('keeps the setting through a save and open, and leaves older repeats with the glow on them', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    const item = { ...DEFAULT_REPEAT, id: 'r1', enabled: true, source: 'm', layout: 'grid' as const, across: 3, up: 0 }
    doc.blend.effects.repeat = { enabled: true, items: [{ ...item, glowOff: true }, item] }
    const back = parsePreset(JSON.parse(presetToJson(doc))).blend.effects.repeat!.items
    expect(back[0].glowOff).toBe(true)
    expect(back[1].glowOff).toBeUndefined()
  })
})
