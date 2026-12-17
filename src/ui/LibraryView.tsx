import { showInFilesLabel } from '../platform/os'
import { photoAccept } from '../pipeline/formats'
import { useEffect, useRef, useState } from 'react'
import type { PhotoFile } from '../platform/native'
import { PHOTO_EXTENSIONS, RECENT, folderChanged, libraryAvailable, loadRecent, readPhoto, removeRecent, type Library } from '../storage/library'
import { confirmWith, fileSha, photoStats, pickPhotos, revealInFinder } from '../platform/native'
import { useLingering } from './useLingering'
import { PhotoThumb } from './Filmstrip'
import { inTextField } from './shortcuts'
import { useLibraryPhotos } from './useLibraryPhotos'
import { MAX_POST, postIdOf, postKey, removePost, savePost, makePost, withAdded, postPhotos, sentAsIs, type LibraryPost } from '../storage/libraryPosts'
import { useLocalStorage } from './useLocalStorage'
import { LibraryLoupe } from './LibraryLoupe'
import { libraryPicture, type LibraryEdit } from './libraryPictures'
import type { ExportState } from '../storage/exports'
import { EXPORT_STATE_LABEL } from './exportState'
import { useDragOrder } from './useDragOrder'
import { SORT_LABEL, sortsFor, type SetSort } from '../storage/setOrder'
import { LibrarySide, REPLACE_HINT } from './LibrarySide'
import type { ClipPart, EditClip } from './editClip'
import { CloseIcon, PlusIcon } from './icons'

interface Props {
  library: Library
  onLibrary: (lib: Library) => void
  onAddFolder: () => void
  /** New set: a folder beside the others (or, `elsewhere`, where you choose), added here. */
  onNewSet?: (elsewhere: boolean) => void
  /** Photos copied or moved into a set (null: a new one). */
  onToSet?: (files: PhotoFile[], dest: string | null, how: 'copy' | 'move') => void
  /** A post exported in its order into a folder you choose. */
  onExportPost?: (post: LibraryPost, files: PhotoFile[]) => void
  /** A post sent to a linked phone, where it arrives as a post. */
  onSendPost?: (phoneId: string, post: LibraryPost, files: PhotoFile[]) => void
  /** Open photos with the system's dialog (they go into Recent). */
  onOpenPhotos: () => void
  /** The folders list, shown or folded away with the left panel. */
  sidebar: boolean
  openPath: string | null
  openSha: string | null
  /** Open a photo in the editor. */
  onOpen: (f: PhotoFile) => void
  /** Export these photos with the export settings, each where Export puts it. */
  onExportPhotos: (files: PhotoFile[]) => void
  /** The Library's Phone (transfer/linkComputer.ts): these photos to the phone app, or none to link one. */
  /** Photos to a phone: straight to a linked one (`to`, its id), or, without, the Link a phone code (none: only linking a phone). */
  onPhone?: (files: PhotoFile[], to?: string) => void
  /** The linked phones, and which have copyshop open now (phones.ts). */
  phones?: { id: string; name: string }[]
  online?: string[]
  /** An export of several is running. */
  exporting: boolean
  /** A photo's finished picture from the editor, if one is kept (by path). */
  pictureFor?: (path: string) => string | undefined
  /** Back to the editor as it was. */
  onClose: () => void
  /** Give the chosen photos a recipe (App, editPhotos). */
  onRecipe: (files: PhotoFile[], id: string) => void
  /** The recipes there are to apply: the built-in ones and yours. */
  recipes: { id: string; label: string }[]
  /** The copied edit (App's clipboard, the editor's too), its parts chosen; copying a photo's, and pasting onto photos. */
  clip: EditClip | null
  onClipParts: (parts: ClipPart[]) => void
  onCopy: (f: PhotoFile) => void
  /** Submit to Gallery…: the form, with these photos made with their edits (App). */
  onSubmitGallery?: (files: PhotoFile[]) => void
  /**
   * Choosing photos for the gallery (the site's Add your own link, or the
   * File menu with no photo open): a click adds or takes out an edited
   * photo, in any folder, `max` at most; Next opens the form with them.
   */
  choosing?: { max: number; onDone: (files: PhotoFile[]) => void; onCancel: () => void } | null
  onPaste: (files: PhotoFile[]) => void
  /** Show a photo in the Finder; and, for an export saved in its place, the original it was made from (in Originals/ beside it). */
  onReveal: (f: PhotoFile) => void
  onRevealOriginal: (f: PhotoFile, sha: string) => void
  /** A better copy of an edited photo (larger, less compressed, the RAW) put under its edit: opened with the edit on it. */
  /** `at`: where the other file is, when it was chosen by path (the desktop app): it opens from there, so Export knows its folder. */
  onReplace?: (f: PhotoFile, better: File, at?: PhotoFile) => void
  /** The last change made here, to take back on every photo it changed; and doing that. */
  undoLabel: string | null
  onUndo: () => void
  /** The tour's sample folder in place of the real ones (DEMO_PHOTOS): photos to point at, one with each mark. */
  demo?: boolean
}

const BASE = import.meta.env.BASE_URL
/**
 * The walk round's Library: a folder of sample photos, the second, third and
 * fourth with each kind of mark (edited, changed since its export,
 * exported), so the tour has photos to show before any of yours are in.
 */
const DEMO_FOLDER = 'sample:'
const DEMO_PHOTOS: { name: string; src: string; state?: ExportState }[] = [
  { name: 'IMG_2041.jpg', src: 'samples/sample-street.jpg' },
  { name: 'IMG_2042.jpg', src: 'guide/showcase/streaks-1-finished.jpg', state: 'unexported' },
  { name: 'IMG_2043.jpg', src: 'guide/showcase/repeat-1-finished.jpg', state: 'changed' },
  { name: 'IMG_2044.jpg', src: 'guide/showcase/streaks-2-finished.jpg', state: 'exported' },
  { name: 'IMG_2045.jpg', src: 'samples/sample-lake.jpg' },
  { name: 'IMG_2046.jpg', src: 'samples/sample-moon.jpg' },
]
const demoFiles: PhotoFile[] = DEMO_PHOTOS.map((d, i) => ({ name: d.name, path: `${DEMO_FOLDER}${d.name}`, size: 0, modified: i }))
const demoEdit = (path: string) => {
  const d = DEMO_PHOTOS.find((x) => `${DEMO_FOLDER}${x.name}` === path)
  return d?.state ? { sha: path, own: path, mark: { thumb: `${BASE}${d.src}`, updatedAt: 0 }, state: d.state } : null
}
const demoThumb = (path: string) => {
  const d = DEMO_PHOTOS.find((x) => `${DEMO_FOLDER}${x.name}` === path)
  return d ? `${BASE}${d.src}` : null
}


const parentName = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? path

/**
 * The Library: Recent's photos or a folder's in a grid, over the editor
 * (which stays as it was underneath, so going back is instant). Recent and
 * the folders are down the side.
 *
 * Choosing photos is as in Finder: a click chooses one, Cmd-click adds or
 * takes one away, Shift-click a run, Cmd+A all, Esc none. The sidebar acts
 * on those chosen (LibrarySide): see or edit one, copy one's edit and paste
 * parts of it onto the rest (⌘C, ⌘V), a recipe, export.
 *
 * Seeing one large: double-click it (or Space). Seen large, the arrow keys
 * step through, F fills the screen with it, Esc goes back. Editing: Enter,
 * or Edit. The photos are in the set's order, as in the filmstrip
 * (storage/setOrder.ts); drag one in the grid to put them in your own order.
 */
export function LibraryView({ library: realLibrary, onLibrary, onAddFolder, onNewSet, onToSet, onExportPost, onSendPost, onOpenPhotos, sidebar, openPath, openSha, onOpen, onExportPhotos, onPhone, phones = [], online = [], exporting, pictureFor, onClose, onRecipe, recipes, clip, onClipParts, onCopy, onPaste, onReveal, onRevealOriginal, onReplace, onSubmitGallery, choosing, undoLabel, onUndo, demo }: Props) {
  // Copy edit to another file…: the other file is chosen first (the click opens the picker), then the photo opens with its edit on it.
  const replaceInput = useRef<HTMLInputElement>(null)
  const replacing = useRef<PhotoFile | null>(null)
  const replace = async (f: PhotoFile) => {
    if (libraryAvailable()) {
      const [path] = await pickPhotos(`Copy ${f.name}’s edit to`, PHOTO_EXTENSIONS)
      const at = path ? (await photoStats([path]))[0] : null
      const blob = at ? await readPhoto(at) : null
      if (at && blob) onReplace?.(f, new File([blob], at.name), at)
      return
    }
    replacing.current = f
    replaceInput.current?.click()
  }
  const library = demo ? { folders: [{ path: DEMO_FOLDER, name: 'Sample photos' }], current: DEMO_FOLDER } : realLibrary
  const folder = library.current
  const postId = postIdOf(folder)
  // The tour's samples read nothing from disk: Recent is read underneath, unused.
  const real = useLibraryPhotos(demo ? RECENT : folder)
  const { post, posts } = real
  /** Photos out of the post looked at, by path or by the photo they are (an export, its original's): they stay in their folders. */
  const takeOutOfPost = (files: PhotoFile[]) =>
    post && void savePost({ ...post, items: post.items.filter((it) => !files.some((f) => it.path === f.path || it.sha === shas.get(f.path) || it.sha === editOf(f.path)?.sha)) })
  /** The set shown (none for a post: its photos can be from any folder). */
  const set = post ? null : folder
  /** The last set or Recent looked at: where choosing photos for a post starts, and where a deleted post goes back to. */
  const lastSet = useRef<string | null>(null)
  useEffect(() => {
    if (folder && !postIdOf(folder)) lastSet.current = folder
  }, [folder])
  const { shas, sort, setSort, move } = real
  const photos = demo ? demoFiles : real.photos
  const missing = demo ? false : real.missing
  const editOf = demo ? demoEdit : real.editOf
  const exportedOf = (path: string) => !demo && real.exportedOf(path)
  const list = photos ?? []
  const [columns, setColumns] = useLocalStorage('ui.library.columns', 5)
  /** The photo under the pointer, if any: F and Space show that one full screen. */
  const hoveredRef = useRef<string | null>(null)
  /** The photo seen large (LibraryLoupe), by path; null: the grid. */
  const [viewing, setViewing] = useState<string | null>(null)
  /** Seen large with nothing else round it: the window filled with the photo. */
  const [full, setFull] = useState(false)
  // The photos chosen, by path, and the one last clicked (where Shift-click
  // and the arrow keys go from; what Space shows and Enter edits).
  const [chosen, setChosen] = useState<string[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  /**
   * Choosing photos for a post, in the order they go: a new post (null) or
   * one to add to, and where the Library was when it started (Cancel goes
   * back there). The sets are looked through as usual meanwhile.
   */
  const [adding, setAdding] = useState<{ post: string | null; back: string | null } | null>(null)
  const addingTo = adding?.post ? (posts?.find((p) => p.id === adding.post) ?? null) : null
  /** A photo already in the post being added to. */
  const alreadyIn = (f: PhotoFile) => !!addingTo && addingTo.items.some((it) => it.path === f.path || it.sha === shas.get(f.path) || it.sha === editOf(f.path)?.sha)
  /** Chosen for the gallery (choosing) or a post (adding): kept from folder to folder, in the order clicked. */
  const [picks, setPicks] = useState<PhotoFile[]>([])
  /** Each pick's SHA-256, taken when it was clicked (its folder's are gone once another is looked at). */
  const pickShas = useRef(new Map<string, string>())
  const picking = choosing
    ? { title: 'Choose photos for the gallery', max: choosing.max, can: (f: PhotoFile) => !!editOf(f.path), done: choosing.onDone, cancel: choosing.onCancel, doneLabel: 'Next', doneTitle: 'Your credit, then send (Enter)', numbered: false }
    : adding
      ? {
          title: addingTo ? `Add photos to “${addingTo.name}”` : 'Choose photos for a new post',
          max: MAX_POST - (addingTo?.items.length ?? 0),
          can: (f: PhotoFile) => !alreadyIn(f),
          done: (files: PhotoFile[]) => void finishAdding(files),
          cancel: () => stopAdding(adding.back),
          doneLabel: 'Done',
          doneTitle: addingTo ? 'Add them at its end (Enter)' : 'Make the post, in this order (Enter)',
          numbered: true,
        }
      : null
  const pickFor = (f: PhotoFile, run = false) => {
    if (!picking || !picking.can(f)) return
    const sha = shas.get(f.path)
    if (sha) pickShas.current.set(f.path, sha)
    // Shift-click: every photo from the one last clicked to this, in the grid's order.
    const from = run ? list.findIndex((x) => x.path === picked) : -1
    if (from >= 0) {
      const i = list.indexOf(f)
      const span = list.slice(Math.min(from, i), Math.max(from, i) + 1).filter((x) => picking.can(x))
      for (const x of span) {
        const xs = shas.get(x.path)
        if (xs) pickShas.current.set(x.path, xs)
      }
      setPicks((ps) => [...ps, ...span.filter((x) => !ps.some((p) => p.path === x.path))].slice(0, picking.max))
    } else setPicks((ps) => (ps.some((x) => x.path === f.path) ? ps.filter((x) => x.path !== f.path) : ps.length < picking.max ? [...ps, f] : ps))
    setPicked(f.path)
  }
  /** Choosing photos for a post: a new one, or one to add to. It starts in the last set looked at (or the folder of the post's last photo). */
  const startAdding = (id: string | null) => {
    const p = id ? posts?.find((x) => x.id === id) : null
    const lastHome = p?.items.length ? p.items[p.items.length - 1].path.replace(/[\\/][^\\/]*$/, '') : null
    const inLibrary = (path: string | null) => !!path && (path === RECENT || library.folders.some((x) => x.path === path))
    const start = folder && !postIdOf(folder) ? folder : inLibrary(lastHome) ? lastHome : inLibrary(lastSet.current) ? lastSet.current : (library.folders[0]?.path ?? RECENT)
    setPicks([])
    pickShas.current.clear()
    setAdding({ post: id, back: folder })
    if (start !== folder) onLibrary({ ...library, current: start })
  }
  const stopAdding = (to: string | null) => {
    setAdding(null)
    setPicks([])
    if (to && to !== folder) onLibrary({ ...library, current: to })
  }
  const finishAdding = async (files: PhotoFile[]) => {
    if (!adding) return
    const items = (
      await Promise.all(files.map(async (f) => ({ path: f.path, name: f.name, sha: pickShas.current.get(f.path) ?? (await fileSha(f.path).catch(() => '')) })))
    ).filter((it) => it.sha)
    if (addingTo) {
      await savePost(withAdded(addingTo, items))
      return stopAdding(postKey(addingTo.id))
    }
    const made = await makePost(items)
    stopAdding(postKey(made.id))
  }
  const clickPhoto = (f: PhotoFile, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (picking) return pickFor(f, e.shiftKey)
    const i = list.indexOf(f)
    if (e.shiftKey) {
      const from = Math.max(0, list.findIndex((x) => x.path === picked))
      const run = list.slice(Math.min(from, i), Math.max(from, i) + 1).map((x) => x.path)
      setChosen((c) => (e.metaKey || e.ctrlKey ? [...c, ...run.filter((p) => !c.includes(p))] : run))
      return
    }
    if (e.metaKey || e.ctrlKey) setChosen((c) => (c.includes(f.path) ? c.filter((p) => p !== f.path) : [...c, f.path]))
    else setChosen([f.path])
    setPicked(f.path)
  }
  // Another folder: back to its grid, nothing chosen.
  useEffect(() => {
    setViewing(null)
    setFull(false)
    setChosen([])
    setPicked(null)
  }, [folder])
  const isOpen = (f: PhotoFile) => f.path === openPath || (!!openSha && (editOf(f.path)?.sha ?? shas.get(f.path)) === openSha)
  const pickedAt = list.findIndex((f) => f.path === picked)
  const at = pickedAt >= 0 ? pickedAt : list.findIndex(isOpen)
  const chosenFiles = list.filter((f) => chosen.includes(f.path))
  // Choosing starts with the edited photos already selected here.
  const isChoosing = !!choosing
  useEffect(() => {
    if (isChoosing) setPicks(chosenFiles.filter((f) => editOf(f.path)).slice(0, choosing!.max))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChoosing])
  // Seen large is seen full screen (F or Space, and back the same way or Esc), as darktable's preview.
  const show = (f: PhotoFile) => {
    setFull(true)
    setViewing(f.path)
    setPicked(f.path)
    setChosen([f.path])
  }
  const grid = useRef<HTMLDivElement>(null)
  /** The photos a drag or a menu acts on: the selection, if the photo is in it; else just that photo. */
  const withSelection = (f: PhotoFile) => (chosen.includes(f.path) ? chosenFiles : [f])
  const addToPost = (p: LibraryPost, files: PhotoFile[]) => void savePost(withAdded(p, postPhotos(files, (path) => shas.get(path))))
  // Photos dragged onto a set go there (⌥: a copy goes, they stay), onto a post are added to it (they stay where they are).
  const drops = !picking && !demo
    ? {
        targetAt: (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null)?.dataset.drop ?? null,
        onDrop: (target: string, from: number, copy: boolean) => {
          const f = list[from]
          if (!f) return
          const files = withSelection(f)
          if (target.startsWith('set:')) onToSet?.(files, target.slice(4), copy ? 'copy' : 'move')
          else {
            const p = posts?.find((x) => postKey(x.id) === target)
            if (p) addToPost(p, files)
          }
        },
      }
    : null
  const { dragging, startAt, dragClass } = useDragOrder(grid, 'y', folder && folder !== RECENT && !picking && (!postId || post) ? move : null, 'x', drops)
  /** A set's or a post's row while photos are held over it: lit, and a + where they are copied or added. */
  const dropClass = (target: string) => (dragging?.over === target ? ' drop-on' : '')
  const dropMark = (target: string, adds: boolean) =>
    dragging?.over === target && (adds || dragging.copy) ? (
      <span className="library-drop-plus" aria-hidden>
        +
      </span>
    ) : null
  // The folders down the side, put in order by dragging them (their order is the Library's, kept with it).
  const folderList = useRef<HTMLDivElement>(null)
  const moveFolder = (from: number, to: number) => {
    const folders = [...library.folders]
    const [f] = folders.splice(from, 1)
    folders.splice(to, 0, f)
    onLibrary({ ...library, folders })
  }
  const folderDrag = useDragOrder(folderList, 'y', !demo && library.folders.length > 1 ? moveFolder : null, 'y')
  const edited = list.filter((f) => editOf(f.path)).length
  // Edited, and the edit not in its file yet (never exported, or changed since): Select changed.
  const toExport = list.filter((f) => {
    const e = editOf(f.path)
    return !!e && e.state !== 'exported'
  })

  useEffect(() => {
    if (at >= 0) grid.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const side = useLingering(sidebar)
  // The folders panel opens with its slide only when it's opened here (the sidebar button), never as the Library
  // comes back (from Edit): it played then and every photo shifted under it.
  const sideMounted = useRef(false)
  const [sideOpening, setSideOpening] = useState(false)
  useEffect(() => {
    if (sideMounted.current) setSideOpening(sidebar)
    sideMounted.current = true
  }, [sidebar])
  /** A folder's menu (its ⋯ button or a right-click), where it was asked for. */
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const openMenu = (e: React.MouseEvent, path: string) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu(menu?.path === path ? null : { path, x: e.clientX, y: e.clientY + 4 })
  }
  const menuDo = (action: () => unknown) => {
    setMenu(null)
    void action()
  }
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), close())
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menu])
  /**
   * A photo's menu, where it was right-clicked: as in the Finder, the
   * photo is selected first if it was not already, and the menu acts on
   * the selection.
   */
  const [photoMenu, setPhotoMenu] = useState<{ file: PhotoFile; x: number; y: number } | null>(null)
  /** Its list open to one side (Move to set, Copy to set, Add to post). */
  const [subMenu, setSubMenu] = useState<string | null>(null)
  useEffect(() => setSubMenu(null), [photoMenu])
  // Another row pointed at closes the open list a moment later, not at once: on the way to the list the pointer crosses the rows below.
  const subClose = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const keepSub = () => clearTimeout(subClose.current)
  const leaveSub = () => {
    clearTimeout(subClose.current)
    subClose.current = setTimeout(() => setSubMenu(null), 300)
  }
  useEffect(() => () => clearTimeout(subClose.current), [])
  const photoMenuAt = (e: React.MouseEvent, f: PhotoFile) => {
    e.preventDefault()
    if (picking) return
    if (!chosen.includes(f.path)) setChosen([f.path])
    setPicked(f.path)
    setPhotoMenu({ file: f, x: e.clientX, y: e.clientY })
  }
  useEffect(() => {
    if (!photoMenu) return
    const close = () => setPhotoMenu(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), close())
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [photoMenu])
  /** An export saved in the photo's place: its original is another file (in Originals/ beside it). */
  const originalElsewhere = (f: PhotoFile) => {
    const e = editOf(f.path)
    return !!e && e.sha !== e.own
  }
  const viewAt = viewing ? list.findIndex((f) => f.path === viewing) : -1
  const loupeEdit = (f: PhotoFile): LibraryEdit | null => {
    const e = editOf(f.path)
    return e ? { sha: e.sha, own: e.own, state: e.state, updatedAt: e.mark.updatedAt } : null
  }
  // The photos nearest this one made ready, one at a time, nearest first,
  // while it is looked at: stepping through them is instant. Each made is
  // kept on disk too (libraryPicture), so it is instant next time as well.
  useEffect(() => {
    if (viewAt < 0) return
    let live = true
    const near: PhotoFile[] = []
    for (let d = 1; d <= 4; d++) for (const i of [viewAt + d, viewAt - d]) if (list[i]) near.push(list[i])
    const t = setTimeout(async () => {
      for (const f of near) {
        if (!live) return
        if (!pictureFor?.(f.path)) await libraryPicture(f, loupeEdit(f), 'library-ahead')
      }
    }, 120)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewAt, list])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inTextField(e.target) || e.metaKey || e.ctrlKey || e.altKey || menu) return
      // A window over the Library (Settings, shortcuts, the palette) has the keys: Esc closes it, not the Library.
      if (document.querySelector('[role="dialog"]')) return
      if (viewAt >= 0) {
        // Seen large: step through, fill the screen, back to the grid, or edit.
        if (e.key === 'Escape' || e.key === ' ' || e.key === 'f' || e.key === 'F') {
          setFull(false)
          setViewing(null)
        }
        else if (e.key === 'Enter' || e.key === 'e' || e.key === 'E' || e.key === 'd' || e.key === 'D') onOpen(list[viewAt])
        else if ((e.key === 'ArrowRight' || e.key === 'ArrowDown') && viewAt < list.length - 1) show(list[viewAt + 1])
        else if ((e.key === 'ArrowLeft' || e.key === 'ArrowUp') && viewAt > 0) show(list[viewAt - 1])
        else return
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (picking && (e.key === 'Escape' || e.key === 'Enter')) {
        if (e.key === 'Escape') picking.cancel()
        else if (picks.length) picking.done(picks)
      } else if (picking && (e.key === 'e' || e.key === 'E' || e.key === 'd' || e.key === 'D')) return
      else if (e.key === 'Escape') {
        if (chosen.length || picked) {
          setChosen([])
          setPicked(null)
        } else onClose()
      } else if ((e.key === 'Enter' || e.key === 'e' || e.key === 'E' || e.key === 'd' || e.key === 'D') && at >= 0) onOpen(list[at])
      // F or Space: the photo under the pointer full screen (else the one last clicked, else the one in the editor, else the first).
      else if ((e.key === ' ' || e.key === 'f' || e.key === 'F') && list.length) {
        const under = hoveredRef.current ? list.findIndex((f) => f.path === hoveredRef.current) : -1
        show(list[under >= 0 ? under : at >= 0 ? at : 0])
      }
      else if (e.key.startsWith('Arrow') && list.length) {
        const items = [...(grid.current?.children ?? [])] as HTMLElement[]
        const top = items[0]?.offsetTop ?? 0
        const across = Math.max(1, items.filter((el) => el.offsetTop === top).length)
        const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key] ?? 0
        const next = Math.min(list.length - 1, Math.max(0, (at < 0 ? 0 : at) + by))
        // Shift and an arrow: the run from where it started to here, as Shift-click.
        if (e.shiftKey) {
          const from = at < 0 ? next : at
          setChosen((c) => [...new Set([...c, ...list.slice(Math.min(from, next), Math.max(from, next) + 1).map((f) => f.path)])])
        } else setChosen([list[next].path])
        setPicked(list[next].path)
      } else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [list, at, viewAt, picked, chosen, menu, full, onOpen, onClose, picking, picks])
  // ⌘C copies the selected photo's edit, ⌘V pastes the chosen parts onto those selected (and the Edit menu's Copy and Paste).
  const clipKeys = useRef({ copy: () => {}, paste: () => {} })
  clipKeys.current = {
    copy: () => chosenFiles.length === 1 && editOf(chosenFiles[0].path) && onCopy(chosenFiles[0]),
    paste: () => chosenFiles.length > 0 && onPaste(chosenFiles),
  }
  useEffect(() => {
    const textual = (e: Event) => inTextField(e.target) || !!window.getSelection()?.toString() || !!document.querySelector('[role="dialog"]')
    const copy = (e: ClipboardEvent) => {
      if (textual(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      clipKeys.current.copy()
    }
    const paste = (e: ClipboardEvent) => {
      if (textual(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      clipKeys.current.paste()
    }
    document.addEventListener('copy', copy, true)
    document.addEventListener('paste', paste, true)
    return () => {
      document.removeEventListener('copy', copy, true)
      document.removeEventListener('paste', paste, true)
    }
  }, [])
  // Cmd+A chooses every photo here.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'a' || inTextField(e.target) || viewAt >= 0 || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setChosen(list.map((f) => f.path))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [list, viewAt])
  // Seen large and back: the grid scrolled to where it was, nothing left picked.
  const lastViewed = useRef<string | null>(null)
  useEffect(() => {
    if (viewing) lastViewed.current = viewing
    else if (lastViewed.current) {
      const i = list.findIndex((f) => f.path === lastViewed.current)
      lastViewed.current = null
      if (i >= 0) requestAnimationFrame(() => grid.current?.children[i]?.scrollIntoView({ block: 'nearest' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewing])

  const remove = (path: string) => {
    const folders = library.folders.filter((f) => f.path !== path)
    onLibrary({ folders, current: path === folder ? (folders[0]?.path ?? RECENT) : folder })
  }
  // A new post from the photos selected here: opened at once, to put in order.
  const newPostHere = async () => {
    if (!chosenFiles.length) return
    const p = await makePost(postPhotos(chosenFiles, (path) => shas.get(path)))
    onLibrary({ ...library, current: postKey(p.id) })
  }
  /** A post's own menu and its bar: sending it to a phone, and whether the phone has it as it is. */
  const sendLabel = (p: LibraryPost, ph: { id: string; name: string }) =>
    sentAsIs(p, ph.id) ? `On your ${ph.name}` : p.sent?.[ph.id] ? `Send changes to ${ph.name}` : `Send to ${ph.name}`
  const sendTitle = (p: LibraryPost, ph: { id: string; name: string }) =>
    `${sentAsIs(p, ph.id) ? `Sent as it is now; send it again if it was taken off. ` : p.sent?.[ph.id] ? `Changed since it was sent. ` : ''}${
      online.includes(ph.id) ? `copyshop is open on your ${ph.name}: it arrives now, with the photos' edits` : `It arrives as a post when copyshop opens on your ${ph.name}`
    }`
  const recent = folder === RECENT
  const setLabel = (path: string | null) => library.folders.find((f) => f.path === path)?.name ?? (path ? parentName(path) : '')
  const postFull = !!post && post.items.length >= MAX_POST
  /** What the right sidebar acts on: the photos chosen here, or while choosing for a post, those picked here. */
  const sideFiles = adding ? list.filter((f) => picks.some((x) => x.path === f.path)) : chosenFiles
  const name = recent ? 'Recent' : post ? post.name : postId ? 'Post' : setLabel(folder)

  return (
    <section className={`library-view${full && viewAt >= 0 ? ' full' : ''}`} aria-label="Library">
      {side.shown && (
        <aside className={`library-side${side.closing ? ' closing' : sideOpening ? ' opening' : ''}`}>
          <div className="library-folders">
            <div
              className={`library-folder${recent ? ' on' : ''}${menu?.path === RECENT ? ' menu-open' : ''}`}
              onContextMenu={(e) => openMenu(e, RECENT)}
            >
              <button title="Every photo you opened, newest first, wherever it is" onClick={() => onLibrary({ ...library, current: RECENT })}>
                Recent
              </button>
              <button className="library-folder-more" title="More" aria-label="More for Recent" onClick={(e) => openMenu(e, RECENT)}>
                ⋯
              </button>
            </div>
          </div>
          <h3>Folders</h3>
          <div className={`library-folders${folderDrag.dragging ? ' reordering' : ''}`} ref={folderList}>
            {library.folders.map((f, i) => (
              <div
                key={f.path}
                data-drag=""
                data-drop={onToSet && f.path !== set ? `set:${f.path}` : undefined}
                className={`library-folder${f.path === folder ? ' on' : ''}${menu?.path === f.path ? ' menu-open' : ''}${folderDrag.dragClass(i, library.folders.length)}${dropClass(`set:${f.path}`)}`}
                onContextMenu={(e) => openMenu(e, f.path)}
              >
                <button
                  title={library.folders.length > 1 ? `${f.path}\nDrag to move it up or down the list` : f.path}
                  onPointerDown={folderDrag.startAt(i)}
                  onClick={() => onLibrary({ ...library, current: f.path })}
                >
                  {f.name}
                </button>
                {dropMark(`set:${f.path}`, false)}
                <button className="library-folder-more" title="More" aria-label={`More for ${f.name}`} onClick={(e) => openMenu(e, f.path)}>
                  ⋯
                </button>
              </div>
            ))}
          </div>
          <div className="library-add-row">
            <button className="link library-add" onClick={onAddFolder} title="A folder of photos already on your computer">
              Add folder
            </button>
            {onNewSet && (
              <button className="link library-add" onClick={() => onNewSet(false)} title="A new folder beside your other sets, named after them (set 11 after set 10)">
                New set
              </button>
            )}
            {onNewSet && (
              <button className="link library-add" onClick={() => onNewSet(true)} title="A new set in a folder you choose">
                New set in…
              </button>
            )}
          </div>
          {/* Posts apart from the folders: a post is a list of photos from any of them, not a folder of its own. */}
          {!demo && libraryAvailable() && (
            <>
              <h3>Posts</h3>
              <div className={`library-folders${picking ? ' library-posts-off' : ''}`}>
                {(posts ?? []).map((p) => (
                  <div
                    key={p.id}
                    data-drop={folder !== postKey(p.id) ? postKey(p.id) : undefined}
                    className={`library-folder library-post${folder === postKey(p.id) ? ' on' : ''}${adding?.post === p.id ? ' adding' : ''}${menu?.path === postKey(p.id) ? ' menu-open' : ''}${dropClass(postKey(p.id))}`}
                    onContextMenu={(e) => !picking && openMenu(e, postKey(p.id))}
                  >
                    <button
                      disabled={!!picking}
                      title={`${p.items.length} photo${p.items.length === 1 ? '' : 's'}, in its own order. Drag photos here to add them.`}
                      onClick={() => onLibrary({ ...library, current: postKey(p.id) })}
                    >
                      <span>{p.name}</span>
                      <small>{p.items.length}</small>
                    </button>
                    {dropMark(postKey(p.id), true)}
                    <button
                      className="library-folder-add"
                      disabled={!!picking || p.items.length >= MAX_POST}
                      title={p.items.length >= MAX_POST ? `Full: ${MAX_POST} at most` : 'Choose photos to add to it, in the order they go'}
                      aria-label={`Add photos to ${p.name}`}
                      onClick={() => startAdding(p.id)}
                    >
                      <PlusIcon />
                    </button>
                    <button className="library-folder-more" disabled={!!picking} title="More" aria-label={`More for ${p.name}`} onClick={(e) => openMenu(e, postKey(p.id))}>
                      ⋯
                    </button>
                  </div>
                ))}
              </div>
              <div className="library-add-row">
                <button className="link library-add" disabled={!!picking} onClick={() => startAdding(null)} title={`Choose its photos, in the order they go (${MAX_POST} at most), from any set`}>
                  New post
                </button>
              </div>
            </>
          )}
        </aside>
      )}
      <input
        ref={replaceInput}
        type="file"
        accept={photoAccept()}
        hidden
        onChange={(e) => {
          const better = e.target.files?.[0]
          const f = replacing.current
          e.target.value = ''
          replacing.current = null
          if (better && f) onReplace?.(f, better)
        }}
      />
      {photoMenu && (() => {
        const f = photoMenu.file
        const sel = withSelection(f)
        const many = sel.length > 1
        const ed = editOf(f.path)
        const item = (label: string, act: () => void, title?: string, note?: string, inList = false) => (
          <button
            key={label + (note ?? '')}
            className="menu-item"
            role="menuitem"
            title={title}
            onPointerEnter={inList ? undefined : leaveSub}
            onClick={() => {
              setPhotoMenu(null)
              act()
            }}
          >
            {label}
            {note && <span className="menu-item-note">{note}</span>}
          </button>
        )
        // A list of places to one side (sets, posts), opened by pointing at its row or clicking it.
        const flyout = (id: string, label: string, items: React.ReactNode[], title?: string) => (
          <div
            className="menu-sub-anchor"
            onPointerEnter={() => {
              keepSub()
              setSubMenu(id)
            }}
          >
            <button className={`menu-item menu-has-sub${subMenu === id ? ' open' : ''}`} role="menuitem" aria-haspopup="menu" aria-expanded={subMenu === id} title={title} onClick={() => setSubMenu(id)}>
              {label}
            </button>
            {subMenu === id && (
              <div className={`menu menu-flyout${photoMenu.x > window.innerWidth - 420 ? ' to-left' : ''}`} role="menu" onPointerEnter={keepSub}>
                {items}
              </div>
            )}
          </div>
        )
        const otherSets = library.folders.filter((x) => x.path !== set)
        const toSets = (how: 'copy' | 'move') => [
          ...otherSets.map((x) => item(x.name, () => onToSet!(sel, x.path, how), x.path, undefined, true)),
          ...(otherSets.length ? [<div key="rule" className="menu-rule" />] : []),
          item('New set…', () => onToSet!(sel, null, how), 'A new folder beside your other sets', undefined, true),
        ]
        // Any post takes photos from any folder.
        const otherPosts = (posts ?? []).filter((p) => postKey(p.id) !== folder)
        const toPosts = [
          item('New post', () => void newPostHere(), `${many ? 'These' : 'This'} as a post of ${many ? 'their' : 'its'} own, to put in order, export or send to your phone (${MAX_POST} at most)`, undefined, true),
          ...(otherPosts.length ? [<div key="rule" className="menu-rule" />] : []),
          ...otherPosts.map((p) =>
            item(p.name, () => addToPost(p, sel), p.items.length >= MAX_POST ? `Full: ${MAX_POST} at most` : 'Added at its end; they stay where they are', `${p.items.length}`, true),
          ),
        ]
        return (
          <div className="menu library-menu" style={{ left: photoMenu.x, top: photoMenu.y }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
            {!many && item('Edit', () => onOpen(f), 'Enter, or double-click it')}
            {!many && item('Full screen', () => show(f), 'F or Space')}
            {!many && <div className="menu-rule" />}
            {item(many ? `Show ${sel.length} in Finder` : 'Show in Finder', () => sel.forEach(onReveal))}
            {!many && ed && originalElsewhere(f) && item('Show original in Finder', () => onRevealOriginal(f, ed.sha), 'This file is an export of it; the original is in Originals beside it')}
            {!many && (ed || exportedOf(f.path)) && onReplace && item('Copy edit to another file…', () => replace(f), REPLACE_HINT)}
            {(!many && ed) || clip ? <div className="menu-rule" /> : null}
            {!many && ed && item('Copy edit', () => onCopy(f), 'Choose what to paste in the sidebar')}
            {onSubmitGallery && sel.some((x) => editOf(x.path)) && (() => {
              const withEdits = sel.filter((x) => editOf(x.path))
              return item(
                withEdits.length > 1 ? `Submit ${withEdits.length} to Gallery…` : 'Submit to Gallery…',
                () => onSubmitGallery(withEdits),
                `Send ${withEdits.length > 1 ? 'them with their edits' : 'it with its edit'} for the gallery on getcopyshop.com, credited to you`,
              )
            })()}
            {clip && item(many ? `Paste onto ${sel.length} photos` : 'Paste', () => onPaste(sel), `The parts chosen of the edit of ${clip.from}`)}
            {onPhone && <div className="menu-rule" />}
            {onPhone && phones.map((ph) => item(`Send to ${ph.name}`, () => onPhone(sel, ph.id), online.includes(ph.id) ? `copyshop is open on your ${ph.name}: ${many ? 'they arrive' : 'it arrives'} now, with ${many ? 'their edits' : 'its edit'}` : `${many ? 'They arrive' : 'It arrives'} with ${many ? 'their edits' : 'its edit'} when copyshop opens on your ${ph.name}`))}
            {onPhone && !phones.length && item('Send to phone…', () => onPhone(sel), 'A code to scan with your phone: it links the phone, and the photos go to it')}
            {(onToSet || toPosts.length > 0) && <div className="menu-rule" />}
            {onToSet && flyout('move', many ? `Move ${sel.length} to set` : 'Move to set', toSets('move'), 'With their edits, and an export’s original with it. Or drag them onto a set')}
            {onToSet && flyout('copy', many ? `Copy ${sel.length} to set` : 'Copy to set', toSets('copy'), 'A copy goes, with the same edit; these stay where they are. Or drag them onto a set with ⌥')}
            {toPosts.length > 0 && flyout('post', many ? `Add ${sel.length} to post` : 'Add to post', toPosts, 'Or drag them onto a post')}
            {post && item(many ? `Take ${sel.length} out of the post` : 'Take out of the post', () => takeOutOfPost(sel), 'They stay in their folders')}
            {recent && <div className="menu-rule" />}
            {recent && item(many ? `Take ${sel.length} out of Recent` : 'Take out of Recent', () => sel.forEach((x) => void removeRecent(x.path)), 'The photos and their edits stay')}
          </div>
        )
      })()}
      {menu && (
        <div className="menu library-menu" style={{ left: menu.x, top: menu.y }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
          {postIdOf(menu.path) ? (() => {
            const p = posts?.find((x) => postKey(x.id) === menu.path)
            if (!p) return null
            // Open: its photos as shown; else read by path, in its order (those still there).
            const filesOf = async () => {
              if (folder === menu.path) return list
              const found = await photoStats(p.items.map((it) => it.path))
              return p.items.flatMap((it) => found.filter((f) => f.path === it.path))
            }
            return (
              <>
                <button className="menu-item" role="menuitem" disabled={p.items.length >= MAX_POST} title="Choose photos to add to it, in the order they go" onClick={() => menuDo(() => startAdding(p.id))}>
                  Add photos…
                </button>
                {(onSendPost || onExportPost) && <div className="menu-rule" />}
                {onSendPost && phones.map((ph) => (
                  <button key={ph.id} className="menu-item" role="menuitem" disabled={!p.items.length} title={sendTitle(p, ph)} onClick={() => menuDo(async () => onSendPost(ph.id, p, await filesOf()))}>
                    {sendLabel(p, ph)}
                  </button>
                ))}
                {onSendPost && onPhone && !phones.length && (
                  <button className="menu-item" role="menuitem" title="Link your phone with a code to scan: then the post goes to it with one click" onClick={() => menuDo(() => onPhone([]))}>
                    Link a phone…
                  </button>
                )}
                {onExportPost && (
                  <button className="menu-item" role="menuitem" disabled={!p.items.length || exporting} title="Into a folder you choose, numbered in its order (01, 02…), each with its edit" onClick={() => menuDo(async () => onExportPost(p, await filesOf()))}>
                    Export post…
                  </button>
                )}
                <div className="menu-rule" />
                <button className="menu-item danger" role="menuitem" title="Every photo in it stays in its folder" onClick={() => menuDo(async () => {
                  if (!(await confirmWith(`Delete the post “${p.name}”? Its photos stay where they are.`))) return
                  if (folder === menu.path) onLibrary({ ...library, current: lastSet.current ?? library.folders[0]?.path ?? RECENT })
                  await removePost(p.id)
                })}>
                  Delete post…
                </button>
              </>
            )
          })() : menu.path === RECENT ? (
            <button className="menu-item" role="menuitem" onClick={() => menuDo(async () => {
              if (!(await confirmWith('Clear Recent? The photos and their edits stay where they are.'))) return
              for (const p of await loadRecent()) await removeRecent(p.path)
            })}>
              Clear Recent…
            </button>
          ) : (
            <>
              <button className="menu-item" role="menuitem" onClick={() => menuDo(() => revealInFinder(menu.path))}>
                {showInFilesLabel()}
              </button>
              <button className="menu-item" role="menuitem" title="Look in the folder again for photos added or taken out" onClick={() => menuDo(() => folderChanged())}>
                Read again
              </button>
              <button
                className="menu-item"
                role="menuitem"
                title="Choose its photos here, in the order they go"
                onClick={() =>
                  menuDo(() => {
                    if (folder !== menu.path) onLibrary({ ...library, current: menu.path })
                    setPicks([])
                    pickShas.current.clear()
                    setAdding({ post: null, back: folder })
                  })
                }
              >
                New post from this set
              </button>
              <div className="menu-rule" />
              <button className="menu-item danger" role="menuitem" title="The photos and their edits stay where they are" onClick={() => menuDo(() => remove(menu.path))}>
                Remove from Library
              </button>
            </>
          )}
        </div>
      )}
      <div className="library-main">
        {picking && viewAt < 0 && (
          <div className="library-choose" role="toolbar" aria-label={picking.title}>
            <b>{picking.title}</b>
            <small>
              {picking.max <= 0
                ? `Full: ${MAX_POST} at most`
                : picks.length
                  ? `${picks.length} chosen${picks.length >= picking.max ? `, ${picking.max} at most` : ''}`
                  : choosing
                    ? `Edited photos, ${picking.max} at most`
                    : `Click them in the order they go, from any set. ${picking.max} at most`}
            </small>
            {picks.length > 0 && !choosing && (
              <button title="Choose none" onClick={() => setPicks([])}>
                Clear
              </button>
            )}
            <button title="Back to the Library (Esc)" onClick={picking.cancel}>
              Cancel
            </button>
            <button className="primary" disabled={!picks.length} title={picking.doneTitle} onClick={() => picking.done(picks)}>
              {picking.doneLabel}
            </button>
          </div>
        )}
        <div className="library-bar">
          <b title={post ? 'A post: its photos in their own order' : (folder ?? undefined)}>{name}</b>
          <small>
            {missing ? 'Folder not found' : photos ? `${list.length} photo${list.length === 1 ? '' : 's'}${edited ? `, ${edited} edited` : ''}` : 'Reading…'}
          </small>
          {viewAt >= 0 ? (
            <div className="library-loupe-bar">
              <small>
                {list[viewAt].name} · {viewAt + 1} of {list.length}
              </small>
              <button
                title="Back to all the photos (Esc)"
                onClick={() => {
                  setFull(false)
                  setViewing(null)
                }}
              >
                Grid
              </button>
              <button className="primary" title="Edit this photo (Enter, or double-click it)" onClick={() => onOpen(list[viewAt])}>
                Edit
              </button>
            </div>
          ) : (
            <>
            {post && !picking && (
              <div className="library-post-acts">
                <button disabled={postFull} title={postFull ? `Full: ${MAX_POST} at most` : 'Choose photos to add, in the order they go, from any set'} onClick={() => startAdding(post.id)}>
                  Add photos
                </button>
                {onSendPost &&
                  phones.map((ph) => (
                    <button
                      key={ph.id}
                      className={sentAsIs(post, ph.id) ? 'sent' : 'primary'}
                      disabled={!list.length}
                      title={sendTitle(post, ph)}
                      onClick={() => onSendPost(ph.id, post, list)}
                    >
                      <i className={`lphone-dot${online.includes(ph.id) ? ' on' : ''}`} aria-hidden="true" />
                      {sendLabel(post, ph)}
                    </button>
                  ))}
                {onSendPost && onPhone && !phones.length && (
                  <button title="Link your phone with a code to scan: then the post goes to it with one click" onClick={() => onPhone([])}>
                    Link a phone…
                  </button>
                )}
                {onExportPost && (
                  <button disabled={!list.length || exporting} title="Into a folder you choose, numbered in its order (01, 02…), each with its edit" onClick={() => onExportPost(post, list)}>
                    {exporting ? 'Exporting…' : 'Export…'}
                  </button>
                )}
              </div>
            )}
            {folder && !postId && !picking && libraryAvailable() && !demo && (
              <button className="library-new-post" title={`Choose its photos here, in the order they go (${MAX_POST} at most); other sets too`} onClick={() => startAdding(null)}>
                New post
              </button>
            )}
            {folder && !postId && (
              <select
                className="library-sort"
                value={sort}
                aria-label="Order"
                title={folder === RECENT ? 'The order of the photos here' : 'The order of the photos here, in the filmstrip too. Drag a photo to put them in your own order.'}
                onChange={(e) => setSort(e.target.value as SetSort)}
              >
                {sortsFor(folder).map((s) => (
                  <option key={s} value={s}>
                    {SORT_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
            <label className="library-size" title="How many photos to a row">
              <span>Per row</span>
              <input type="range" min={3} max={10} step={1} value={columns} onChange={(e) => setColumns(Number(e.target.value))} />
              <output>{columns}</output>
            </label>
            </>
          )}
        </div>
        {viewAt >= 0 && (
          <div className={`library-loupe-wrap${full ? ' full' : ''}`}>
            {full && (
              <button
                className="library-full-exit"
                title="Back to all the photos (Esc)"
                onClick={() => {
                  // As Esc: back to the grid (it left the photo large with the panels back, and the arrows went full screen again).
                  setFull(false)
                  setViewing(null)
                }}
              >
                Exit full screen
              </button>
            )}
            <LibraryLoupe file={list[viewAt]} edit={loupeEdit(list[viewAt])} picture={pictureFor?.(list[viewAt].path)} onEdit={() => onOpen(list[viewAt])} />
            {viewAt > 0 && (
              <button className="library-loupe-step prev" aria-label="Previous photo" title="Previous photo (←)" onClick={() => show(list[viewAt - 1])}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {viewAt < list.length - 1 && (
              <button className="library-loupe-step next" aria-label="Next photo" title="Next photo (→)" onClick={() => show(list[viewAt + 1])}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        )}
        <div
          className={`library-grid${dragging ? ' reordering' : ''}${chosen.length > 1 || picking ? ' multi' : ''}${picking ? ' choosing' : ''}`}
          ref={grid}
          hidden={(!!photos && !list.length) || viewAt >= 0}
          style={{ ['--cols' as string]: String(columns) }}
          // A click between the photos chooses none.
          onClick={(e) => {
            if (e.target === e.currentTarget && !picking) {
              setChosen([])
              setPicked(null)
            }
          }}
        >
          {list.map((f, i) => {
            const ed = editOf(f.path)
            const mark = ed?.mark
            const pickAt = picking ? picks.findIndex((x) => x.path === f.path) : -1
            const isChosen = picking ? pickAt >= 0 : chosen.includes(f.path)
            const inPost = !!adding && alreadyIn(f)
            return (
              <button
                key={f.path}
                style={{ ['--i' as string]: String(i) }}
                className={`library-item${demo ? ' demo' : ''}${isChosen ? ' chosen' : ''}${i === pickedAt && chosen.length > 1 && !picking ? ' picked' : ''}${isOpen(f) ? ' open' : ''}${picking && !picking.can(f) ? ' not-edited' : ''}${dragClass(i, list.length)}`}
                title={
                  picking
                    ? inPost
                      ? `${f.name} · in the post already`
                      : picking.can(f)
                        ? `${f.name} · click to ${isChosen ? 'take it out' : 'choose it'}${choosing ? '' : '; Shift-click for a run'}`
                        : `${f.name} · not edited, so not for the gallery`
                    : `${recent ? f.path : f.name}${ed ? ` · ${EXPORT_STATE_LABEL[ed.state]}` : ''} · double-click to edit, F to see it full screen`
                }
                aria-pressed={isChosen}
                aria-disabled={picking && !picking.can(f) ? true : undefined}
                onClick={(e) => clickPhoto(f, e)}
                data-drag=""
                onPointerDown={startAt(i)}
                onPointerEnter={() => (hoveredRef.current = f.path)}
                onPointerLeave={() => hoveredRef.current === f.path && (hoveredRef.current = null)}
                onDoubleClick={() => !picking && onOpen(f)}
                onContextMenu={(e) => photoMenuAt(e, f)}
              >
                <PhotoThumb file={f} edited={mark?.thumb || (demo ? demoThumb(f.path) : null)} kind="library" />
                <span className="library-name">
                  {ed && <i className={`library-dot ${ed.state}`} aria-label={EXPORT_STATE_LABEL[ed.state]} />}
                  <span className="library-file">{f.name}</span>
                  {isOpen(f) && !picking && <span className="library-open-tag">In editor</span>}
                  {inPost && <span className="library-open-tag">In post</span>}
                </span>
                {picking?.numbered && pickAt >= 0 && (
                  <span className="library-pick-n" aria-label={`Number ${(addingTo?.items.length ?? 0) + pickAt + 1} in the post`}>
                    {(addingTo?.items.length ?? 0) + pickAt + 1}
                  </span>
                )}
                {recent && (
                  <span
                    role="button"
                    className="library-item-remove"
                    title="Take it out of Recent. The photo and its edit stay."
                    aria-label={`Remove ${f.name} from Recent`}
                    onClick={(e) => {
                      e.stopPropagation()
                      void removeRecent(f.path)
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <CloseIcon />
                  </span>
                )}
              </button>
            )
          })}
          {post && !picking && !postFull && list.length > 0 && (
            <button className="library-add-tile" title="Choose photos to add, in the order they go, from any set" onClick={() => startAdding(post.id)}>
              <PlusIcon size={22} />
              <span>Add photos</span>
            </button>
          )}
        </div>
        {post && photos && !list.length ? (
          <div className="library-empty">
            <p>{post.items.length ? 'Its photos are not where they were.' : 'No photos in this post yet.'}</p>
            <div className="row">
              <button className="primary" disabled={!!picking} onClick={() => startAdding(post.id)} title="Choose them in the order they go, from any set">
                Add photos…
              </button>
            </div>
          </div>
        ) : photos && !list.length && (recent && !library.folders.length ? (
          <div className="library-empty">
            <p>Add a folder, or open photos one at a time.</p>
            <div className="row">
              <button className="primary" title="A folder of photos: each keeps its own edit, and exports save into the folder" onClick={onAddFolder}>
                Add a folder…
              </button>
              <button title="Photos one at a time: their exports ask where to save" onClick={onOpenPhotos}>
                Open photos…
              </button>
            </div>
          </div>
        ) : (
          <p className="library-empty">
            {recent ? 'Photos you open show here.' : missing ? `${name} is not where it was.` : 'No JPEG, PNG or RAW photos in this folder.'}
          </p>
        ))}
      </div>
      {/* Kept while a photo is full screen (hidden there, styles.css): taken away, it came back opening from nothing, and the grid shifted under it. */}
      {/* Kept while choosing for a post (the layout stays put), acting on the photos chosen here; not while choosing for the gallery. */}
      {!choosing && (
        <LibrarySide
          chosen={sideFiles}
          total={list.length}
          changed={toExport}
          onSelectAll={() =>
            picking
              ? setPicks((ps) => [...ps, ...list.filter((f) => picking.can(f) && !ps.some((x) => x.path === f.path))].slice(0, Math.max(0, picking.max)))
              : setChosen(list.map((f) => f.path))
          }
          onSelectNone={() => {
            if (picking) setPicks((ps) => ps.filter((x) => !list.some((f) => f.path === x.path)))
            else setChosen([])
            setPicked(null)
          }}
          onSelectChanged={() => setChosen(toExport.map((f) => f.path))}
          onView={() => sideFiles[0] && show(pickedAt >= 0 && sideFiles.includes(list[pickedAt]) ? list[pickedAt] : sideFiles[0])}
          onEdit={() => sideFiles.length === 1 && onOpen(sideFiles[0])}
          edited={(f) => !!editOf(f.path)}
          stateOf={(f) => editOf(f.path)?.state ?? null}
          onReveal={() => sideFiles.forEach(onReveal)}
          onRevealOriginal={sideFiles.length === 1 && originalElsewhere(sideFiles[0]) ? () => onRevealOriginal(sideFiles[0], editOf(sideFiles[0].path)!.sha) : null}
          onReplace={onReplace && sideFiles.length === 1 && (editOf(sideFiles[0].path) || exportedOf(sideFiles[0].path)) ? () => replace(sideFiles[0]) : null}
          clip={clip}
          onClipParts={onClipParts}
          onCopy={() => sideFiles.length === 1 && onCopy(sideFiles[0])}
          onPaste={() => onPaste(sideFiles)}
          recipes={recipes}
          onRecipe={(id) => onRecipe(sideFiles, id)}
          onExport={() => onExportPhotos(sideFiles.filter((f) => editOf(f.path)))}
          onSubmitGallery={onSubmitGallery ? () => onSubmitGallery(sideFiles.filter((f) => editOf(f.path))) : null}
          onPhone={onPhone}
          chosenFiles={sideFiles}
          phones={phones}
          online={online}
          exporting={exporting}
          undoLabel={undoLabel}
          onUndo={onUndo}
          post={post}
          onPostChange={post ? (patch) => void savePost({ ...post, ...patch }) : undefined}
          onTakeOut={post ? () => takeOutOfPost(sideFiles) : undefined}
          onAddPhotos={post && !postFull ? () => startAdding(post.id) : undefined}
        />
      )}
    </section>
  )
}
