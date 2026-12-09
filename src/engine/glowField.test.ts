import { describe, expect, it } from 'vitest'
import { glowField, glowProfile } from './GrainEngine'
import { withLighting, DEFAULT_LIGHT, type LightShape } from './lighting'
import { DEFAULT_BLEND_PARAMS } from './types'

describe("a light's even glow", () => {
  it('is full at the edge and fades to nothing at its reach, with or without the tail', () => {
    for (const tail of [false, true]) {
      const t = glowProfile(tail)
      expect(t[0]).toBeCloseTo(1, 2)
      expect(t[255]).toBeLessThan(0.02)
      for (let j = 1; j < 256; j++) expect(t[j]).toBeLessThanOrEqual(t[j - 1] + 1e-6)
    }
  })

  it('goes by distance from the edge: as bright beside a small part as beside a big one', () => {
    // A layer 100 across over a box 0..1: a big block on the left, a small one (a head) on the right.
    const size = 100
    const src = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const big = x >= 10 && x < 50 && y >= 30 && y < 70
        const small = x >= 70 && x < 76 && y >= 47 && y < 53
        if (big || small) src[(y * size + x) * 4] = 255
      }
    const out = glowField(src, size, [0, 0, 1], { left: 0, top: 0, side: 1 }, 0.2, true)
    const at = (x: number, y: number) => out[(y * size + x) * 4] / 255
    // 5 cells above the big block's top edge and above the small one's: the same.
    expect(Math.abs(at(30, 25) - at(73, 42))).toBeLessThan(0.06)
    expect(at(30, 25)).toBeGreaterThan(0.2)
    // Past the reach: none.
    expect(at(30, 2)).toBe(0)
  })

  it('reaches the shader only for a light with a glow, and saved lights without it stay by size', () => {
    const light = (patch: Partial<LightShape>): LightShape => ({ ...DEFAULT_LIGHT, id: 'l', name: 'L', outline: [], mask: 'm', glow: 0.1, ...patch })
    const spots = (l: LightShape) => withLighting({ ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, lighting: { enabled: true, lights: [l] } } }).effects.leaks.spots
    expect(spots(light({ even: 0.6 }))[0].even).toBe(0.6)
    expect(spots(light({}))[0].even).toBeUndefined()
    expect(spots(light({ even: 0.6, glow: undefined }))[0].even).toBeUndefined()
  })
})
