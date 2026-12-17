/**
 * Posts: the photos that go out, in their own order, as the phone's posts
 * are (a set has every photo of an outing; a post the ones that go out, in
 * the order they go). A post belongs to no set: its photos can come from
 * any folder. Each is kept in the app's data, its photos by path and
 * SHA-256, so a photo renamed or written over by its export is still found
 * in its set. It can be exported in its order or sent to a linked phone,
 * where it arrives as a post.
 */
import type { PhotoFile } from '../platform/native'
import { LIBRARY_STORE, get, newId, put } from './db'

/** A post's slides' shape, as the phone has them; unset, the phone picks it from the photos. */
export type PostShape = '4:5' | '3:4' | '1:1' | '4:3' | '16:9'
export const POST_SHAPES: PostShape[] = ['4:5', '1:1', '3:4', '4:3', '16:9']
/** As many as a post can hold (Instagram's twenty). */
export const MAX_POST = 20

export interface PostPhoto {
  path: string
  sha: string
  name: string
}

export interface LibraryPost {
  id: string
  name: string
  /** The folder older posts were made from. Kept as it was read; a post belongs to no set now. */
  set?: string
  shape?: PostShape
  items: PostPhoto[]
  updatedAt: number
  /** When it was last sent to each linked phone (by id): later changes (updatedAt) are not on that phone yet. */
  sent?: Record<string, number>
}

/** Library.current for a post: never a folder's path. */
export const POST_PREFIX = 'post:'
export const postKey = (id: string) => `${POST_PREFIX}${id}`
export const postIdOf = (current: string | null): string | null => (current?.startsWith(POST_PREFIX) ? current.slice(POST_PREFIX.length) : null)

let cache: Promise<LibraryPost[]> | null = null
const listeners = new Set<(posts: LibraryPost[]) => void>()

export function loadPosts(): Promise<LibraryPost[]> {
  cache ??= get<{ posts?: LibraryPost[] }>(LIBRARY_STORE, 'posts')
    .then((r) => (Array.isArray(r?.posts) ? r.posts.filter((p) => p && typeof p.id === 'string' && Array.isArray(p.items)) : []))
    .catch(() => [])
  return cache
}

async function store(posts: LibraryPost[]): Promise<void> {
  cache = Promise.resolve(posts)
  for (const l of listeners) l(posts)
  await put(LIBRARY_STORE, { id: 'posts', posts })
}

export function onPosts(listener: (posts: LibraryPost[]) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export async function savePost(post: LibraryPost): Promise<void> {
  const all = await loadPosts()
  // Never the same moment as a send just recorded: the change is after it.
  const next = { ...post, items: post.items.slice(0, MAX_POST), updatedAt: Math.max(Date.now(), ...Object.values(post.sent ?? {}).map((t) => t + 1)) }
  await store(all.some((p) => p.id === post.id) ? all.map((p) => (p.id === post.id ? next : p)) : [...all, next])
}

/** The post sent to a phone just now: as it is now is on that phone (its updatedAt unchanged). */
export async function markSent(id: string, phoneId: string): Promise<void> {
  const all = await loadPosts()
  const at = Date.now()
  await store(all.map((p) => (p.id === id ? { ...p, sent: { ...p.sent, [phoneId]: Math.max(at, p.updatedAt) } } : p)))
}

/** Whether the phone has the post as it is now: sent, and not changed since. */
export const sentAsIs = (post: LibraryPost, phoneId: string): boolean => (post.sent?.[phoneId] ?? 0) >= post.updatedAt

export async function removePost(id: string): Promise<void> {
  await store((await loadPosts()).filter((p) => p.id !== id))
}

/** A post's photos, from these (with their SHA-256s), none twice. */
export const postPhotos = (files: PhotoFile[], shaOf: (path: string) => string | undefined): PostPhoto[] =>
  files.flatMap((f) => {
    const sha = shaOf(f.path)
    return sha ? [{ path: f.path, sha, name: f.name }] : []
  })

/** A new post's name: "Post", then "Post 2"… */
export function newPostName(posts: LibraryPost[]): string {
  const taken = new Set(posts.map((p) => p.name.toLowerCase()))
  if (!taken.has('post')) return 'Post'
  let i = 2
  while (taken.has(`post ${i}`)) i++
  return `Post ${i}`
}

export async function makePost(photos: PostPhoto[]): Promise<LibraryPost> {
  const post: LibraryPost = { id: newId('post'), name: newPostName(await loadPosts()), items: dedupe(photos).slice(0, MAX_POST), updatedAt: Date.now() }
  await savePost(post)
  return post
}

const dedupe = (items: PostPhoto[]) => items.filter((it, i) => items.findIndex((x) => x.sha === it.sha) === i)

/** These added at its end (none twice, twenty at most). */
export const withAdded = (post: LibraryPost, photos: PostPhoto[]): LibraryPost => ({ ...post, items: dedupe([...post.items, ...photos]).slice(0, MAX_POST) })
export const withoutShas = (post: LibraryPost, shas: string[]): LibraryPost => ({ ...post, items: post.items.filter((it) => !shas.includes(it.sha)) })
export function withMoved(post: LibraryPost, from: number, to: number): LibraryPost {
  const items = [...post.items]
  const [it] = items.splice(from, 1)
  if (it) items.splice(to, 0, it)
  return { ...post, items }
}

/**
 * The post's photos as they are in their folders now, in its order: each found
 * by its path, else by its SHA-256 (renamed, or written over by its export,
 * which keeps the original's edit), else left out (gone from its folder).
 */
export function postFiles(post: LibraryPost, inSet: PhotoFile[], shas: Map<string, string>, originalOf: (sha: string) => string = (s) => s): PhotoFile[] {
  const byPath = new Map(inSet.map((f) => [f.path, f]))
  const bySha = new Map<string, PhotoFile>()
  for (const f of inSet) {
    const own = shas.get(f.path)
    if (!own) continue
    bySha.set(own, f)
    bySha.set(originalOf(own), f)
  }
  const out: PhotoFile[] = []
  for (const it of post.items) {
    const f = byPath.get(it.path) ?? bySha.get(it.sha)
    if (f && !out.includes(f)) out.push(f)
  }
  return out
}

const parentDir = (path: string) => path.replace(/[\\/][^\\/]*$/, '')

/** Every folder a post's photos are in, in its order: read together for it. */
export function postFolders(post: LibraryPost): string[] {
  return [...new Set(post.items.map((it) => parentDir(it.path)))].filter(Boolean)
}

/** Photos moved to another folder (Set's Move): every post that has them points at them there. */
export async function repointPosts(moves: { from: string; to: string }[]): Promise<void> {
  if (!moves.length) return
  const to = new Map(moves.map((m) => [m.from, m.to]))
  const all = await loadPosts()
  if (!all.some((p) => p.items.some((it) => to.has(it.path)))) return
  await store(all.map((p) => (p.items.some((it) => to.has(it.path)) ? { ...p, items: p.items.map((it) => (to.has(it.path) ? { ...it, path: to.get(it.path)! } : it)) } : p)))
}
