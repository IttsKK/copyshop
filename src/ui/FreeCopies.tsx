import { useRef, useState } from 'react'
import { useDragOrder } from './useDragOrder'
import { AngleDial } from './AngleDial'
import { ColourPicker } from './ColourPicker'
import { CloseIcon } from './icons'
import { keyWords } from '../platform/os'
import { Slider } from './controls'
import { freeStack, fromStack, restack, withoutCopies, type FreeCopy, type RepeatParams } from '../engine/repeatParams'
import type { FreePick } from './RepeatHandles'
import { besideOf } from './copyPlace'

const pct = (v: number) => `${Math.round(v * 100)}%`
const hex = (c: [number, number, number]) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`
/** A copy's first colour, when it is given one: a warm red, to see at once. */
const START_COLOUR: [number, number, number] = [0.85, 0.27, 0.22]

/** A copy's few words: its size, turn, mirror and the edges it is on. */
function copyWords(c: FreeCopy): string {
  const parts = [`${Math.round(c.scale * 100)}%`]
  if (Math.round(c.turn) !== 0) parts.push(`${Math.round(c.turn)}°`)
  if (c.flipX) parts.push('flipped')
  if (c.snap?.length) parts.push(`on the ${c.snap.join(' and ')} edge`)
  if (c.colour) parts.push('coloured')
  return parts.join(' · ')
}

/**
 * Free's copies, listed: the original and each copy, numbered as on the
 * photo. A row chosen opens to tweak that one (and picks it on the photo);
 * × takes it away. Lighter than the repeats' own list it sits in: these are
 * parts of one repeat, not repeats.
 */
export function FreeCopies({
  r,
  box,
  picked,
  onPick,
  set,
}: {
  r: RepeatParams
  box: { x: number; y: number; width: number; height: number } | null
  picked: FreePick
  onPick?: (k: FreePick) => void
  set: (patch: Partial<RepeatParams>, step?: string) => void
}) {
  const free = r.free ?? []
  // Whose colour is being picked (-1 the original), its picker open under its row.
  const [colouring, setColouring] = useState<number | null>(null)
  const home: FreeCopy | null = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, scale: 1, turn: 0 } : null
  const original = r.original === null ? null : (r.original ?? home)
  const put = (k: number, c: FreeCopy, step: string) =>
    k < 0 ? set({ original: c }, `original:${step}`) : set({ free: free.map((q, i) => (i === k ? c : q)) }, `free:${step}${k}`)
  const remove = (k: number) => {
    set(withoutCopies(r, [k]), k < 0 ? 'original' : 'free:remove')
    onPick?.([])
  }
  /** The stack in a new order (back to front): the chosen keep being chosen. */
  const reorder = (keys: number[]) => {
    const { patch, moved } = fromStack(r, keys)
    set(patch, 'free:order')
    onPick?.(picked.map((k) => moved.get(k) ?? k))
  }
  const restackChosen = (ks: number[], by: 1 | -1 | 'front' | 'back') => reorder(restack(freeStack(r), ks, by))
  const listRef = useRef<HTMLDivElement>(null)
  // Front first, as layers are listed: dragged rows go up (forward) or down (back).
  const stack = freeStack(r)
  const shown = stack.slice().reverse()
  const { dragging, startAt, dragClass } = useDragOrder(listRef, 'y', shown.length > 1 ? (from, to) => {
    const next = shown.slice()
    const [k] = next.splice(from, 1)
    next.splice(to, 0, k)
    reorder(next.reverse())
  } : null, 'y')
  // Several chosen: changed together.
  const copyOf = (k: number) => (k < 0 ? original : free[k])
  const chosen = picked.filter((k) => copyOf(k))
  const together = (change: (c: FreeCopy) => FreeCopy, step: string) => {
    const patch: Partial<RepeatParams> = {}
    if (chosen.includes(-1) && original) patch.original = change(original)
    if (chosen.some((k) => k >= 0)) patch.free = free.map((q, i) => (chosen.includes(i) ? change(q) : q))
    set(patch, `free:${step}`)
  }
  const first = chosen.length > 1 ? copyOf(chosen[0]) : null
  const add = () => {
    // Beside the last (or the original), as big as it is, clear of it: to its
    // right, or, with no room there, at the left of the row below (or above).
    const like = free[free.length - 1] ?? original ?? home
    if (!like) return
    const at = besideOf(like, box)
    const c: FreeCopy = { x: at.x, y: at.y, scale: like.scale, turn: like.turn, ...(like.snap && at.y === like.y ? { snap: like.snap } : {}) }
    set({ free: [...free, c] }, 'free:add')
    onPick?.([free.length])
  }
  const rowOf = (k: number) => (k < 0 ? { k, c: original, name: 'Selection', mark: 'S' } : { k, c: free[k] as FreeCopy | null, name: `Copy ${k + 1}`, mark: `${k + 1}` })
  const rows = shown.map(rowOf)
  const order = (ks: number[]) => (
    <div className="row copy-order">
      <button title="In front of every other copy (Cmd+Shift+])" onClick={() => restackChosen(ks, 'front')}>To front</button>
      <button title="One step forward (Cmd+])" onClick={() => restackChosen(ks, 1)}>Forward</button>
      <button title="One step back (Cmd+[)" onClick={() => restackChosen(ks, -1)}>Back</button>
      <button title="Behind every other copy (Cmd+Shift+[)" onClick={() => restackChosen(ks, 'back')}>To back</button>
    </div>
  )
  return (
    <>
    {first && (
      <div className="copy-chosen">
        <div className="copy-chosen-head">
          <span>{`${chosen.length} chosen`}</span>
          <button className="link" title="Choose none of them" onClick={() => onPick?.([])}>
            Deselect
          </button>
        </div>
        <Slider
          label="Size"
          title="Sizes them all by the same amount, each kept as much bigger or smaller than the others as it is"
          value={first.scale}
          min={0.05}
          max={3}
          step={0.01}
          format={pct}
          onChange={(v) => {
            const f = v / Math.max(first.scale, 0.01)
            together((c) => ({ ...c, scale: Math.round(Math.min(4, Math.max(0.05, c.scale * f)) * 1000) / 1000 }), 'size')
          }}
        />
        <AngleDial
          look="turn"
          label="Turn"
          title="Turns them all by the same amount"
          value={first.turn}
          min={-180}
          max={180}
          zero={-90}
          onChange={(v) => {
            const d = v - first.turn
            together((c) => ({ ...c, turn: ((((c.turn + d + 180) % 360) + 360) % 360) - 180 }), 'turn')
          }}
        />
        <Slider label="Opacity" title="Their opacity, all the same" value={first.opacity ?? 1} def={1} min={0} max={1} step={0.01} format={pct} onChange={(v) => together((c) => ({ ...c, opacity: v < 0.999 ? v : undefined }), 'opacity')} />
        <div className="row">
          <button
            title="Mirror them all left to right"
            onClick={() => {
              const flip = !chosen.every((k) => copyOf(k)?.flipX)
              together((c) => ({ ...c, flipX: flip || undefined }), 'flip')
            }}
          >
            {chosen.every((k) => copyOf(k)?.flipX) ? 'Unflip all' : 'Flip all'}
          </button>
          <button
            title="Take them all away (the selection, out of the photo)"
            onClick={() => {
              set(withoutCopies(r, chosen), 'free:remove')
              onPick?.([])
            }}
          >
            Take them away
          </button>
        </div>
        {order(chosen)}
      </div>
    )}
    <div className={`copy-list${dragging ? ' reordering' : ''}`} role="list" aria-label="Copies, front first" ref={listRef}>
      {rows.map(({ k, c, name, mark }, i) => {
        const open = picked.length === 1 && picked[0] === k && !!c
        const isChosen = picked.includes(k) && !!c
        const words = !c ? 'Taken out, its place filled' : k < 0 && r.original === undefined ? 'In its place' : copyWords(c)
        return (
          <div key={k} role="listitem" data-drag className={`copy-row${open ? ' open' : ''}${isChosen && !open ? ' chosen' : ''}${!c ? ' gone' : ''}${dragClass(i, rows.length)}`}>
            <div
              className="copy-row-head"
              onPointerDown={startAt(i)}
              onClick={(e) => {
                if (!c) return
                // Shift or ⌘: in or out of the chosen ones, to change several together.
                if (e.shiftKey || e.metaKey) onPick?.(picked.includes(k) ? picked.filter((q) => q !== k) : [...picked, k])
                else onPick?.(open ? [] : [k])
              }}
              title={c ? keyWords('Choose it: its settings here, its handles on the photo. Shift-click to choose several; drag up or down to put it in front or behind') : undefined}
            >
              <span className={`copy-mark${k < 0 ? ' original' : ''}`}>{mark}</span>
              <span className="copy-name">{name}</span>
              <span className="copy-words">{words}</span>
              {c ? (
                <button
                  className="icon"
                  title={k < 0 ? 'Take the selection out: its place is filled from the colours round it' : 'Take this copy away'}
                  aria-label={`Remove ${name}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    remove(k)
                  }}
                >
                  <CloseIcon />
                </button>
              ) : (
                <button
                  className="link"
                  title="The selection back where it is in the photo"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ original: undefined }, 'original')
                  }}
                >
                  Put back
                </button>
              )}
            </div>
            {open && c && (
              <div className="copy-row-body">
                <Slider label="Size" title="Its size against the selection" value={c.scale} def={1} min={0.05} max={3} step={0.01} format={pct} onChange={(scale) => put(k, { ...c, scale }, 'size')} />
                <AngleDial look="turn" label="Turn" title="How far it is turned" value={c.turn} def={0} min={-180} max={180} zero={-90} onChange={(turn) => put(k, { ...c, turn }, 'turn')} />
                <Slider label="Opacity" title="Its own opacity" value={c.opacity ?? 1} def={1} min={0} max={1} step={0.01} format={pct} onChange={(v) => put(k, { ...c, opacity: v < 0.999 ? v : undefined }, 'opacity')} />
                <div className="field valued copy-colour">
                  <span title="A colour of its own: its light and shade kept, the colour's hue and strength, as a Color layer">Colour</span>
                  <button
                    className={`copy-swatch${c.colour ? '' : ' none'}${colouring === k ? ' on' : ''}`}
                    style={c.colour ? { background: hex(c.colour) } : undefined}
                    title={c.colour ? 'Change its colour' : 'Give it a colour of its own'}
                    onClick={() => {
                      if (!c.colour) put(k, { ...c, colour: START_COLOUR }, 'colour')
                      setColouring(colouring === k && c.colour ? null : k)
                    }}
                  >
                    {c.colour ? '' : 'None'}
                  </button>
                  {c.colour && (
                    <button
                      className="link"
                      title="Back to its own colours"
                      onClick={() => {
                        put(k, { ...c, colour: undefined, colourAmount: undefined }, 'colour')
                        setColouring(null)
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {colouring === k && c.colour && <ColourPicker value={c.colour} onChange={(colour) => put(k, { ...c, colour }, 'colour')} />}
                {c.colour && (
                  <Slider
                    label="Amount"
                    title="How much of the colour: less, more of its own shows through"
                    value={c.colourAmount ?? 1}
                    def={1}
                    min={0}
                    max={1}
                    step={0.01}
                    format={pct}
                    onChange={(v) => put(k, { ...c, colourAmount: v < 0.999 ? v : undefined }, 'colour amount')}
                  />
                )}
                {stack.length > 1 && order([k])}
                <label className="check-row" title="Mirrored left to right">
                  <input type="checkbox" checked={!!c.flipX} onChange={(e) => put(k, { ...c, flipX: e.target.checked || undefined }, 'flip')} />
                  Flipped
                </label>
                {!!c.snap?.length && (
                  <p className="hint-line">
                    {`Kept on the photo's ${c.snap.join(' and ')} edge `}
                    <button className="link" title="Let it go from the edge, to move freely" onClick={() => put(k, { ...c, snap: undefined }, 'snap')}>
                      Let go
                    </button>
                  </p>
                )}
              </div>
            )}
          </div>
        )
      })}
      {!original && (
        <div role="listitem" className="copy-row gone">
          <div className="copy-row-head">
            <span className="copy-mark original">S</span>
            <span className="copy-name">Selection</span>
            <span className="copy-words">Taken out, its place filled</span>
            <button className="link" title="The selection back where it is in the photo" onClick={() => set({ original: undefined, originalLayer: undefined }, 'original')}>
              Put back
            </button>
          </div>
        </div>
      )}
      <button className="copy-add" disabled={!home} title="Another copy, beside the last, as big as it is" onClick={add}>
        Add copy
      </button>
    </div>
    </>
  )
}
