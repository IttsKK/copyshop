import { useEffect, useMemo, useState } from 'react'
import { loadPosts, onPosts, postFiles, postFolders, postIdOf, savePost, withMoved, type LibraryPost } from '../storage/libraryPosts'
import { manyKey } from '../storage/library'
import { useFolderPhotos, type FolderPhotos } from './useFolderPhotos'

/** The Library's posts, kept up to date; null while they are read. */
export function usePosts(): LibraryPost[] | null {
  const [posts, setPosts] = useState<LibraryPost[] | null>(null)
  useEffect(() => {
    let live = true
    void loadPosts().then((p) => live && setPosts(p))
    const off = onPosts(setPosts)
    return () => {
      live = false
      off()
    }
  }, [])
  return posts
}

/**
 * What the Library and the filmstrip show for `current`: a folder's photos
 * in the set's order, or a post's in its own (read from their folders, so
 * edits and marks are theirs), dragged into a new order in the post.
 */
export function useLibraryPhotos(current: string | null): FolderPhotos & { post: LibraryPost | null; posts: LibraryPost[] | null } {
  const posts = usePosts()
  const id = postIdOf(current)
  const post = id ? (posts?.find((p) => p.id === id) ?? null) : null
  // A post's photos from every folder they are in (none yet: nothing to read).
  const folders = post ? postFolders(post) : []
  const real = useFolderPhotos(id ? (folders.length > 1 ? manyKey(folders) : (folders[0] ?? null)) : current)
  // An export in its photo's place is found by its original's SHA-256 too.
  const original = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of real.photos ?? []) {
      const e = real.editOf(f.path)
      if (e) m.set(e.own, e.sha)
    }
    return (s: string) => m.get(s) ?? s
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real.photos, real.shas, real.marks])
  const photos = useMemo(() => {
    if (!id) return real.photos
    if (post && !post.items.length) return []
    if (!post || !real.photos) return posts && !post ? [] : null
    return postFiles(post, real.photos, real.shas, original)
  }, [id, post, posts, real.photos, real.shas, original])
  if (!id) return { ...real, post: null, posts }
  return {
    ...real,
    photos,
    sort: 'custom',
    setSort: () => undefined,
    // Dragged in the grid: the post in the order shown (its photos gone from their folders kept at its end).
    move: (from, to) => {
      if (!post || !photos || from === to) return
      const at = photos.map((f) => {
        const own = real.shas.get(f.path)
        const byPath = post.items.findIndex((it) => it.path === f.path)
        return byPath >= 0 ? byPath : post.items.findIndex((it) => !!own && (it.sha === own || it.sha === original(own)))
      })
      const shown = at.map((i) => post.items[i])
      const rest = post.items.filter((_, i) => !at.includes(i))
      void savePost(withMoved({ ...post, items: [...shown, ...rest] }, from, to))
    },
    post,
    posts,
  }
}
