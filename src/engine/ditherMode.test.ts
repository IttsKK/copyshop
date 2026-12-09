import { describe, expect, it } from 'vitest'
import { DITHER_MODES, LINES_FROM, ditherMode, oldRandomPixels, spreadRange, withDitherMode } from './ditherMode'
import { DEFAULT_DITHER, type DitherParams } from './types'

const d = (p: Partial<DitherParams>): DitherParams => ({ ...DEFAULT_DITHER, ...p })

describe("Dither's modes", () => {
  it('finds every older edit a mode, from the settings it was made with', () => {
    expect(ditherMode(d({ pattern: 'grain', pixel: 1 }))).toBe('stipple')
    expect(ditherMode(d({ pattern: 'grain', pixel: 1, clumps: 2.5 }))).toBe('clumps')
    expect(ditherMode(d({ pattern: 'ordered', pixel: 1, spread: 0.6 }))).toBe('ordered')
    expect(ditherMode(d({ pattern: 'ordered', pixel: 1, spread: 2 }))).toBe('lines')
    expect(ditherMode(d({ pattern: 'ordered', pixel: 4 }))).toBe('pixel')
    // Random pixels, no mode of their own now: shown as Pixel, drawn as before.
    expect(ditherMode(d({ pattern: 'grain', pixel: 4 }))).toBe('pixel')
    expect(oldRandomPixels(d({ pattern: 'grain', pixel: 4 }))).toBe(true)
    expect(oldRandomPixels(d({ pattern: 'ordered', pixel: 4 }))).toBe(false)
  })

  it('picking a mode makes it that mode, and picking it again changes nothing', () => {
    const start = d({ pattern: 'grain', pixel: 1, spread: 0.8 })
    for (const { id } of DITHER_MODES) {
      const once = withDitherMode(start, id)
      expect(ditherMode(once)).toBe(id)
      expect(withDitherMode(once, id)).toEqual(once)
    }
  })

  it('keeps what fits the new mode', () => {
    expect(withDitherMode(d({ pattern: 'ordered', pixel: 1, spread: 0.9 }), 'pixel')).toMatchObject({ pixel: 4, spread: 0.9 })
    expect(withDitherMode(d({ pattern: 'ordered', pixel: 6 }), 'pixel').pixel).toBe(6)
    expect(withDitherMode(d({ pattern: 'grain', pixel: 1, clumps: 3 }), 'clumps').clumps).toBe(3)
    // Old random pixels picked as Pixel: ordered, their size kept.
    expect(withDitherMode(d({ pattern: 'grain', pixel: 5 }), 'pixel')).toMatchObject({ pattern: 'ordered', pixel: 5 })
  })

  it("Spread's range never crosses into the other ordered mode", () => {
    for (const mode of ['ordered', 'lines'] as const) {
      const [lo, hi] = spreadRange(mode)
      for (const spread of [lo, hi]) expect(ditherMode(d({ pattern: 'ordered', pixel: 1, spread }))).toBe(mode)
    }
    expect(spreadRange('lines')[0]).toBe(LINES_FROM)
  })
})
