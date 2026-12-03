import { expect, it } from 'vitest'
import { aroundValues, channelWeights, hueName, keyValue, packKeyColour } from './keyValue'

it('a key on a colour: like it in sun and shade, not like other hues of the same brightness', () => {
  const green: [number, number, number] = [0.3, 0.5, 0.25]
  const v = (c: number[]) => keyValue(c[0], c[1], c[2], 'colour', green)
  expect(v(green)).toBe(1)
  expect(v([0.2, 0.34, 0.17])).toBeGreaterThan(v([0.43, 0.38, 0.5]))
  expect(v([0.2, 0.34, 0.17])).toBeGreaterThan(0.75)
  expect(v([0.5, 0.36, 0.3])).toBeLessThan(0.75)
})

it('brightness and blue keys read as before', () => {
  expect(keyValue(1, 1, 1, 'brightness', undefined)).toBeCloseTo(1)
  expect(keyValue(0.2, 0.4, 0.9, 'blue', undefined)).toBe(0.9)
  expect(packKeyColour([1, 0.5, 0])).toBe(255 * 65536 + 128 * 256)
})

it('a colour key reads that colour\'s channel: blue is the blue channel, red the red', () => {
  expect(channelWeights(undefined)).toEqual([0, 0, 1])
  expect(channelWeights([0, 0, 1])).toEqual([0, 0, 1])
  expect(keyValue(0.2, 0.4, 0.9, 'blue', [0, 0, 1])).toBeCloseTo(0.9)
  expect(keyValue(0.7, 0.4, 0.1, 'blue', [1, 0.1, 0.1])).toBeCloseTo(0.7)
  // A dull navy picked off a photo is mostly its blue.
  const [r, g, b] = channelWeights([0.27, 0.32, 0.41])
  expect(r).toBe(0)
  expect(b).toBeGreaterThan(0.7)
  expect(g + b).toBeCloseTo(1)
  // A grey has no colour: brightness.
  expect(hueName([0.5, 0.5, 0.5])).toBe('brightness')
  expect(hueName([0.9, 0.2, 0.1])).toBe('red')
  expect(hueName([0.2, 0.6, 0.2])).toBe('green')
  expect(hueName(undefined)).toBe('blue')
})

it('Around it: a thin dark line reads darker than round it, a broad dark patch does not', () => {
  const w = 120
  const h = 60
  const px = new Uint8ClampedArray(w * h * 4).fill(200)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      // A one-pixel line at x 30 on light sky; a dark field from x 70 on.
      const v = x === 30 || x >= 70 ? 80 : 200
      px[i] = px[i + 1] = px[i + 2] = v
    }
  const a = aroundValues(px, w, h, 10)
  expect(a[30 * w + 30]).toBeLessThan(0.3)
  expect(a[30 * w + 100]).toBeCloseTo(0.5, 1)
  expect(a[30 * w + 10]).toBeCloseTo(0.5, 1)
})
