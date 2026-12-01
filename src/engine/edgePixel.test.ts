import { describe, expect, it } from 'vitest'
import { DEFAULT_DITHER, DEFAULT_PIXEL_ART, edgePixelSize } from './types'

const photo = { width: 3000, height: 2000 }
const fx = (pixelArt = {}, dither = {}) => ({ pixelArt: { ...DEFAULT_PIXEL_ART, ...pixelArt }, dither: { ...DEFAULT_DITHER, ...dither } })

describe('the Pixel edge pixel size', () => {
  it("starts at Pixel art's blocks, then the dither's pixel dots", () => {
    expect(edgePixelSize({}, fx({ enabled: true, pixelate: 6 }, { enabled: true, amount: 1, pixel: 4 }), photo)).toBe(6)
    expect(edgePixelSize({}, fx({}, { enabled: true, amount: 1, pixel: 4 }), photo)).toBe(4)
  })
  it('ignores modules that are off or make no pixels', () => {
    expect(edgePixelSize({}, fx({ enabled: false, pixelate: 6 }, { enabled: false, amount: 1, pixel: 4 }), photo)).toBe(12)
    expect(edgePixelSize({}, fx({}, { enabled: true, amount: 1, pixel: 1 }), photo)).toBe(12)
  })
  it('keeps its own size once one is set', () => {
    expect(edgePixelSize({ pixel: 9 }, fx({ enabled: true, pixelate: 6 }), photo)).toBe(9)
  })
})
