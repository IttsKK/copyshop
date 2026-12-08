/**
 * Which of Segment Anything's readings a click meant. Clicked on something
 * thin against the sky (a ski), it can rate the sky highest, and a speck of
 * sky round the click next; the ski itself lowest (Dec 7: 0.30, 0.15, 0.05).
 * So, for a click, where one reading is plainly a thing (its outline on the
 * photo's edges, not across the photo to its sides), the background and any
 * reading whose outline runs through flat parts of the photo (a patch of sky
 * has no edge of its own) are set aside. A click on the sky, with no thing
 * among its readings, still gets the sky.
 */

/** How a reading sits in the photo: how strongly its outline follows the photo's edges (1: as strong as the photo's average), and how many of the photo's sides it reaches. */
export interface ReadingShape {
  support: number
  borders: number
}

/** The photo's edge strength at each cell (gray 0..1), and its mean: worked out once per photo or part. */
export function edgeStrength(gray: Float32Array, w: number, h: number): { grad: Float32Array; mean: number } {
  const grad = new Float32Array(w * h)
  let sum = 0
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = gray[i + 1] - gray[i - 1]
      const gy = gray[i + w] - gray[i - w]
      const v = Math.sqrt(gx * gx + gy * gy)
      grad[i] = v
      sum += v
    }
  return { grad, mean: sum / Math.max(1, (w - 2) * (h - 2)) }
}

export function readingShape(mask: Uint8Array, w: number, h: number, edges: { grad: Float32Array; mean: number }): ReadingShape {
  let s = 0
  let n = 0
  let top = 0
  let bottom = 0
  let left = 0
  let right = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!mask[i]) continue
      if (y === 0) top = 1
      if (y === h - 1) bottom = 1
      if (x === 0) left = 1
      if (x === w - 1) right = 1
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue
      // On its outline: a cell of it beside one that isn't.
      if (mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]) continue
      s += edges.grad[i]
      n++
    }
  return { support: n ? s / n / Math.max(edges.mean, 1e-6) : 0, borders: top + bottom + left + right }
}

/** A reading that is the photo's background: across three of its sides, or two and most of it. */
export const isBackground = (area: number, shape: ReadingShape | undefined) => !!shape && (shape.borders >= 3 || (shape.borders >= 2 && area > 0.5))

/** An outline this weak runs through flat parts of the photo; one this strong follows its edges. */
const FLAT = 1.2
const FOLLOWS = 2

/**
 * The reading to use: the one the model rates highest (never one that is
 * most of the picture); with clicks, of two it rates about the same, the
 * larger, the background and flat-edged readings set aside while another is
 * left. A box says what is meant: the highest rated.
 */
export function chooseReading(scores: number[], areas: number[], boxed: boolean, shapes?: ReadingShape[]): number {
  let pool = scores.map((_, i) => i).filter((i) => areas[i] < 0.85)
  if (!pool.length) pool = scores.map((_, i) => i)
  // Only where one of them is plainly a thing (not the background, its outline on the photo's edges):
  // the sky clicked on purpose (to streak it) is still the sky.
  if (!boxed && shapes && pool.some((i) => !isBackground(areas[i], shapes[i]) && shapes[i].support >= FOLLOWS))
    pool = pool.filter((i) => !isBackground(areas[i], shapes[i]) && shapes[i].support >= FLAT)
  const top = Math.max(...pool.map((i) => scores[i]))
  if (boxed) return pool.find((i) => scores[i] === top)!
  return pool.filter((i) => scores[i] >= top - 0.05).sort((a, b) => areas[b] - areas[a])[0]
}
