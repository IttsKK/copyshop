import { describe, expect, it } from 'vitest'
import { BLUR_MAX, DEFAULT_BLUR, blurOn, blurUniforms, parseBlur } from './blur'
import { parsePreset, presetToJson } from '../storage/presets'
import { STARTING_LOOK } from '../ui/looks'

describe('motion blur', () => {
  it('is off in an edit saved before it, and reads back what it was saved with', () => {
    expect(parseBlur(undefined)).toEqual(DEFAULT_BLUR)
    const b = { ...DEFAULT_BLUR, enabled: true, kind: 'zoom' as const, amount: 0.5, shape: 'area' as const, area: 'm1', sharp: 'outside' as const }
    expect(parseBlur(JSON.parse(JSON.stringify(b)))).toEqual(b)
    expect(parseBlur({ kind: 'nope', amount: 7 })).toMatchObject({ kind: 'linear', amount: 1 })
  })
  it('is on only with an amount', () => {
    expect(blurOn({ ...DEFAULT_BLUR, enabled: true })).toBe(false)
    expect(blurOn({ ...DEFAULT_BLUR, enabled: true, amount: 0.2 })).toBe(true)
  })
  it('puts its point on the photo, past a border, measured on the short side', () => {
    const photoAt = { x: 100, y: 100, width: 1000, height: 500 }
    const u = blurUniforms({ ...DEFAULT_BLUR, amount: 1, x: 0.25, y: 0.5 }, { width: 1000, height: 500 }, photoAt, photoAt, 500)
    expect(u.centre).toEqual([250, 250])
    expect(u.length).toBeCloseTo(BLUR_MAX.length * 500)
    expect(u.dir[0]).toBeCloseTo(1)
  })
  it('keeps an area sharp only when it is sharp inside', () => {
    const p = { width: 100, height: 100 }
    const f = { x: 0, y: 0, ...p }
    expect(blurUniforms({ ...DEFAULT_BLUR, shape: 'area', area: 'a' }, p, f, f, 100, 0, true).keepOut).toBe(1)
    expect(blurUniforms({ ...DEFAULT_BLUR, shape: 'area', area: 'a', sharp: 'outside' }, p, f, f, 100, 0, true).keepOut).toBe(0)
  })
  it('loads in a saved edit', () => {
    const doc = structuredClone(STARTING_LOOK.doc)
    expect(parsePreset(JSON.parse(presetToJson(doc))).blend.effects.blur.enabled).toBe(false)
    doc.blend.effects.blur = { ...DEFAULT_BLUR, enabled: true, kind: 'spin', amount: 0.3, shape: 'spot' }
    expect(parsePreset(JSON.parse(presetToJson(doc))).blend.effects.blur).toMatchObject({ enabled: true, kind: 'spin', amount: 0.3, shape: 'spot' })
  })
})
