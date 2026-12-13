import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EditBox } from '../EditBox'
import { ColourField } from '../ColourField'
import { ItemList } from '../ItemList'
import { Module, Slider } from '../controls'
import { PickPanel, type PickingState } from '../MasksPanel'
import { moduleSummary } from '../moduleSummary'
import { MAX_RECOLOURS, RECOLOUR_NATURAL, type RecolourItem, type RecolourTarget } from '../../engine/recolour'
import { takesCopy } from '../../engine/recolourCopies'
import type { Palette } from '../../engine/palette'
import { type BlendParams, MAX_MASKS } from '../../engine/types'
import type { LoadedImage } from '../loadedImage'

/** A Repeat or Copy item a part can be the copies of: named as its own module lists it, how many copies it has, why it does nothing (off, nothing to copy). */
export interface RecolourRepeatChoice {
  id: string
  name: string
  count: number
  /** Whether it has an original in the photo to recolour (not hidden or taken out). */
  hasOriginal: boolean
  idle: string | null
}

/** A part's copies with copy `k` (or the original) put in or taken out; every copy in is All copies. */
export function toggledTarget(of: RecolourTarget, k: number | 'original', count: number): RecolourTarget {
  if (k === 'original') return { ...of, original: !of.original }
  const now = of.copies === 'all' ? Array.from({ length: count }, (_, i) => i) : of.copies.filter((i) => i < count)
  const next = now.includes(k) ? now.filter((i) => i !== k) : [...now, k].sort((a, b) => a - b)
  return { ...of, copies: count > 0 && next.length >= count ? 'all' : next }
}

/** What a part of a repeat's copies takes, short: "Copies 2, 4 · original". */
export function targetSummary(of: RecolourTarget, count: number): string {
  const ks = of.copies === 'all' ? null : of.copies.filter((k) => k < count)
  const copies = ks === null ? (count ? 'All copies' : '') : !ks.length ? '' : ks.length > 4 ? `${ks.length} copies` : `${ks.length === 1 ? 'Copy' : 'Copies'} ${ks.map((k) => k + 1).join(', ')}`
  if (!copies) return of.original ? 'Original' : 'Nothing chosen'
  return of.original ? `${copies} · original` : copies
}

/** Rows of number chips with no lone one at the end: as few rows as fit eight across, shared out evenly. */
const chipColumns = (n: number) => Math.max(1, Math.ceil(n / Math.max(1, Math.ceil(n / 8))))

interface Props {
  blend: BlendParams
  /** Repeat's and Copy's items, for a part that is their copies. */
  repeatChoices: RecolourRepeatChoice[]
  /** A new part: a repeat's copies. */
  onAddCopies: (repeat: string) => void
  items: RecolourItem[]
  open: number | null
  onOpen: (i: number | null) => void
  image: LoadedImage | null
  palette: Palette
  /** Making a new part: the same choices as the Masks list's Add (SelectionMakers). */
  makers: ReactNode
  pickingView: PickingState | null
  choosePickReading: (reading: number) => void
  finishPicking: (keep: boolean) => void
  setItem: (i: number, patch: Partial<RecolourItem>, step?: string | null) => void
  onRemove: (i: number) => void
  onToggle: (i: number) => void
  onDuplicate: (i: number) => void
  onMove: (from: number, to: number) => void
  /** The open part's own mask settings (brush it in or out, its edge), as Repeat's piece has them. */
  partSettings: ReactNode
  /** Something on the photo has Esc and Delete for now. */
  keysOff: boolean
}

const MODES: [RecolourItem['mode'], string, string][] = [
  ['colour', 'Colour', 'The part takes the new colour, keeping its own light and shade'],
  ['hue', 'Hue only', 'Only the hue changes: the part keeps its own strength of colour'],
  ['asShot', 'As shot', 'The part keeps the colours it was taken with: Colour and Black & white leave it'],
]

const css = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`

/**
 * Recolour: parts of the photo in new colours. Select or draw a part and it
 * takes the next colour at once; open it to change the colour, how strongly,
 * or to keep it as shot instead.
 */
export function RecolourModule({ blend, repeatChoices, onAddCopies, items, open, onOpen, image, palette, makers, pickingView, choosePickReading, finishPicking, setItem, onRemove, onToggle, onDuplicate, onMove, partSettings, keysOff }: Props) {
  const masks = blend.effects.masks
  const full = items.length >= MAX_RECOLOURS
  const masksFull = masks.length >= MAX_MASKS
  const selecting = pickingView?.owner === 'recolour'
  const openOne = open !== null && open < items.length ? open : null
  const openItem = openOne !== null ? items[openOne] : undefined
  const openMaskAt = openItem ? masks.findIndex((m) => m.id === openItem.source) : -1
  // Selecting a new part (not the open one again).
  const selectingNew = selecting && !(pickingView!.index !== null && pickingView!.index === openMaskAt)
  const choiceOf = (it: RecolourItem) => (it.of ? repeatChoices.find((c) => c.id === it.of!.repeat) : undefined)
  const nameOf = (it: RecolourItem, i: number) => (it.of ? (choiceOf(it)?.name ?? 'Repeat gone') : (masks.find((m) => m.id === it.source)?.name ?? `Part ${i + 1}`))
  const summaryOf = (it: RecolourItem) => {
    if (it.of) {
      const c = choiceOf(it)
      if (!c) return 'Its Repeat or Copy is gone'
      return c.idle ?? targetSummary(it.of, c.count)
    }
    return `${MODES.find(([m]) => m === it.mode)?.[1]}${it.mode !== 'asShot' && !it.keep ? ' · graded' : ''}`
  }
  const sampleWithout = (b: BlendParams): BlendParams => (b.effects.recolour ? { ...b, effects: { ...b.effects, recolour: { ...b.effects.recolour, enabled: false } } } : b)
  return (
    <Module id="recolour" title="Recolour" summary={moduleSummary('recolour', blend)}>
      {makers}
      <FromRepeat choices={repeatChoices} cannot={!image ? 'Open a photo first' : full ? `Up to ${MAX_RECOLOURS} parts` : !repeatChoices.length ? 'No Repeat or Copy in this edit yet' : null} onChoose={onAddCopies} />
      {selectingNew && pickingView && <PickPanel p={pickingView} onPickReading={choosePickReading} onPickDone={finishPicking} />}
      <EditBox at="recolour" />
      <ItemList
        open={openOne}
        onOpen={onOpen}
        onMove={onMove}
        keysOff={keysOff}
        items={items.map((it, i) => ({
          key: it.id,
          name: nameOf(it, i),
          icon: it.mode === 'asShot' ? <i className="recolour-chip as-shot" /> : <i className="recolour-chip" style={{ background: css(it.colour.source === 'manual' ? it.colour.colour : palette[it.colour.source]) }} />,
          summary: summaryOf(it),
          label: nameOf(it, i).toLowerCase(),
          on: it.enabled,
          onToggle: () => onToggle(i),
          onRemove: () => onRemove(i),
          onDuplicate: () => onDuplicate(i),
          full: full ? `Up to ${MAX_RECOLOURS} parts` : masksFull && !it.of ? 'No room for another mask' : undefined,
        }))}
      >
        {openItem && openOne !== null && (
          <div className="recolour-item">
            <EditBox at={`recolour/${openOne}`} />
            {selecting && !selectingNew && pickingView && <PickPanel p={pickingView} onPickReading={choosePickReading} onPickDone={finishPicking} />}
            <div className="segmented recolour-mode" role="tablist">
              {MODES.map(([mode, label, hint]) => (
                <button key={mode} role="tab" aria-selected={openItem.mode === mode} className={openItem.mode === mode ? 'on' : ''} title={hint} onClick={() => setItem(openOne, { mode }, `${nameOf(openItem, openOne)}: ${label.toLowerCase()}`)}>
                  {label}
                </button>
              ))}
            </div>
            {openItem.mode !== 'asShot' && (
              <>
                <ColourField
                  label="New colour"
                  value={openItem.colour}
                  palette={palette}
                  onChange={(colour) => setItem(openOne, { colour }, `${nameOf(openItem, openOne)}: colour`)}
                  sampleWithout={sampleWithout}
                />
                <div className="field valued">
                  <span title="Whether the look's Colour and Black & white change the colour picked here">Shows</span>
                  <div className="segmented">
                    {(
                      [
                        [true, 'As picked', 'The part shows the colour picked here: Colour and Black & white leave it. Tone, glow and grain still go over it'],
                        [false, 'Graded', "Colour and Black & white grade it with the rest of the photo, so parts in a row take the photo's look together. A palette can change the colour picked"],
                      ] as const
                    ).map(([keep, label, hint]) => (
                      <button key={label} className={!!openItem.keep === keep ? 'on' : ''} title={hint} onClick={() => !!openItem.keep !== keep && setItem(openOne, { keep }, `${nameOf(openItem, openOne)}: ${keep ? 'shown as picked' : 'graded with the photo'}`)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <Slider
                  label="Strength"
                  title="How much of the new colour: less lets the part's own colour through"
                  value={openItem.strength}
                  def={1}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(strength) => setItem(openOne, { strength })}
                />
                <Slider
                  label="Brightness"
                  title="Its own light, or the new colour's: toward the colour's, a pale colour makes the part pale and a dark one dark, its light and shade kept"
                  value={openItem.brightness ?? 0}
                  def={RECOLOUR_NATURAL.brightness}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => (v <= 0.005 ? 'Its own' : v >= 0.995 ? 'The colour’s' : `${Math.round(v * 100)}%`)}
                  onChange={(brightness) => setItem(openOne, { brightness })}
                />
                <Slider
                  label="Highlights"
                  title="How much the brightest parts (reflections, lit windows) keep their own colour"
                  value={openItem.highlights ?? 0}
                  def={RECOLOUR_NATURAL.highlights}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => (v <= 0.005 ? 'Off' : `${Math.round(v * 100)}%`)}
                  onChange={(highlights) => setItem(openOne, { highlights })}
                />
                <Slider
                  label="Variation"
                  title="How much of the part's own differences in colour show through: none is one even colour, more keeps panels and reflections a little different"
                  value={openItem.variation ?? 0}
                  def={RECOLOUR_NATURAL.variation}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => (v <= 0.005 ? 'Even' : `${Math.round(v * 100)}%`)}
                  idle={openItem.mode === 'hue' ? 'Hue only keeps the part’s own strength of colour' : false}
                  onChange={(variation) => setItem(openOne, { variation })}
                />
              </>
            )}
            {/* Its selection: Reshape or Select again, its brush and edge (the same as every module's); or which copies. */}
            {openItem.of ? <CopiesOf of={openItem.of} choices={repeatChoices} onChange={(of, step) => setItem(openOne, { of }, step)} /> : partSettings}
          </div>
        )}
      </ItemList>
    </Module>
  )
}

/**
 * Making a part from a Repeat's or Copy's copies: a menu of their items,
 * each with how many copies it has. No mask is made: the part is the copies.
 */
function FromRepeat({ choices, cannot, onChoose }: { choices: RecolourRepeatChoice[]; cannot: string | null; onChoose: (id: string) => void }) {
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
  return (
    <div className="menu-anchor" ref={ref}>
      <button
        className={`selection-maker recolour-from-repeat${open ? ' on' : ''}`}
        disabled={!!cannot}
        title={cannot ?? "Recolour a Repeat's or Copy's copies, or its original: choose which once it is made, here or on the photo"}
        onClick={() => setOpen(!open)}
      >
        <RepeatGlyph />
        <span>Repeat or Copy</span>
      </button>
      {open && (
        <div className="menu mask-menu recolour-from-repeat-menu" role="menu">
          {choices.map((c) => (
            <button
              key={c.id}
              role="menuitem"
              className="menu-item"
              title={c.idle ?? `Recolour ${c.name}'s copies`}
              onClick={() => {
                setOpen(false)
                onChoose(c.id)
              }}
            >
              <span>{c.name}</span>
              <small>{c.idle ?? `${c.count} ${c.count === 1 ? 'copy' : 'copies'}`}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A glyph for a repeat's copies: the piece and two copies after it. */
function RepeatGlyph() {
  return (
    <svg className="mask-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <rect x="1.5" y="5" width="5" height="6" rx="1" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="1.2" />
      <rect x="6.5" y="5" width="4" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <rect x="11.5" y="5" width="3" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.6" />
    </svg>
  )
}

/**
 * An open part that is a repeat's copies: which Repeat or Copy, then which of
 * its pieces, as chips: the original, all its copies, or each by its number
 * (the numbers on the photo).
 */
function CopiesOf({ of, choices, onChange }: { of: RecolourTarget; choices: RecolourRepeatChoice[]; onChange: (of: RecolourTarget, step: string) => void }) {
  const c = choices.find((x) => x.id === of.repeat)
  const name = c?.name ?? 'Repeat gone'
  const count = c?.count ?? 0
  const all = of.copies === 'all'
  const cols = chipColumns(count)
  const toggle = (k: number | 'original') => {
    const next = toggledTarget(of, k, count)
    const on = k === 'original' ? next.original : takesCopy(next, k)
    onChange(next, `${name}: ${k === 'original' ? 'original' : `copy ${k + 1}`} ${on ? 'recoloured' : 'as it is'}`)
  }
  return (
    <div className="recolour-of">
      <div className="field">
        <span title="The Repeat or Copy whose copies this part recolours">Of</span>
        <select
          value={of.repeat}
          title="The Repeat or Copy whose copies this part recolours"
          onChange={(e) => {
            const to = choices.find((x) => x.id === e.target.value)
            if (to) onChange({ repeat: to.id, original: false, copies: 'all' }, `Recolour: ${to.name.toLowerCase()}'s copies`)
          }}
        >
          {!c && (
            <option value={of.repeat} disabled>
              {name}
            </option>
          )}
          {choices.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      {c?.idle && <p className="hint-line">{c.idle}</p>}
      {c && (
        <>
          <div className="segmented recolour-of-which">
            <button
              className={of.original ? 'on' : ''}
              aria-pressed={of.original}
              disabled={!c.hasOriginal}
              title={c.hasOriginal ? 'The original in this colour too, where it is in the photo' : 'The original is out of the photo'}
              onClick={() => toggle('original')}
            >
              Original
            </button>
            <button
              className={all && count > 0 ? 'on' : ''}
              aria-pressed={all && count > 0}
              disabled={!count}
              title="Every copy, as many as there are"
              onClick={() => onChange({ ...of, copies: all ? [] : 'all' }, `${name}: ${all ? 'no copies' : 'all copies'} recoloured`)}
            >
              All copies
            </button>
          </div>
          {count > 0 && (
            <div className="chips recolour-copies-pick">
              {Array.from({ length: count }, (_, k) => {
                const on = takesCopy(of, k)
                return (
                  <button
                    key={k}
                    className={on ? 'on' : ''}
                    aria-pressed={on}
                    style={{ flexBasis: `calc(${100 / cols}% - 4px)` }}
                    title={`Copy ${k + 1}, numbered on the photo: ${on ? 'click to leave it as it is' : 'click to recolour it'}`}
                    onClick={() => toggle(k)}
                  >
                    {k + 1}
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
