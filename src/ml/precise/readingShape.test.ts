import { describe, expect, it } from 'vitest'
import { chooseReading, edgeStrength, isBackground, readingShape } from './readingShape'

const W = 40
const H = 40
/** A bright sky with a dark diagonal bar (a ski) across it. */
// A little texture, as a photo's sky has.
const gray = Float32Array.from({ length: W * H }, (_, i) => 0.8 + 0.02 * Math.sin(i * 12.9898) * Math.cos(i * 78.233))
const onSki = (x: number, y: number) => Math.abs(y - (30 - x * 0.5)) < 1.5 && x > 8 && x < 36
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (onSki(x, y)) gray[y * W + x] = 0.1
const edges = edgeStrength(gray, W, H)
const mask = (f: (x: number, y: number) => boolean) => {
  const m = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = f(x, y) ? 1 : 0
  return m
}
const area = (m: Uint8Array) => m.reduce((a, v) => a + v, 0) / m.length

describe('chooseReading', () => {
  const ski = mask(onSki)
  const blob = mask((x, y) => (x - 22) ** 2 + (y - 8) ** 2 < 25) // a patch of sky near the ski
  const sky = mask((x, y) => !onSki(x, y) && y < 34)
  const masks = [blob, ski, sky]
  const shapes = masks.map((m) => readingShape(m, W, H, edges))

  it('measures how a reading follows the photo', () => {
    expect(shapes[1].support).toBeGreaterThan(2)
    expect(shapes[0].support).toBeLessThan(1.2)
    expect(shapes[2].borders).toBe(3)
    expect(isBackground(area(sky), shapes[2])).toBe(true)
  })

  it('takes the ski for a click on it, though the sky and a patch of it are rated higher', () => {
    expect(chooseReading([0.15, 0.05, 0.3], masks.map(area), false, shapes)).toBe(1)
  })

  it('still takes the sky when the sky is all there is', () => {
    expect(chooseReading([0.3], [area(sky)], false, [shapes[2]])).toBe(0)
  })

  it('gives the sky for a click on the sky, though a patch of it is rated higher', () => {
    expect(chooseReading([0.4, 0.38], [area(blob), area(sky)], false, [shapes[0], shapes[2]])).toBe(1)
  })

  it('leaves a box to the model', () => {
    expect(chooseReading([0.15, 0.05, 0.3], masks.map(area), true, shapes)).toBe(2)
  })

  it('keeps the old choice without shapes', () => {
    expect(chooseReading([0.5, 0.52, 0.4], [0.1, 0.2, 0.3], false)).toBe(1)
  })
})
