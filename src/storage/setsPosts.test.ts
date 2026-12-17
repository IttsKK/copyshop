import { describe, expect, it } from 'vitest'
import { freeName, nextSetName, parentOf, setParent } from './sets'
import { postFiles, withAdded, withMoved, withoutShas, newPostName, type LibraryPost } from './libraryPosts'

describe('sets', () => {
  it('names the next set after the ones beside it', () => {
    expect(nextSetName(['set 9', 'set 10', 'Originals', 'notes'])).toBe('set 11')
    expect(nextSetName(['Set3', 'Set 12'])).toBe('Set 13')
    expect(nextSetName(['trip'])).toBe('New set')
    expect(nextSetName(['New set', 'new set 2'])).toBe('New set 3')
  })

  it('never takes a name already there', () => {
    expect(freeName('a.jpg', new Set(['b.jpg']))).toBe('a.jpg')
    expect(freeName('a.jpg', new Set(['a.jpg', 'a-2.jpg']))).toBe('a-3.jpg')
  })

  it('makes a new set beside the one open, else beside the last added', () => {
    const folders = [{ path: '/P/Exports/set 9', name: 'set 9' }, { path: '/P/Other/set 2', name: 'set 2' }]
    expect(setParent({ folders, current: '/P/Exports/set 9' })).toBe('/P/Exports')
    expect(setParent({ folders, current: ':recent' })).toBe('/P/Other')
    expect(setParent({ folders: [], current: null })).toBeNull()
    expect(parentOf('/P/Exports/set 9/')).toBe('/P/Exports')
  })
})

describe('posts', () => {
  const f = (name: string) => ({ name, path: `/set/${name}`, size: 1, modified: 1 })
  const post: LibraryPost = {
    id: 'p',
    name: 'Post',
    set: '/set',
    items: [
      { path: '/set/b.jpg', sha: 'B', name: 'b.jpg' },
      { path: '/set/a.jpg', sha: 'A', name: 'a.jpg' },
      { path: '/set/gone.jpg', sha: 'G', name: 'gone.jpg' },
    ],
    updatedAt: 0,
  }

  it("keeps its own order, finds a photo renamed or written over by its export, and leaves out one that's gone", () => {
    // a.jpg renamed a-2.jpg; b.jpg written over by its export (its own SHA now the export's, the original's B).
    const files = [f('a-2.jpg'), f('b.jpg'), f('c.jpg')]
    const shas = new Map([['/set/a-2.jpg', 'A'], ['/set/b.jpg', 'Bexport'], ['/set/c.jpg', 'C']])
    const got = postFiles({ ...post, items: post.items.map((it) => (it.sha === 'B' ? { ...it, path: '/set/old-b.jpg' } : it)) }, files, shas, (s) => (s === 'Bexport' ? 'B' : s))
    expect(got.map((x) => x.name)).toEqual(['b.jpg', 'a-2.jpg'])
  })

  it('moves, adds once and takes out', () => {
    expect(withMoved(post, 0, 2).items.map((it) => it.sha)).toEqual(['A', 'G', 'B'])
    expect(withAdded(post, [{ path: '/set/a.jpg', sha: 'A', name: 'a.jpg' }, { path: '/set/c.jpg', sha: 'C', name: 'c.jpg' }]).items.map((it) => it.sha)).toEqual(['B', 'A', 'G', 'C'])
    expect(withoutShas(post, ['A']).items.map((it) => it.sha)).toEqual(['B', 'G'])
    expect(newPostName([post])).toBe('Post 2')
    expect(newPostName([])).toBe('Post')
  })
})

describe('a post sent to a phone', () => {
  it('is on the phone as it is until it changes', async () => {
    const { sentAsIs } = await import('./libraryPosts')
    const p = { id: 'p', name: 'Post', items: [], updatedAt: 100 }
    expect(sentAsIs(p, 'ph')).toBe(false)
    expect(sentAsIs({ ...p, sent: { ph: 100 } }, 'ph')).toBe(true)
    expect(sentAsIs({ ...p, sent: { ph: 100 }, updatedAt: 101 }, 'ph')).toBe(false)
    expect(sentAsIs({ ...p, sent: { other: 200 } }, 'ph')).toBe(false)
  })
})
