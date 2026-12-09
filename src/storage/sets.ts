/**
 * Sets are folders: one for each set of photos, as the user keeps them
 * (Exports/set 9, set 10, …). New set makes the next one beside the others
 * and adds it to the Library; photos are copied or moved into one. A photo's
 * edit is kept under its SHA-256, so it follows it; an export in its place
 * takes its original in Originals/ with it; nothing is ever written over.
 */
import { repointPosts } from './libraryPosts'
import { baseName, copyFile, joinPath, listDir, makeDir, moveFile, photoStats, type PhotoFile } from '../platform/native'
import { ARCHIVE_DIR } from './archive'
import { loadExports, originalOf } from './exports'
import { RECENT, folderChanged, knownSha, rememberSha, shaOf, type Library } from './library'
import { loadEdit } from './photoEdits'

export const parentOf = (path: string): string => path.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/'

/** Where a new set goes: beside the set open now, else beside the last one added. */
export function setParent(lib: Library): string | null {
  const open = lib.current && lib.current !== RECENT ? lib.folders.find((f) => f.path === lib.current) : null
  const last = open ?? lib.folders[lib.folders.length - 1]
  return last ? parentOf(last.path) : null
}

/**
 * The next set's name among the folders there: "set 11" after "set 10"
 * (following how they are named, "Set 3" or "set3"), else "New set", with a
 * number if that is taken.
 */
export function nextSetName(siblings: string[]): string {
  let best: { n: number; before: string; after: string } | null = null
  for (const name of siblings) {
    const m = /^(.*?)(\d+)(\D*)$/.exec(name)
    if (!m || !/^set\s*$/i.test(m[1])) continue
    const n = Number(m[2])
    if (!best || n > best.n) best = { n, before: m[1], after: m[3] }
  }
  if (best) return `${best.before}${best.n + 1}${best.after}`
  const taken = new Set(siblings.map((s) => s.toLowerCase()))
  if (!taken.has('new set')) return 'New set'
  let i = 2
  while (taken.has(`new set ${i}`)) i++
  return `New set ${i}`
}

/** A name not taken among `taken`: "PC025439.jpg", else "PC025439-2.jpg", "-3"… */
export function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let i = 2
  while (taken.has(`${stem}-${i}${ext}`.toLowerCase())) i++
  return `${stem}-${i}${ext}`
}

/** A new set's folder made in `parent` (the next name there) and its path; nothing written over. */
export async function makeSet(parent: string, name?: string): Promise<string> {
  const there = (await listDir(parent)).map((e) => e.name)
  const want = (name?.trim() || nextSetName(there)).replace(/[/\\]/g, '-')
  const path = joinPath(parent, freeName(want, new Set(there.map((n) => n.toLowerCase()))))
  await makeDir(path)
  return path
}

/**
 * Photos copied or moved into the set at `dest`, each under its own name
 * (another number if the name is taken there). An export saved in its
 * photo's place goes with the original kept in Originals/ beside it. Their
 * SHA-256s are remembered at the new paths, so their edits and export marks
 * follow at once. Returns the photos as they are now in the set, and those
 * that could not go.
 */
export async function intoSet(files: PhotoFile[], dest: string, how: 'copy' | 'move'): Promise<{ done: PhotoFile[]; failed: string[] }> {
  const go = how === 'copy' ? copyFile : moveFile
  const taken = new Set((await listDir(dest)).map((e) => e.name.toLowerCase()))
  const kept = new Set((await listDir(joinPath(dest, ARCHIVE_DIR))).map((e) => e.name.toLowerCase()))
  const finals = (await loadExports()).finals
  const done: PhotoFile[] = []
  const failed: string[] = []
  const moved: { from: string; to: string }[] = []
  for (const f of files) {
    if (parentOf(f.path) === dest.replace(/\/+$/, '')) continue
    try {
      const sha = (await knownSha(f)) ?? (await shaOf(f))
      const name = freeName(f.name, taken)
      const to = joinPath(dest, name)
      await go(f.path, to)
      taken.add(name.toLowerCase())
      const [now] = await photoStats([to])
      if (now) {
        await rememberSha(now, sha)
        done.push(now)
        if (how === 'move') moved.push({ from: f.path, to: now.path })
      }
      // An export in its photo's place: the original kept beside it goes too (if it is there, and not there already).
      const original = originalOf(finals, sha)
      if (original !== sha) {
        const edit = await loadEdit(original)
        const was = edit?.name ? joinPath(parentOf(f.path), ARCHIVE_DIR, edit.name) : null
        if (was && edit && !kept.has(edit.name.toLowerCase()) && (await listDir(joinPath(parentOf(f.path), ARCHIVE_DIR))).some((e) => e.name === edit.name)) {
          await go(was, joinPath(dest, ARCHIVE_DIR, edit.name)).catch(() => undefined)
          kept.add(edit.name.toLowerCase())
        }
      }
    } catch {
      failed.push(f.name)
    }
  }
  // Posts with the photos moved find them where they are now.
  await repointPosts(moved).catch(() => undefined)
  folderChanged()
  return { done, failed }
}

export const setName = (path: string) => baseName(path)
