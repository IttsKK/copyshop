import { describe, expect, it } from 'vitest'
import { besideOf } from './copyPlace'

describe('a copy added in Copy', () => {
  const box = { width: 0.2, height: 0.3 }
  it('goes clear of the last one, to its right', () => {
    const at = besideOf({ x: 0.3, y: 0.5, scale: 0.5 }, box)
    // The last is 0.1 wide: the new one starts past its edge.
    expect(at.x - 0.3).toBeGreaterThanOrEqual(0.1)
    expect(at.y).toBe(0.5)
  })
  it('with no room on the right, goes to the left of the row below, or above at the bottom', () => {
    const below = besideOf({ x: 0.9, y: 0.3, scale: 1 }, box)
    expect(below.x).toBeLessThan(0.2)
    expect(below.y - 0.3).toBeGreaterThanOrEqual(0.3)
    const above = besideOf({ x: 0.9, y: 0.85, scale: 1 }, box)
    expect(0.85 - above.y).toBeGreaterThanOrEqual(0.3)
  })
})
