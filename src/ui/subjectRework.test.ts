import { expect, it } from 'vitest'
import { DEFAULT_MASK, type MaskShape } from '../engine/types'
import { subjectRework } from './subjectRework'

const box = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.2, y: 0.9 }]
const drawn: MaskShape = { ...DEFAULT_MASK, id: 's', name: 'Subject', outline: box, owner: 'streak' }
const keyed: MaskShape = { ...drawn, key: 'darker', keyAt: 'edge', keyLevel: 0.4 }

it('the same subject, or a change it has no part in, leaves the streak where it is', () => {
  expect(subjectRework(undefined, keyed)).toBe('none')
  expect(subjectRework(keyed, keyed)).toBe('none')
  // A copy of it, as a photo opened or an undo gives: equal settings, a new object.
  expect(subjectRework(keyed, { ...keyed })).toBe('none')
  expect(subjectRework(keyed, { ...keyed, name: 'Tower' })).toBe('none')
  expect(subjectRework(keyed, { ...keyed, feather: 0.02 })).toBe('none')
})

it('a change to its key or shape moves it: at once without a key, from the photo with one', () => {
  expect(subjectRework(keyed, { ...keyed, keyLevel: 0.5 })).toBe('later')
  expect(subjectRework(drawn, { ...drawn, key: 'darker' })).toBe('later')
  expect(subjectRework(keyed, { ...keyed, key: 'off' })).toBe('later')
  const moved = box.map((p) => ({ ...p, y: p.y + 0.05 }))
  expect(subjectRework(drawn, { ...drawn, outline: moved })).toBe('drawn')
  expect(subjectRework(keyed, { ...keyed, outline: moved })).toBe('later')
})

it("a selection's streak starts round the selection, whatever its key: Limit to only says how much is held in front", () => {
  const raster = { w: 2, h: 2, runs: '0,4', x: 0, y: 0, width: 1, height: 1 }
  const sel: MaskShape = { ...drawn, raster }
  expect(subjectRework(sel, { ...sel, key: 'darker', keyAt: 'all' })).toBe('none')
  expect(subjectRework({ ...sel, key: 'darker' }, { ...sel, key: 'darker', keyLevel: 0.6 })).toBe('none')
  expect(subjectRework({ ...sel, key: 'darker' }, { ...sel, key: 'darker', raster: { ...raster, runs: '1,3' } })).toBe('selection')
})
