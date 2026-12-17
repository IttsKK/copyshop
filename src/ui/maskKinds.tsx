import { PreciseOffer } from './PreciseSettings'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { keyWords } from '../platform/os'
import { EditBox } from './EditBox'
import type { MaskOwner, MaskSection } from '../engine/types'

/** The kinds of mask, as the Masks panel and a module's Mask menu offer them. */
export type AddKind = 'subject' | 'outline' | 'paint' | 'gradient' | 'radial'

/**
 * A module's own selection being made (SelectionMakers), and so which module
 * it goes to: a new Recolour part, Repeat's or Copy's new item, Glass's area
 * or what stands in front of it, a new light behind a subject.
 */
export type SelectionFor = { owner: 'recolour' } | { owner: 'repeat'; tool: 'repeat' | 'copy' } | { owner: 'glass'; part: 'area' | 'front' } | { owner: 'lighting' } | { owner: 'blur' }

/** What a new mask is made for: a module (its Mask row), or one streak (its Mask tab, where it is the streak's own), on this side of it. */
export type NewMaskTarget = { section?: MaskSection; streak?: number; mode: 'only' | 'exclude' }

/** The kinds of mask, as offered in Add and the empty list. */
export const ADD_KINDS: { kind: AddKind; name: string; line: string; title: string }[] = [
  { kind: 'subject', name: 'Select', line: 'Drag a box round it or click it', title: 'A model on this computer finds the subject and its edge (Settings → Selection has a precise one)' },
  { kind: 'outline', name: 'Draw', line: 'Click points round it', title: keyWords("Click points round the subject; drag to place each one, Option-drag to trace freehand. Double-click or Enter closes it.") },
  { kind: 'paint', name: 'Paint', line: 'Brush it on by hand', title: 'A mask you paint on the photo with a brush' },
  { kind: 'gradient', name: 'Gradient', line: 'Fades across the photo', title: 'Full at one end, fading away towards the other, like a graduated filter' },
  { kind: 'radial', name: 'Radial', line: 'A soft circle or oval', title: 'A soft circle: just the subject, or everything round it' },
]

/** A listed mask, as a module's selection can use one ("Use a mask"). */
export interface ListedMask {
  id: string
  name: string
}

/**
 * A Repeat's or Copy's pieces, as Recolour's Mask menu lists them under the
 * item's name: its original and each copy, ticked when the open part has it.
 */
export interface ListedCopies {
  id: string
  name: string
  pieces: { key: number | 'original'; name: string; on: boolean }[]
  /** Why none can be ticked in now (no room for another part); those ticked can still be taken out. */
  cannot?: string | null
}

/** Things built off a selection in other modules, used whole (SelectionMakers' structures): one group per module. */
export interface ListedStructures {
  group: string
  items: { id: string; name: string; title: string }[]
}

/** The glyph for Use a mask: a mask from the list (a stack of two). */
function UseGlyph() {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const }
  return (
    <svg className="mask-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <rect x="2.5" y="5.5" width="8" height="8" rx="1.5" {...p} />
      <path d="M5.5 3.5V3a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-.5" {...p} />
    </svg>
  )
}

/**
 * How a module makes its own selection: the same choices, words and order
 * as the Masks list's Add (ADD_KINDS), each module leaving out only what
 * makes no sense there, and Use a mask, which takes one from the Masks list
 * as it is (edited there). `list` is the Masks list's empty-state look, for a
 * module with nothing selected yet; `grid`, two even rows of buttons, for
 * making another (Recolour's next part, a new repeat).
 */
export function SelectionMakers({
  kinds,
  onMake,
  active = null,
  cannot = null,
  masks,
  onUse,
  look = 'grid',
  what = 'it',
  copies,
  onCopy,
  structures,
  onStructure,
}: {
  kinds: AddKind[]
  onMake: (kind: AddKind) => void
  /** The one under way, shown pressed (pressed again, it stops). */
  active?: AddKind | null
  /** Why nothing can be made now (no photo, no room). */
  cannot?: string | null
  masks?: ListedMask[]
  onUse?: (id: string) => void
  look?: 'grid' | 'list'
  /** What is selected, for the tooltips: "the part to recolour". */
  what?: string
  /** Recolour: Repeat's and Copy's pieces, listed after the masks; the menu stays open to tick more. */
  copies?: ListedCopies[]
  onCopy?: (repeat: string, key: number | 'original') => void
  /** Lighting: what other modules built off a selection (a Repeat's copies, a streak's bars), listed after the masks to use as a whole. */
  structures?: ListedStructures[]
  onStructure?: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])
  const shown = ADD_KINDS.filter((k) => kinds.includes(k.kind))
  const listed = masks ?? []
  const count = shown.length + (onUse ? 1 : 0)
  const cols = count <= 3 ? count : Math.ceil(count / 2)
  const groups = onCopy ? (copies ?? []) : []
  const built = onStructure ? (structures ?? []).filter((g) => g.items.length) : []
  // Copies need no mask of their own: they can be ticked when no mask can be made.
  const masksOff = !!cannot || !listed.length
  const copiesOff = !groups.some((g) => !g.cannot)
  const builtOff = !!cannot || !built.length
  const useOff = masksOff && copiesOff && builtOff
  const useTitle = !masksOff
    ? `Use a mask from the Masks list as ${what}: it stays there, changed there${groups.length ? ", or a Repeat's or Copy's copies" : built.length ? ', or a Repeat or streak as a whole' : ''}`
    : !copiesOff
      ? "A Repeat's or Copy's copies, ticked one by one"
      : !builtOff
        ? `A Repeat or streak as ${what}, as a whole`
        : (cannot ?? groups[0]?.cannot ?? 'No masks in the Masks list yet')
  const titleOf = (k: (typeof ADD_KINDS)[number]) => cannot ?? `${k.name} ${what}: ${k.title.charAt(0).toLowerCase()}${k.title.slice(1)}`
  const use = onUse && (
    <div className="menu-anchor" ref={ref}>
      <button className={`${look === 'list' ? 'mask-choice' : 'selection-maker'}${open ? ' on' : ''}`} disabled={useOff} title={useTitle} onClick={() => setOpen(!open)}>
        <UseGlyph />
        {look === 'list' ? (
          <span>
            <b>Use a mask</b>
            <small>One from the Masks list</small>
          </span>
        ) : (
          // One word, as its neighbours are: "Use a mask" didn't fit three to a row.
          <span>Mask</span>
        )}
      </button>
      {open && (
        <div className={`menu mask-menu${groups.length || built.length ? ' with-copies' : ''}`} role="menu">
          {(groups.length > 0 || built.length > 0) && listed.length > 0 && <div className="menu-label">Masks</div>}
          {listed.map((m) => (
            <button
              key={m.id}
              role="menuitem"
              className="menu-item"
              disabled={!!cannot}
              title={cannot ?? undefined}
              onClick={() => {
                setOpen(false)
                onUse!(m.id)
              }}
            >
              {m.name}
            </button>
          ))}
          {groups.map((g) => (
            <div key={g.id} className="copy-group" role="group" aria-label={g.name}>
              <div className="menu-label">{g.name}</div>
              {g.pieces.map((p) => (
                <button
                  key={p.key}
                  role="menuitemcheckbox"
                  aria-checked={p.on}
                  className={`menu-item copy-tick${p.on ? ' ticked' : ''}`}
                  disabled={!p.on && !!g.cannot}
                  title={p.on ? `Leave ${p.name.toLowerCase()} as it is` : (g.cannot ?? `Recolour ${p.name.toLowerCase()} of ${g.name}; tick more to add them`)}
                  // Stays open: more of its copies are ticked one after another.
                  onClick={() => onCopy!(g.id, p.key)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          ))}
          {built.map((g) => (
            <div key={g.group} className="copy-group" role="group" aria-label={g.group}>
              <div className="menu-label">{g.group}</div>
              {g.items.map((it) => (
                <button
                  key={it.id}
                  role="menuitem"
                  className="menu-item"
                  disabled={!!cannot}
                  title={cannot ?? it.title}
                  onClick={() => {
                    setOpen(false)
                    onStructure!(it.id)
                  }}
                >
                  {it.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
  if (look === 'list')
    return (
      <div className="mask-choices">
        {shown.map((k) => (
          <button key={k.kind} className={`mask-choice${active === k.kind ? ' on' : ''}`} disabled={!!cannot && active !== k.kind} title={titleOf(k)} onClick={() => onMake(k.kind)}>
            <MaskGlyph kind={k.kind} />
            <span>
              <b>{k.name}</b>
              <small>{k.line}</small>
            </span>
          </button>
        ))}
        {use}
      </div>
    )
  return (
    <div className="selection-makers" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {shown.map((k) => (
        <button key={k.kind} className={`selection-maker${active === k.kind ? ' on' : ''}`} disabled={!!cannot && active !== k.kind} title={titleOf(k)} onClick={() => onMake(k.kind)}>
          <MaskGlyph kind={k.kind} />
          <span>{k.name}</span>
        </button>
      ))}
      {use}
    </div>
  )
}

/**
 * A module's selection that is a mask from the Masks list (Use a mask):
 * said so, opened there to change it, or made the module's own copy.
 */
export function FromMasks({ name, onEdit, onOwn, cannotOwn = null }: { name: string; onEdit: () => void; onOwn: () => void; cannotOwn?: string | null }) {
  return (
    <div className="from-masks">
      <span className="from-masks-name" title="This selection is a mask from the Masks list: change it there, where it may be used by other modules too">
        From Masks: <b>{name}</b>
      </span>
      <div className="segmented">
        <button title="Open it in the Masks list to change it" onClick={onEdit}>
          Edit in Masks
        </button>
        <button disabled={!!cannotOwn} title={cannotOwn ?? 'A copy of it, this module’s own, changed here; the one in the list stays as it is'} onClick={onOwn}>
          Make its own
        </button>
      </div>
    </div>
  )
}

/** A small drawing of each kind of mask. */
export function MaskGlyph({ kind }: { kind: AddKind }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg className="mask-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      {kind === 'subject' && (
        <>
          <path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11" {...p} />
          <path d="M8 4.6c1.3 0 2 .9 2 2s-.7 2-2 2-2-.9-2-2 .7-2 2-2ZM4.9 12c.4-1.6 1.6-2.4 3.1-2.4s2.7.8 3.1 2.4" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </>
      )}
      {kind === 'outline' && (
        <>
          <path d="M3 11.5 4.5 4 11 2.5l2.5 6-5 5Z" {...p} />
          <circle cx="4.5" cy="4" r="1.3" fill="currentColor" />
          <circle cx="13.5" cy="8.5" r="1.3" fill="currentColor" />
          <circle cx="3" cy="11.5" r="1.3" fill="currentColor" />
        </>
      )}
      {kind === 'paint' && (
        <>
          <path d="M2.5 12.5c1.5 0 2.5-.8 2.6-2.2.1-1.1 1-1.8 2-1.5" {...p} />
          <path d="m7.2 8.6 5.6-6 1 1-6 5.6Z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        </>
      )}
      {kind === 'gradient' && (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" {...p} />
          <path d="M5 5.5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M5 8h6" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M5 10.5h6" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {kind === 'radial' && (
        <>
          <circle cx="8" cy="8" r="5.5" {...p} strokeDasharray="2 1.6" />
          <circle cx="8" cy="8" r="2.6" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
    </svg>
  )
}

export interface PickingState {
  index: number | null
  clicks: number
  /** The reading shown, smallest (0) to largest (2). */
  shown: number
  busy: boolean
  /** How much of the photo each reading takes, 0..1. */
  areas?: number[]
  /** Clicks leave parts out (Option flips it for one click). */
  leaveOut: boolean
  onLeaveOut: (on: boolean) => void
  /** For a module's own piece (Repeat's) or a subject to streak, shown there rather than here. */
  owner?: MaskOwner
  /** A new mask for a module or a streak, started from its Mask row or Mask tab: shown there too, rather than here. */
  forTarget?: boolean
}

const READINGS = [
  ['Part', 'The smallest thing the clicks could mean: a part of it'],
  ['More', 'In between'],
  ['Whole', 'The largest thing the clicks could mean: the whole subject'],
] as const


/** Selecting a subject, in its edit box (EditBox, with Cancel and Done): what the clicks found, and which reading to keep. */
export function PickPanel({ p, onPickReading }: { p: PickingState; onPickReading: (reading: number) => void; onPickDone?: (keep: boolean) => void }) {
  return (
    <EditBox at="pick">
      <div className="pick-panel">
        <p className="edit-box-hint">
          {p.clicks === 0
            ? 'Click the subject, or box it'
            : p.busy
              ? 'Finding it…'
              : p.leaveOut
                ? 'Click what to leave out'
                : 'Click to add a part'}
        </p>
        <div className="segmented pick-mode">
          <button className={!p.leaveOut ? 'on' : ''} title="Clicks add to the selection" onClick={() => p.onLeaveOut(false)}>
            Add
          </button>
          <button
            className={p.leaveOut ? 'on' : ''}
            disabled={p.clicks === 0}
            title={p.clicks === 0 ? 'Select something first, then click what should not be in it' : keyWords('Clicks take parts out of the selection (or Option-click)')}
            onClick={() => p.onLeaveOut(true)}
          >
            Leave out
          </button>
        </div>
        {p.clicks > 0 && (
          <div className="segmented pick-readings">
            {READINGS.map(([label, hint], r) => (
              <button key={label} className={p.shown === r ? 'on' : ''} title={hint} onClick={() => onPickReading(r)}>
                {label}
                {p.areas?.[r] !== undefined && <small className="pick-area"> {Math.max(1, Math.round(p.areas[r] * 100))}%</small>}
              </button>
            ))}
          </div>
        )}
        <PreciseOffer />
      </div>
    </EditBox>
  )
}

/**
 * Whether masks show on the photo while they are worked on (a red wash over
 * what each covers): one switch for the whole app, O on the keyboard.
 */
export const MaskOverlayContext = createContext<{ on: boolean; set: (on: boolean) => void }>({ on: true, set: () => undefined })

/** The overlay's switch, where masks are chosen and made. */
export function OverlayToggle() {
  const { on, set } = useContext(MaskOverlayContext)
  return (
    <button
      className={`overlay-toggle${on ? ' on' : ''}`}
      aria-pressed={on}
      title={on ? 'Hide the mask on the photo (O)' : 'Show the mask on the photo (O)'}
      onClick={() => set(!on)}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
        <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="2.2" fill="currentColor" />
        {!on && <path d="M2.5 13.5l11-11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />}
      </svg>
      Overlay
    </button>
  )
}
