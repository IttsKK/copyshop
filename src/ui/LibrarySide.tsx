import { useEffect, useRef, useState } from 'react'
import { confirmWith, type PhotoFile } from '../platform/native'
import { unlinkPhone } from '../transfer/linkComputer'
import { CATEGORY_BY_ID, MODULE_BY_ID } from './moduleCatalog'
import { ModuleGlyph } from './ModuleGlyph'
import { PLACED, partsOf, type ClipPart, type EditClip } from './editClip'
import { keyLabel } from './shortcuts'
import { EXPORT_STATE_LABEL } from './exportState'
import { GALLERY_MAX } from './gallery'
import type { ExportState } from '../storage/exports'

interface Props {
  chosen: PhotoFile[]
  total: number
  /** Photos here whose latest edit is not in their file yet. */
  changed: PhotoFile[]
  onSelectAll: () => void
  onSelectNone: () => void
  onSelectChanged: () => void
  onView: () => void
  onEdit: () => void
  edited: (f: PhotoFile) => boolean
  /** How each photo's edit stands against its file: what its dot in the grid means. */
  stateOf: (f: PhotoFile) => ExportState | null
  onReveal: () => void
  /** For one export saved in its photo's place: its original shown in the Finder. */
  onRevealOriginal: (() => void) | null
  /** The one photo chosen, edited: its edit put on a better copy of it (LibraryView's Replace photo…). */
  onReplace?: (() => void) | null
  /** The copied edit (App's, the same as the editor's), and its parts chosen. */
  clip: EditClip | null
  onClipParts: (parts: ClipPart[]) => void
  onCopy: () => void
  onPaste: () => void
  recipes: { id: string; label: string }[]
  onRecipe: (id: string) => void
  onExport: () => void
  /** The Library's Phone: the chosen photos to a linked phone (`to`), or the Link a phone code. */
  onPhone?: (files: PhotoFile[], to?: string) => void
  chosenFiles?: PhotoFile[]
  /** The linked phones, and which have copyshop open now. */
  phones?: { id: string; name: string }[]
  online?: string[]
  exporting: boolean
  /** The edited photos selected sent for the gallery on getcopyshop.com (the Submit to Gallery window). */
  onSubmitGallery: (() => void) | null
  undoLabel: string | null
  onUndo: () => void
}

const partName = (p: ClipPart) => (p === 'masks' ? 'Masks' : MODULE_BY_ID[p].title)
const photos = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`

/**
 * The Library's sidebar: what to do with the photos selected, in the order
 * it is usually done. See or edit one; copy a photo's edit and paste the
 * parts of it you choose onto the rest (darktable's selective copy and
 * paste, ⌘C and ⌘V); give them a recipe; export them. The last change
 * made here can be taken back at the foot.
 */
/** What Replace photo… does, for its tooltip in the Library's menu and sidebar. */
export const REPLACE_HINT =
  'Put its edit on a better copy of the photo (larger, less compressed, or the RAW): everything stays where it is, and exports are made from the better copy. A new version saved over it in its folder is matched on its own.'

export function LibrarySide({ chosen, total, changed, onSelectAll, onSelectNone, onSelectChanged, onView, onEdit, edited, stateOf, onReveal, onRevealOriginal, onReplace, clip, onClipParts, onCopy, onPaste, recipes, onRecipe, onExport, exporting, onSubmitGallery, onPhone, chosenFiles = [], phones = [], online = [], undoLabel, onUndo }: Props) {
  const n = chosen.length
  const withEdits = chosen.filter(edited).length
  const [recipe, setRecipe] = useState(recipes[0]?.id ?? '')
  const parts = clip ? partsOf(clip.blend) : []
  // What the dots in the grid mean, for the photos selected: in words, beside the same dot.
  const STATES: (ExportState | null)[] = ['unexported', 'changed', 'exported', null]
  const states = STATES.map((st) => ({ st, count: chosen.filter((f) => stateOf(f) === st).length })).filter((x) => x.count)
  const stateWords = (st: ExportState | null) => (st ? EXPORT_STATE_LABEL[st] : 'not edited')
  const look = parts.filter((p) => !PLACED.includes(p))
  const placed = parts.filter((p) => PLACED.includes(p))
  const toggle = (p: ClipPart) => clip && onClipParts(clip.parts.includes(p) ? clip.parts.filter((x) => x !== p) : [...clip.parts, p])
  const check = (p: ClipPart) => {
    const m = p === 'masks' ? null : MODULE_BY_ID[p]
    return (
      <label key={p} className="ltools-part">
        <input type="checkbox" checked={!!clip?.parts.includes(p)} onChange={() => toggle(p)} />
        {m ? <ModuleGlyph id={m.id} tint={CATEGORY_BY_ID[m.category].tint} size={13} /> : <span className="ltools-mask-mark" aria-hidden />}
        <span>{partName(p)}</span>
      </label>
    )
  }

  return (
    <aside className="ltools" aria-label="Selected photos">
      <section>
        <h3>Selected</h3>
        <p className="ltools-count">{n ? `${photos(n)} of ${total}` : 'None'}</p>
        <div className="ltools-links">
          <button className="link" onClick={onSelectAll} title={`Select every photo here (${keyLabel('cmd+a')})`}>
            All
          </button>
          <button className="link" disabled={!n} onClick={onSelectNone} title="Select none (Esc)">
            None
          </button>
          {changed.length > 0 && (
            <button className="link" onClick={onSelectChanged} title="The photos whose latest edit is not in their file yet">
              Changed ({changed.length})
            </button>
          )}
        </div>
        {n > 0 && (
          <ul className="ltools-states">
            {states.map(({ st, count }) => (
              <li key={st ?? 'none'}>
                {st ? <i className={`library-dot ${st}`} aria-hidden /> : <i className="ltools-nodot" aria-hidden />}
                {n === 1 ? stateWords(st)[0].toUpperCase() + stateWords(st).slice(1) : `${count} ${stateWords(st)}`}
              </li>
            ))}
          </ul>
        )}
        {n > 0 && (
          <div className="ltools-links">
            <button className="link" onClick={onReveal} title="Show the file in the Finder">
              Show in Finder
            </button>
            {onRevealOriginal && (
              <button className="link" onClick={onRevealOriginal} title="This file is an export of it; the original is in Originals beside it">
                Show original
              </button>
            )}
            {onReplace && (
              <button className="link" onClick={onReplace} title={REPLACE_HINT}>
                Replace photo…
              </button>
            )}
          </div>
        )}
        <div className="ltools-row">
          <button disabled={!n} onClick={onView} title="See it full screen (F or Space)">
            Full screen
          </button>
          <button disabled={n !== 1} onClick={onEdit} title={n > 1 ? 'Select one photo to edit it' : 'Edit it (Enter)'}>
            Edit
          </button>
        </div>
      </section>

      <section>
        <h3>Copy and paste</h3>
        <button
          className="ltools-wide"
          disabled={n !== 1 || !withEdits}
          onClick={onCopy}
          title={n !== 1 ? 'Select one photo to copy its edit' : !withEdits ? 'This photo has no edit yet' : `Copy this photo’s edit (${keyLabel('cmd+c')})`}
        >
          Copy edit
        </button>
        {clip ? (
          <>
            <p className="ltools-from">
              From <b>{clip.from}</b>
            </p>
            {look.length > 0 && (
              <div className="ltools-parts">
                <div className="ltools-parts-head">
                  <span>Look</span>
                  <span>
                    <button className="link" onClick={() => onClipParts([...new Set([...clip.parts, ...look])])}>
                      All
                    </button>
                    <button className="link" onClick={() => onClipParts(clip.parts.filter((p) => !look.includes(p)))}>
                      None
                    </button>
                  </span>
                </div>
                {look.map(check)}
              </div>
            )}
            {placed.length > 0 && (
              <div className="ltools-parts">
                <div className="ltools-parts-head" title="Where things are on that photo: chosen, they are put in the same places on these">
                  <span>Placed on the photo</span>
                </div>
                {placed.map(check)}
              </div>
            )}
            <button className="primary ltools-wide" disabled={!n || !clip.parts.length} onClick={onPaste} title={`Give them the parts chosen (${keyLabel('cmd+v')}); the rest of each edit stays`}>
              {n ? `Paste onto ${photos(n)}` : 'Paste'}
            </button>
          </>
        ) : (
          <p className="ltools-hint">No edit copied</p>
        )}
      </section>

      <section>
        <h3>Recipe</h3>
        <select className="ltools-wide" value={recipe} aria-label="Recipe" onChange={(e) => setRecipe(e.target.value)}>
          {recipes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <button className="ltools-wide" disabled={!n || !recipe} onClick={() => onRecipe(recipe)} title="Their crops, streaks and masks stay their own">
          {n ? `Apply to ${photos(n)}` : 'Apply'}
        </button>
      </section>

      <section>
        <h3>Export</h3>
        <button
          className="ltools-wide"
          disabled={!withEdits || exporting}
          onClick={onExport}
          title={n && !withEdits ? 'None of these has an edit to export' : 'With your export settings, each where Export saves it. Photos with no edit are left as they are.'}
        >
          {exporting ? 'Exporting…' : withEdits ? `Export ${photos(withEdits)}` : 'Export'}
        </button>
        {onSubmitGallery && (
          <button
            className="ltools-wide"
            disabled={!withEdits}
            onClick={onSubmitGallery}
            title={n && !withEdits ? 'None of these has an edit' : `Send them with their edits for the gallery on getcopyshop.com, credited to you. ${GALLERY_MAX} at a time.`}
          >
            {withEdits > 1 ? `Submit ${withEdits} to Gallery…` : 'Submit to Gallery…'}
          </button>
        )}
      </section>

      {onPhone && (
        <section>
          <h3>Phone</h3>
          {phones.map((ph) => {
            const open = online.includes(ph.id)
            return (
              <div key={ph.id} className="lphone">
                <span className="lphone-name" title={open ? `copyshop is open on your ${ph.name}` : `copyshop isn't open on your ${ph.name}: what's sent arrives when it opens`}>
                  <i className={`lphone-dot${open ? ' on' : ''}`} aria-hidden="true" />
                  {ph.name}
                </span>
                {n > 0 && (
                  <button onClick={() => onPhone(chosenFiles, ph.id)} title="With their edits; edits made on either afterwards stay the same on both">
                    Send {photos(n)}
                  </button>
                )}
                <PhoneMenu id={ph.id} name={ph.name} />
              </div>
            )
          })}
          {phones.length === 0 ? (
            <button className="ltools-wide" onClick={() => onPhone(n ? chosenFiles : [])} title="A code to scan with your phone's camera, which links copyshop there">
              {n ? `Send ${photos(n)} to phone` : 'Link a phone'}
            </button>
          ) : (
            <button className="link lphone-add" onClick={() => onPhone([])}>
              Link a phone
            </button>
          )}
        </section>
      )}

      {undoLabel && (
        <div className="ltools-undo">
          <button className="link" onClick={onUndo} title="Every photo it changed goes back">
            Undo {undoLabel}
          </button>
        </div>
      )}
    </aside>
  )
}

/**
 * A linked phone's own menu (its ⋯): Unlink, as Settings › Devices has it.
 * Photos and edits stop going between them; each keeps its license and what
 * it has.
 */
function PhoneMenu({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc, true)
    }
  }, [open])
  return (
    <div className="menu-anchor lphone-more" ref={ref}>
      <button className={`icon${open ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-label={`${name}: more`} title={`${name}: Unlink`} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div className="menu lphone-menu" role="menu">
          <button
            role="menuitem"
            className="menu-item"
            title="Photos and edits stop going between them; each keeps its license and what it has"
            onClick={async () => {
              setOpen(false)
              if (!(await confirmWith(`Unlink ${name}? Each keeps its license, photos and edits.`))) return
              await unlinkPhone(id)
            }}
          >
            Unlink {name}…
          </button>
        </div>
      )}
    </div>
  )
}
