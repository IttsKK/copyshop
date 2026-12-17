import { describe, expect, it } from 'vitest'
import { headerLongSide } from './photoLong'
import { atSmall, grainAtLeastAPixel } from '../ui/RecipeThumb'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'

const jpeg = (w: number, h: number, withExifThumb = false): Blob => {
  const parts: number[] = [0xff, 0xd8]
  if (withExifThumb) {
    // APP1 holding a small JPEG's frame header: skipped whole.
    const inner = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x78, 0x00, 0xa0, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...inner]
    parts.push(0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body)
  }
  parts.push(0xff, 0xc4, 0x00, 0x04, 0x00, 0x00)
  parts.push(0xff, 0xc2, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1)
  parts.push(0xff, 0xda, 0x00, 0x08, 0, 0, 0, 0, 0, 0)
  return new Blob([new Uint8Array(parts)])
}

describe('headerLongSide', () => {
  it('reads a JPEG frame header past an EXIF thumbnail', async () => {
    expect(await headerLongSide(jpeg(6000, 4000))).toBe(6000)
    expect(await headerLongSide(jpeg(3000, 4500, true))).toBe(4500)
  })
  it('reads a PNG header', async () => {
    const b = new Uint8Array(32)
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(b.buffer).setUint32(16, 1200)
    new DataView(b.buffer).setUint32(20, 1800)
    expect(await headerLongSide(new Blob([b]))).toBe(1800)
  })
  it('is null for anything else', async () => {
    expect(await headerLongSide(new Blob([new Uint8Array(64)]))).toBeNull()
  })
})

describe('atSmall', () => {
  it('draws pixel-sized things as small as on the photo', () => {
    expect(atSmall(DEFAULT_BLEND_PARAMS, 1600, 6400).pixelScale).toBeCloseTo(0.25)
    expect(atSmall({ ...DEFAULT_BLEND_PARAMS, pixelScale: 2 }, 1600, 6400).pixelScale).toBeCloseTo(0.5)
  })
  it('leaves it alone without the photo size or when not smaller', () => {
    expect(atSmall(DEFAULT_BLEND_PARAMS, 1600)).toBe(DEFAULT_BLEND_PARAMS)
    expect(atSmall(DEFAULT_BLEND_PARAMS, 1600, 1200)).toBe(DEFAULT_BLEND_PARAMS)
  })
})

describe('grainAtLeastAPixel', () => {
  it('keeps grain at one pixel of the render at least', () => {
    // A 640 copy of a 5760 photo rendered at 1680: one render pixel is 0.38 of the copy's.
    const p = atSmall({ ...DEFAULT_BLEND_PARAMS, grainScale: 1.5 }, 640, 5760)
    const g = grainAtLeastAPixel(p, 1680 / 640)
    expect(g.grainScale * g.pixelScale!).toBeCloseTo((0.85 * 640) / 1680)
    expect(grainAtLeastAPixel({ ...DEFAULT_BLEND_PARAMS, grainScale: 2 }, 1).grainScale).toBe(2)
  })
})
