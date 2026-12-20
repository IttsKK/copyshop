import { describe, expect, it } from 'vitest'
import { DEFAULT_PRISM, PRISM_FRAGMENT, prismPad, prismReach } from './extras'
import { FRAGMENT_SHADER } from './shaders'

// Prism is drawn over the finished look (GrainEngine.drawPrism): these pin
// how far past a zoomed picture's edge the look is drawn for it to read.
describe('prismPad', () => {
  const prism = { ...DEFAULT_PRISM, enabled: true, split: 1 }
  const photo = { x: 0, y: 0, width: 4000, height: 3000 }

  it('reads half the split each way: 1.5% of the short side at split 1', () => {
    expect(prismReach(prism, photo)).toBeCloseTo(45)
  })

  it('draws nothing extra when the whole photo is shown', () => {
    expect(prismPad(prism, photo, photo, 1000, 750, 8192)).toEqual({ l: 0, r: 0, t: 0, b: 0 })
  })

  it('draws past each edge that is inside the photo, in output pixels', () => {
    // 100%: a margin of the reach (plus a pixel to read between).
    const at100 = prismPad(prism, photo, { x: 1000, y: 1000, width: 800, height: 600 }, 800, 600, 8192)
    expect(at100).toEqual({ l: 47, r: 47, t: 47, b: 47 })
    // 200%: twice as many output pixels.
    const at200 = prismPad(prism, photo, { x: 1000, y: 1000, width: 400, height: 300 }, 800, 600, 8192)
    expect(at200.l).toBe(93)
  })

  it('stops at the photo: no margin where it ends, a short one near it', () => {
    const pad = prismPad(prism, photo, { x: 0, y: 10, width: 800, height: 600 }, 800, 600, 8192)
    expect(pad.l).toBe(0)
    expect(pad.t).toBe(11)
  })

  it('a border: the photo sits inside the print, and the paper needs no margin', () => {
    const inPrint = { x: 200, y: 200, width: 4000, height: 3000 }
    expect(prismPad(prism, inPrint, { x: 0, y: 0, width: 4400, height: 3400 }, 1100, 850, 8192)).toEqual({ l: 0, r: 0, t: 0, b: 0 })
  })

  it('stays within the largest size the GPU draws', () => {
    const pad = prismPad(prism, photo, { x: 1000, y: 1000, width: 800, height: 600 }, 800, 600, 840)
    expect(pad.l + pad.r).toBeLessThanOrEqual(40)
    expect(pad.t + pad.b).toBe(94)
  })
})

describe('Prism over the look', () => {
  it('the main pass hands Prism the picture before its grain (a second draw, to one output: uUnderOut)', () => {
    expect(FRAGMENT_SHADER).toContain('outColor = vec4(clamp(uUnderOut == 1 ? encodedBase : result, 0.0, 1.0), 1.0);')
  })

  it('splits the picture before the grain and puts the grain back over it', () => {
    expect(PRISM_FRAGMENT).toContain('uFinished')
    expect(PRISM_FRAGMENT).toContain('finished - src.rgb')
  })
})
