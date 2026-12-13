import { useEffect, useRef, type ReactNode } from 'react'
import { EditBox } from '../EditBox'
import { ColourField } from '../ColourField'
import { ItemList } from '../ItemList'
import { Module, Slider } from '../controls'
import { PickPanel, type PickingState } from '../MasksPanel'
import { moduleSummary } from '../moduleSummary'
import { gradedOf, MAX_RECOLOURS, RECOLOUR_NATURAL, type RecolourItem, type RecolourTarget } from '../../engine/recolour'
import { inUse, type StackModuleId } from '../moduleCatalog'
import { colourBetween, takesCopy, turnedColour } from '../../engine/recolourCopies'
import type { Palette } from '../../engine/palette'
import { type BlendParams, type ColourChoice, MAX_MASKS } from '../../engine/types'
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
  // Copies in a row said as one: "Copies 1–6".
  const runs: string[] = []
  for (let i = 0; ks && i < ks.length; ) {
    let j = i
    while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++
    runs.push(j - i >= 2 ? `${ks[i] + 1}–${ks[j] + 1}` : j > i ? `${ks[i] + 1}, ${ks[j] + 1}` : `${ks[i] + 1}`)
    i = j + 1
  }
  const said = runs.join(', ')
  const copies = ks === null ? (count ? 'All copies' : '') : !ks.length ? '' : said.split(', ').length > 4 ? `${ks.length} copies` : `${ks.length === 1 ? 'Copy' : 'Copies'} ${said}`
  if (!copies) return of.original ? 'Original' : 'Nothing chosen'
  return of.original ? `${copies} · original` : copies
}

/**
 * Whether the module's body is unfolded (it is only there then) and
 * scrolled into view: said as it changes, and false once it goes.
 */
function InView({ onShown }: { onShown: (shown: boolean) => void }) {
  const at = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const body = at.current?.closest('.module-body')
    if (!body) return
    const seen = new IntersectionObserver(([e]) => onShown(e.isIntersecting))
    seen.observe(body)
    return () => {
      seen.disconnect()
      onShown(false)
    }
  }, [onShown])
  return <span ref={at} hidden />
}

/** Rows of number chips with no lone one at the end: as few rows as fit eight across, shared out evenly. */
const chipColumns = (n: number) => Math.max(1, Math.ceil(n / Math.max(1, Math.ceil(n / 8))))

interface Props {
  blend: BlendParams
  /** Repeat's and Copy's items, for a part that is their copies (made from Select, a click on a copy, or the Mask menu). */
  repeatChoices: RecolourRepeatChoice[]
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
  /** Whether its panel is unfolded and in view: the photo's copies can be clicked to recolour them then. */
  onShown?: (shown: boolean) => void
}

const MODES: [RecolourItem['mode'], string, string][] = [
  ['colour', 'Colour', 'The part takes the new colour, keeping its own light and shade'],
  ['hue', 'Hue only', 'Only the hue changes: the part keeps its own strength of colour'],
  ['asShot', 'As shot', 'The part keeps the colours it was taken with: Colour and Black & white leave it'],
]

const css = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`
/** A colour choice as it shows: a palette's colour read from the photo's palette. */
const colourOf = (c: ColourChoice, palette: Palette): [number, number, number] => (c.source === 'manual' ? c.colour : palette[c.source])
/** The look's modules a part can be graded by (or kept out of): Graded does nothing while none of them is doing anything. */
const GRADING: StackModuleId[] = ['colour', 'stock', 'pop', 'split', 'mono']
/** Graded's idle note (Slider idle): while none of the look's colour modules does anything, there is nothing to grade a part with. */
export const gradedIdle = (b: BlendParams): string | false => (GRADING.some((id) => inUse(id, b)) ? false : 'Colour is off')
/** A part of copies whose pieces go from its first colour to its last. */
const firstToLast = (it: RecolourItem) => !!it.of && it.across === 'steps' && !!it.colourTo

/**
 * Recolour: parts of the photo in new colours. Select or draw a part and it
 * takes the next colour at once; open it to change the colour, how strongly,
 * or to keep it as shot instead.
 */
export function RecolourModule({ blend, repeatChoices, items, open, onOpen, palette, makers, pickingView, choosePickReading, finishPicking, setItem, onRemove, onToggle, onDuplicate, onMove, partSettings, keysOff, onShown }: Props) {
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
      if (c.idle) return c.idle
      const which = targetSummary(it.of, c.count)
      return firstToLast(it) ? `First to last · ${which.charAt(0).toLowerCase()}${which.slice(1)}` : which
    }
    const g = gradedOf(it)
    return `${MODES.find(([m]) => m === it.mode)?.[1]}${it.mode === 'asShot' || g <= 0.005 ? '' : g >= 0.995 ? ' · graded' : ` · ${Math.round(g * 100)}% graded`}`
  }
  const sampleWithout = (b: BlendParams): BlendParams => (b.effects.recolour ? { ...b, effects: { ...b.effects, recolour: { ...b.effects.recolour, enabled: false } } } : b)
  return (
    <Module id="recolour" title="Recolour" summary={moduleSummary('recolour', blend)}>
      {makers}
      {selectingNew && pickingView && <PickPanel p={pickingView} onPickReading={choosePickReading} onPickDone={finishPicking} />}
      {onShown && <InView onShown={onShown} />}
      <EditBox at="recolour" />
      <ItemList
        open={openOne}
        onOpen={onOpen}
        onMove={onMove}
        keysOff={keysOff}
        items={items.map((it, i) => ({
          key: it.id,
          name: nameOf(it, i),
          icon:
            it.mode === 'asShot' ? (
              <i className="recolour-chip as-shot" />
            ) : firstToLast(it) ? (
              // First to last: the colours its pieces go through.
              <i className="recolour-chip" style={{ background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((t) => css(colourBetween(colourOf(it.colour, palette), colourOf(it.colourTo!, palette), t, it.wayRound === 'long'))).join(', ')})` }} />
            ) : (
              <i className="recolour-chip" style={{ background: css(colourOf(it.colour, palette)) }} />
            ),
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
                {openItem.of && (
                  <div className="field valued">
                    <span title="One colour for every piece, or each piece a colour of its own, going from the first colour to the last">Colours</span>
                    <div className="segmented">
                      <button className={!firstToLast(openItem) ? 'on' : ''} title="Every piece in the same colour" onClick={() => firstToLast(openItem) && setItem(openOne, { across: 'one' }, `${nameOf(openItem, openOne)}: one colour`)}>
                        One colour
                      </button>
                      <button
                        className={firstToLast(openItem) ? 'on' : ''}
                        title="The pieces go from the first colour to the last in order: the original first, then copy 1, 2 and on"
                        onClick={() => {
                          if (firstToLast(openItem)) return
                          // Started somewhere visible: the last colour two thirds of the way round the wheel, the long way.
                          const first = colourOf(openItem.colour, palette)
                          setItem(
                            openOne,
                            { across: 'steps', ...(openItem.colourTo ? {} : { colourTo: { source: 'manual' as const, colour: turnedColour(first, 240) } }), ...(openItem.wayRound ? {} : { wayRound: 'long' as const }) },
                            `${nameOf(openItem, openOne)}: first to last`,
                          )
                        }}
                      >
                        First to last
                      </button>
                    </div>
                  </div>
                )}
                <ColourField
                  label={firstToLast(openItem) ? 'First' : 'New colour'}
                  title={firstToLast(openItem) ? 'The first piece’s colour: the original if the part has it, else its first copy' : undefined}
                  value={openItem.colour}
                  palette={palette}
                  onChange={(colour) => setItem(openOne, { colour }, `${nameOf(openItem, openOne)}: ${firstToLast(openItem) ? 'first colour' : 'colour'}`)}
                  sampleWithout={sampleWithout}
                />
                {firstToLast(openItem) && (
                  <>
                    <ColourField
                      label="Last"
                      title="The last piece’s colour: the pieces between go evenly from the first to this"
                      value={openItem.colourTo!}
                      palette={palette}
                      onChange={(colourTo) => setItem(openOne, { colourTo }, `${nameOf(openItem, openOne)}: last colour`)}
                      sampleWithout={sampleWithout}
                    />
                    <div className="field valued">
                      <span title="Which way round the colour wheel the pieces go from the first colour to the last">Way round</span>
                      <div className="segmented">
                        {(
                          [
                            ['short', 'Short', 'The nearer way round the wheel: through the colours between the two'],
                            ['long', 'Long', 'The other way round the wheel: through every other colour, as a rainbow'],
                          ] as const
                        ).map(([way, label, hint]) => (
                          <button key={way} className={(openItem.wayRound ?? 'short') === way ? 'on' : ''} title={hint} onClick={() => (openItem.wayRound ?? 'short') !== way && setItem(openOne, { wayRound: way }, `${nameOf(openItem, openOne)}: the ${way} way round`)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
                <Slider
                  label="Graded"
                  title="How much Colour, Film stock, Colour pop, Split tone and Black & white change the part: none shows the colour picked here"
                  value={gradedOf(openItem)}
                  def={0}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => (v <= 0.005 ? 'As picked' : v >= 0.995 ? 'Graded' : `${Math.round(v * 100)}%`)}
                  idle={gradedIdle(blend)}
                  onChange={(graded) => setItem(openOne, { graded, keep: undefined })}
                />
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
