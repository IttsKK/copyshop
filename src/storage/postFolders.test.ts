import { describe, expect, it, vi } from 'vitest'

const rows = new Map<string, unknown>()
vi.mock('./db', () => ({
  LIBRARY_STORE: 'library',
  get: async (_: string, id: string) => structuredClone(rows.get(id)),
  put: async (_: string, rec: { id: string }) => void rows.set(rec.id, structuredClone(rec)),
  newId: (p: string) => `${p}_1`,
}))
const { loadPosts, postFolders, repointPosts, savePost } = await import('./libraryPosts')
const { manyKey, manyOf } = await import('./library')

const item = (path: string, sha: string) => ({ path, sha, name: path.split('/').pop()! })

describe('a post with photos from older sets', () => {
  it('reads every folder its photos are in, its set first', () => {
    const post = { id: 'p', name: 'Ski day', set: '/X/set 11', items: [item('/X/set 11/a.jpg', 'a'), item('/X/set 8/b.jpg', 'b'), item('/X/set 11/c.jpg', 'c')], updatedAt: 1 }
    expect(postFolders(post)).toEqual(['/X/set 11', '/X/set 8'])
    expect(manyOf(manyKey(postFolders(post)))).toEqual(['/X/set 11', '/X/set 8'])
    expect(manyOf('/X/set 11')).toBeNull()
  })

  it('follows a photo moved to another folder', async () => {
    await savePost({ id: 'p', name: 'Ski day', set: '/X/set 11', items: [item('/X/set 8/b.jpg', 'b')], updatedAt: 1 })
    await repointPosts([{ from: '/X/set 8/b.jpg', to: '/X/set 12/b.jpg' }])
    expect((await loadPosts())[0].items[0]).toMatchObject({ path: '/X/set 12/b.jpg', sha: 'b' })
  })
})
