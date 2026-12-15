import { describe, expect, it } from 'vitest'
import { embedRecipe, jpegHeadRecipe, type Recipe } from './recipe'
import { STARTING_LOOK } from '../ui/looks'

// The smallest JPEG that embedRecipe accepts: SOI, an Exif-sized APP1, then image data.
function jpeg(): Blob {
  const app1 = new Uint8Array(4 + 30000)
  app1.set([0xff, 0xe1, (30002 >> 8) & 0xff, 30002 & 0xff])
  const rest = new Uint8Array(200000).fill(0x55)
  rest.set([0xff, 0xda, 0x00, 0x02])
  return new Blob([new Uint8Array([0xff, 0xd8]), app1, rest], { type: 'image/jpeg' })
}

const recipe: Recipe = { v: 1, doc: STARTING_LOOK.doc as Recipe['doc'], original: { name: 'PA255245.jpg', size: 327000, sha256: 'a'.repeat(64) } }

describe('jpegHeadRecipe', () => {
  it('finds the original in the first bytes of an export', async () => {
    const out = new Uint8Array(await (await embedRecipe(jpeg(), recipe)).arrayBuffer())
    expect(jpegHeadRecipe(out.subarray(0, 160 * 1024))?.original.sha256).toBe('a'.repeat(64))
  })
  it('is null for a JPEG without one, or one cut off', async () => {
    expect(jpegHeadRecipe(new Uint8Array(await jpeg().arrayBuffer()))).toBeNull()
    const out = new Uint8Array(await (await embedRecipe(jpeg(), recipe)).arrayBuffer())
    expect(jpegHeadRecipe(out.subarray(0, 300))).toBeNull()
  })
})
