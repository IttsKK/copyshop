import { useEffect, useRef, useState } from 'react'
import { keyWords } from '../platform/os'
import { repeatCopies } from '../engine/repeat'
import { copySpacing, copySpan, copyStep, edgesNear, freeStack, fromStack, restack, snappedAt, withoutCopies, type FreeCopy, type RepeatParams, type RepeatPoint } from '../engine/repeatParams'
import type { Rect, Size } from '../engine/types'
import { toScene, toView } from './lensView'
import { capturePointer } from './pointer'
import { inTextField } from './shortcuts'
import type { RepeatEditor } from './RepeatOverlay'

interface Props {
  editor: RepeatEditor
  frame: Rect
  region: Rect
  css: Size
}

/** Frame pixels to the overlay's own, through the lens, and back. */
function useSpace({ frame, region, css }: Pick<Props, 'frame' | 'region' | 'css'>, svg: React.RefObject<SVGSVGElement | null>) {
  const sx = css.width / region.width
  const sy = css.height / region.height
  const toCss = (p: { x: number; y: number }) => {
    const v = toView({ x: frame.x + p.x, y: frame.y + p.y })
    return { x: (v.x - region.x) * sx, y: (v.y - region.y) * sy }
  }
  const fromEvent = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect()
    const q = toScene({ x: (e.clientX - b.left) / sx + region.x, y: (e.clientY - b.top) / sy + region.y })
    return { x: q.x - frame.x, y: q.y - frame.y }
  }
  return { toCss, fromEvent }
}

/** The piece's middle and size, and every copy's middle, in frame pixels (as the engine lays them out). */
function layout(r: RepeatParams, box: NonNullable<RepeatEditor['box']>, frame: Rect) {
  const toPx = (p: RepeatPoint) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const piece = { width: box.width * frame.width, height: box.height * frame.height }
  const centre = { x: (box.x + box.width / 2) * frame.width, y: (box.y + box.height / 2) * frame.height }
  const copies = repeatCopies(r, centre, piece, toPx, { x: frame.width / 2, y: frame.height / 2 })
  return { piece, centre, copies }
}

const clampSpacing = (v: number) => Math.round(Math.min(3, Math.max(0.05, v)) * 100) / 100
/** A spacing range given a new first value, its last kept in proportion. */
/**
 * The first step's Spacing for a first copy `step` pieces from the
 * selection: with even gaps, the step is closer than Spacing by how much
 * smaller the first copy is (copyStep).
 */
const firstSpacing = (r: RepeatParams, step: number, rows = false): number => {
  const span = copySpan(r)
  return step - (copyStep(r, 1, span, rows) - copySpacing(r, 1, span, rows))
}

const respaced = (old: [number, number] | undefined, first: number): [number, number] => {
  const o = old ?? [1, 1]
  const f = clampSpacing(first)
  return [f, clampSpacing((o[1] / Math.max(o[0], 0.02)) * f)]
}

/**
 * A Line on the photo: an arrow from the original to its first copy. Drag
 * its tip: which way the copies go (snapping straight within a few degrees)
 * and how far apart. A dot where each copy is.
 */
export function RepeatLine({ editor, frame, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const dragging = useRef(false)
  const { toCss, fromEvent } = useSpace({ frame, region, css }, svg)
  const r = editor.repeat
  const box = editor.box
  if (!box) return null
  const { piece, centre, copies } = layout(r, box, frame)
  // The first copy the way the line runs (with copies both ways, the one on its own side).
  const a0 = ((r.angle ?? 0) * Math.PI) / 180
  const way = r.across !== 0 ? { x: Math.cos(a0) * Math.sign(r.across), y: Math.sin(a0) * Math.sign(r.across) } : { x: Math.sin(a0) * Math.sign(r.up || 1), y: -Math.cos(a0) * Math.sign(r.up || 1) }
  const first =
    copies.filter((c) => (c.n ?? 1) === 1).sort((p, q) => (q.x - centre.x) * way.x + (q.y - centre.y) * way.y - ((p.x - centre.x) * way.x + (p.y - centre.y) * way.y))[0] ?? copies[0]
  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current) return
    const p = fromEvent(e)
    const v = { x: p.x - centre.x, y: p.y - centre.y }
    const len = Math.hypot(v.x, v.y)
    if (len < 4) return
    const n = Math.max(1, Math.abs(r.across || r.up))
    const across = Math.abs(v.x) >= Math.abs(v.y)
    // Which axis it runs along (the nearer), which side, and how far it is turned from straight.
    const s = r.both ? 1 : across ? (v.x >= 0 ? 1 : -1) : v.y <= 0 ? 1 : -1
    let a = across ? Math.atan2(s * v.y, s * v.x) : Math.atan2(s * v.x, -s * v.y)
    let deg = (a * 180) / Math.PI
    if (Math.abs(deg) < 3) deg = 0
    a = Math.round(deg * 2) / 2
    const spacing = respaced(r.spacing, firstSpacing(r, len / (across ? piece.width : piece.height)))
    editor.onChange({ across: across ? s * n : 0, up: across ? 0 : s * n, angle: a, spacing }, 'repeat:line')
  }
  const end = () => (dragging.current = false)
  if (!first) return null
  const C = toCss(centre)
  const F = toCss(first)
  const ang = Math.atan2(F.y - C.y, F.x - C.x)
  const head = (len: number, side: number) => ({ x: F.x - Math.cos(ang + side * 0.45) * len, y: F.y - Math.sin(ang + side * 0.45) * len })
  const h1 = head(10, 1)
  const h2 = head(10, -1)
  return (
    <svg ref={svg} className="repeat-overlay" width={css.width} height={css.height} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
      {copies.map((c, i) => {
        const P = toCss(c)
        return <circle key={i} className="repeat-ring-dot" cx={P.x} cy={P.y} r={3} />
      })}
      <circle className="repeat-ring-dot original" cx={C.x} cy={C.y} r={4.5} />
      <path className="repeat-arrow" d={`M${C.x} ${C.y} L${F.x} ${F.y} M${h1.x} ${h1.y} L${F.x} ${F.y} L${h2.x} ${h2.y}`} />
      <g
        className="repeat-point repeat-handle"
        transform={`translate(${F.x} ${F.y})`}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.preventDefault()
          dragging.current = true
          capturePointer(e.target, e.pointerId)
        }}
        onDoubleClick={editor.onDone}
      >
        <circle r={8} />
        <title>Drag: which way the copies go, and how far apart</title>
      </g>
    </svg>
  )
}

/**
 * A Grid on the photo: a handle on the first copy across (its columns) and
 * the first copy up (its rows). Drag one along its way: how far apart, and
 * which side of the original. A dot where each copy is.
 */
export function RepeatGrid({ editor, frame, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<'col' | 'row' | null>(null)
  const { toCss, fromEvent } = useSpace({ frame, region, css }, svg)
  const r = editor.repeat
  const box = editor.box
  if (!box) return null
  const { piece, centre, copies } = layout(r, box, frame)
  const a = ((r.angle ?? 0) * Math.PI) / 180
  // Across and up, turned with the grid (up is up the photo).
  const ex = { x: Math.cos(a), y: Math.sin(a) }
  const ey = { x: Math.sin(a), y: -Math.cos(a) }
  const sAcross = Math.sign(r.across) || 1
  const sUp = Math.sign(r.up) || 1
  const span = copySpan(r)
  const colAt = (r.spacing ? copyStep(r, 1, span) : 1 + r.gapX) * piece.width * sAcross
  const rowAt = (r.spacingUp || r.spacing ? copyStep(r, 1, span, true) : 1 + r.gapY) * piece.height * sUp
  const col = { x: centre.x + ex.x * colAt, y: centre.y + ex.y * colAt }
  const row = { x: centre.x + ey.x * rowAt, y: centre.y + ey.y * rowAt }
  const onMove = (e: React.PointerEvent) => {
    const k = drag.current
    if (!k) return
    const p = fromEvent(e)
    const v = { x: p.x - centre.x, y: p.y - centre.y }
    if (k === 'col') {
      const d = v.x * ex.x + v.y * ex.y
      const s = r.both ? 1 : d >= 0 ? 1 : -1
      editor.onChange({ across: s * Math.abs(r.across || 1), spacing: respaced(r.spacing, firstSpacing(r, Math.abs(d) / piece.width)) }, 'repeat:columns')
    } else {
      const d = v.x * ey.x + v.y * ey.y
      const s = r.both ? 1 : d >= 0 ? 1 : -1
      editor.onChange({ up: s * Math.abs(r.up || 1), spacingUp: respaced(r.spacingUp ?? r.spacing, firstSpacing(r, Math.abs(d) / piece.height, true)), ...(r.spacing ? {} : { spacing: [1 + r.gapX, 1 + r.gapX] as [number, number] }) }, 'repeat:rows')
    }
  }
  const end = () => (drag.current = null)
  const C = toCss(centre)
  const handle = (k: 'col' | 'row', at: { x: number; y: number }, title: string) => {
    const P = toCss(at)
    return (
      <>
        <path className="repeat-arrow" d={`M${C.x} ${C.y} L${P.x} ${P.y}`} />
        <g
          className="repeat-point repeat-handle"
          transform={`translate(${P.x} ${P.y})`}
          onPointerDown={(e) => {
            e.stopPropagation()
            e.preventDefault()
            drag.current = k
            capturePointer(e.target, e.pointerId)
          }}
          onDoubleClick={editor.onDone}
        >
          <circle r={8} />
          <title>{title}</title>
        </g>
      </>
    )
  }
  return (
    <svg ref={svg} className="repeat-overlay" width={css.width} height={css.height} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
      {copies.map((c, i) => {
        const P = toCss(c)
        return <circle key={i} className="repeat-ring-dot" cx={P.x} cy={P.y} r={3} />
      })}
      <circle className="repeat-ring-dot original" cx={C.x} cy={C.y} r={4.5} />
      {handle('col', col, 'Drag across: how far apart the columns are, and which side')}
      {handle('row', row, 'Drag up or down: how far apart the rows are, and which side')}
    </svg>
  )
}

/** Which copy is chosen on the photo: one of Free's copies, or the original (-1). */
/** Which copies are chosen on the photo and in the list: Free's copies by index, the original as -1. */
export type FreePick = number[]

/**
 * Free on the photo: each copy as a box the original's shape, the original
 * too (dashed). Click the photo to place a copy; drag a box to move it (with
 * Snap, flush with the photo's edges near it, and kept there as it is
 * sized). Shift- or ⌘-click adds a box to the chosen ones, Shift-drag on the
 * photo chooses those inside, ⌘A all. One chosen has its corner (size) and
 * knob (turn); several, one frame round them all whose corner sizes them
 * together about their middle and whose knob turns them together. Delete
 * takes the chosen away; the original, taken away, leaves its place filled.
 */
export function RepeatFree({ editor, frame, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  type Drag = { what: 'move' | 'size' | 'turn'; from: RepeatPoint; start: Map<number, FreeCopy>; about: { x: number; y: number } }
  const drag = useRef<Drag | null>(null)
  const marquee = useRef<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null)
  const [, redraw] = useState(0)
  const { toCss, fromEvent } = useSpace({ frame, region, css }, svg)
  const r = editor.repeat
  const box = editor.box
  const free = r.free ?? []
  const picked = editor.picked ?? []
  const home: FreeCopy | null = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, scale: 1, turn: 0 } : null
  // The original where it is drawn: moved, or in its place; taken out, none.
  const original = r.original === null ? null : (r.original ?? home)
  const all = [...(original ? [-1] : []), ...free.map((_, i) => i)]
  const pick = (ks: number[]) => editor.onPick?.(ks)
  const removeChosen = () => {
    if (!picked.length) return
    editor.onChange(withoutCopies(r, picked), 'repeat:free:remove')
    pick([])
  }
  // Delete or Backspace: the chosen go (the original, out of the photo). ⌘A: all of them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inTextField(e.target)) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        e.stopImmediatePropagation()
        pick(all)
        return
      }
      // Cmd+] and Cmd+[: the chosen a step forward or back; with Shift, to the front or back.
      if ((e.metaKey || e.ctrlKey) && (e.key === ']' || e.key === '[' || e.key === '}' || e.key === '{')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!picked.length) return
        const fwd = e.key === ']' || e.key === '}'
        const { patch, moved } = fromStack(r, restack(freeStack(r), picked, e.shiftKey ? (fwd ? 'front' : 'back') : fwd ? 1 : -1))
        editor.onChange(patch, 'repeat:free:order')
        pick(picked.map((k) => moved.get(k) ?? k))
        return
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      e.preventDefault()
      e.stopImmediatePropagation()
      removeChosen()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  if (!box) return null
  const piece = { width: box.width, height: box.height }
  const copyOf = (k: number) => (k < 0 ? original : free[k])
  /** Several copies changed in one step. */
  const putAll = (next: Map<number, FreeCopy>, step: string) => {
    const patch: Partial<RepeatParams> = {}
    if (next.has(-1)) patch.original = next.get(-1)!
    if ([...next.keys()].some((k) => k >= 0)) patch.free = free.map((q, i) => next.get(i) ?? q)
    editor.onChange(patch, `repeat:free:${step}`)
  }
  const frac = (p: { x: number; y: number }): RepeatPoint => ({ x: p.x / frame.width, y: p.y / frame.height })
  const px = (p: RepeatPoint) => ({ x: p.x * frame.width, y: p.y * frame.height })
  /** A copy's corners, in frame pixels. */
  const cornersOf = (c: FreeCopy) => {
    const m = px(snappedAt(c, piece))
    const hw = (piece.width * frame.width * c.scale) / 2
    const hh = (piece.height * frame.height * c.scale) / 2
    const t = (c.turn * Math.PI) / 180
    const rot = (dx: number, dy: number) => ({ x: m.x + dx * Math.cos(t) - dy * Math.sin(t), y: m.y + dx * Math.sin(t) + dy * Math.cos(t) })
    return { m, hh, t, rot, corners: [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)] }
  }
  // The chosen ones' frame (frame pixels), when there are several.
  const chosen = picked.filter((k) => copyOf(k))
  const group = (() => {
    if (chosen.length < 2) return null
    const pts = chosen.flatMap((k) => cornersOf(copyOf(k)!).corners)
    const x0 = Math.min(...pts.map((q) => q.x))
    const x1 = Math.max(...pts.map((q) => q.x))
    const y0 = Math.min(...pts.map((q) => q.y))
    const y1 = Math.max(...pts.map((q) => q.y))
    return { x0, x1, y0, y1, mid: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } }
  })()
  const onMove = (e: React.PointerEvent) => {
    const m = marquee.current
    if (m) {
      m.to = fromEvent(e)
      redraw((n) => n + 1)
      return
    }
    const d = drag.current
    if (!d) return
    const p = frac(fromEvent(e))
    const next = new Map<number, FreeCopy>()
    const G = d.about
    const P = px(p)
    const F = px(d.from)
    if (d.what === 'move') {
      for (const [k, c] of d.start) {
        const at = snappedAt(c, piece)
        const to = { x: at.x + p.x - d.from.x, y: at.y + p.y - d.from.y }
        const snap = editor.snap ? edgesNear(to, c.scale, piece) : []
        next.set(k, { ...c, ...to, ...(snap.length ? { snap } : { snap: undefined }) })
      }
      putAll(next, 'move')
    } else if (d.what === 'size') {
      // How far the pointer is from the middle, against where it started (in pixels: fractions are not square).
      const f = Math.hypot(P.x - G.x, P.y - G.y) / Math.max(1, Math.hypot(F.x - G.x, F.y - G.y))
      for (const [k, c] of d.start) {
        const at = px(snappedAt(c, piece))
        const to = frac({ x: G.x + (at.x - G.x) * f, y: G.y + (at.y - G.y) * f })
        next.set(k, { ...c, ...(d.start.size > 1 ? to : {}), scale: Math.round(Math.min(4, Math.max(0.05, c.scale * f)) * 1000) / 1000 })
      }
      putAll(next, 'size')
    } else {
      let turn = ((Math.atan2(P.y - G.y, P.x - G.x) - Math.atan2(F.y - G.y, F.x - G.x)) * 180) / Math.PI
      if (turn > 180) turn -= 360
      if (turn < -180) turn += 360
      for (const [k, c] of d.start) {
        let deg = c.turn + turn
        if (deg > 180) deg -= 360
        if (deg < -180) deg += 360
        if (d.start.size === 1 && Math.abs(deg) < 3) deg = 0
        const a = (turn * Math.PI) / 180
        const at = px(snappedAt(c, piece))
        const to = frac({ x: G.x + (at.x - G.x) * Math.cos(a) - (at.y - G.y) * Math.sin(a), y: G.y + (at.x - G.x) * Math.sin(a) + (at.y - G.y) * Math.cos(a) })
        next.set(k, { ...c, ...(d.start.size > 1 ? { ...to, snap: undefined } : {}), turn: Math.round(deg * 2) / 2 })
      }
      putAll(next, 'turn')
    }
  }
  const end = () => {
    const m = marquee.current
    if (m) {
      // The copies whose middles are inside, added to those chosen.
      const x0 = Math.min(m.from.x, m.to.x)
      const x1 = Math.max(m.from.x, m.to.x)
      const y0 = Math.min(m.from.y, m.to.y)
      const y1 = Math.max(m.from.y, m.to.y)
      const inside = all.filter((k) => {
        const c = px(snappedAt(copyOf(k)!, piece))
        return c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1
      })
      pick([...new Set([...picked, ...inside])])
      marquee.current = null
      redraw((n) => n + 1)
    }
    drag.current = null
  }
  const start = (e: React.PointerEvent, what: Drag['what'], ks: number[], about: { x: number; y: number }) => {
    drag.current = { what, from: frac(fromEvent(e)), start: new Map(ks.map((k) => [k, copyOf(k)!])), about }
    capturePointer(e.target, e.pointerId)
  }
  const grabBox = (e: React.PointerEvent, k: number) => {
    e.stopPropagation()
    e.preventDefault()
    if (!copyOf(k)) return
    if (e.altKey) {
      pick([k])
      editor.onChange(withoutCopies(r, [k]), 'repeat:free:remove')
      pick([])
      return
    }
    // Shift or ⌘: in or out of the chosen ones.
    if (e.shiftKey || e.metaKey) {
      pick(picked.includes(k) ? picked.filter((q) => q !== k) : [...picked, k])
      return
    }
    // One of several chosen: they all move; else this one alone.
    const ks = picked.includes(k) && picked.length > 1 ? chosen : [k]
    if (!(picked.length === 1 && picked[0] === k) && ks.length === 1) pick([k])
    start(e, 'move', ks, { x: 0, y: 0 })
  }
  const grabHandle = (e: React.PointerEvent, what: 'size' | 'turn') => {
    e.stopPropagation()
    e.preventDefault()
    const about = group ? group.mid : cornersOf(copyOf(chosen[0])!).m
    start(e, what, chosen, about)
  }
  const onCatch = (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    // Shift-drag: a box round the copies to choose.
    if (e.shiftKey) {
      const p = fromEvent(e)
      marquee.current = { from: p, to: p }
      capturePointer(e.target, e.pointerId)
      return
    }
    const p = frac(fromEvent(e))
    // As big as the one chosen (or the last placed), turned and mirrored as it is.
    const like = (chosen.length ? copyOf(chosen[chosen.length - 1]) : null) ?? free[free.length - 1] ?? null
    const c: FreeCopy = { x: p.x, y: p.y, scale: like?.scale ?? 1, turn: like?.turn ?? 0, ...(like?.flipX ? { flipX: true } : {}), ...(like?.flipY ? { flipY: true } : {}) }
    const snap = editor.snap ? edgesNear(p, c.scale, piece) : []
    const placed = { ...c, ...(snap.length ? { snap } : {}) }
    editor.onChange({ free: [...free, placed] }, 'repeat:free:add')
    pick([free.length])
    drag.current = { what: 'move', from: p, start: new Map([[free.length, placed]]), about: { x: 0, y: 0 } }
    capturePointer(e.target, e.pointerId)
  }
  const zoom = Math.max(1e-6, css.width / region.width)
  const shape = (k: number, c: FreeCopy) => {
    const { rot, hh, corners } = cornersOf(c)
    const cs = corners.map(toCss)
    const on = picked.includes(k)
    const alone = on && chosen.length === 1
    const knob = toCss(rot(0, -hh - 22 / zoom))
    const top = toCss(rot(0, -hh))
    return (
      <g key={k} className={`repeat-free${k < 0 ? ' original' : ''}${on ? ' picked' : ''}`}>
        <polygon className="repeat-free-box" points={cs.map((q) => `${q.x},${q.y}`).join(' ')} onPointerDown={(e) => grabBox(e, k)}>
          <title>{keyWords(k < 0 ? 'The selection: drag to move it (its place is filled). Shift-click to choose it with others; Delete takes it out' : 'Drag to move. Shift-click to choose it with others; Delete or Option-click takes it away')}</title>
        </polygon>
        {/* Its number, as the copies list has it. */}
        <text className="repeat-free-mark" x={cs[0].x + 5} y={cs[0].y + 13}>
          {k < 0 ? 'S' : k + 1}
        </text>
        {alone && (c.snap ?? []).length > 0 && <text className="repeat-free-snap" x={cs[3].x + 4} y={cs[3].y - 4}>{`On the ${(c.snap ?? []).join(' and ')} edge`}</text>}
        {alone && (
          <>
            <path className="repeat-arrow" d={`M${top.x} ${top.y} L${knob.x} ${knob.y}`} />
            <circle className="repeat-free-knob" cx={knob.x} cy={knob.y} r={6} onPointerDown={(e) => grabHandle(e, 'turn')}>
              <title>Drag to turn it</title>
            </circle>
            <rect className="repeat-free-corner" x={cs[2].x - 6} y={cs[2].y - 6} width={12} height={12} onPointerDown={(e) => grabHandle(e, 'size')}>
              <title>Drag to size it</title>
            </rect>
          </>
        )}
      </g>
    )
  }
  const m = marquee.current
  const M = m ? [toCss(m.from), toCss(m.to)] : null
  const G = group ? { a: toCss({ x: group.x0, y: group.y0 }), b: toCss({ x: group.x1, y: group.y1 }) } : null
  return (
    <svg ref={svg} className="repeat-overlay" width={css.width} height={css.height} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
      <rect className="repeat-catch" x={0} y={0} width={css.width} height={css.height} onPointerDown={onCatch} onDoubleClick={editor.onDone} />
      {/* Back to front, as they are drawn: the front one is the one a click finds. */}
      {freeStack(r).map((k) => (k < 0 ? original && shape(-1, original) : free[k] && shape(k, free[k])))}
      {G && (
        <g className="repeat-group">
          <rect className="repeat-group-frame" x={G.a.x} y={G.a.y} width={G.b.x - G.a.x} height={G.b.y - G.a.y} />
          <path className="repeat-arrow" d={`M${(G.a.x + G.b.x) / 2} ${G.a.y} L${(G.a.x + G.b.x) / 2} ${G.a.y - 22}`} />
          <circle className="repeat-free-knob" cx={(G.a.x + G.b.x) / 2} cy={G.a.y - 22} r={6} onPointerDown={(e) => grabHandle(e, 'turn')}>
            <title>Drag to turn them all, round their middle</title>
          </circle>
          <rect className="repeat-free-corner" x={G.b.x - 6} y={G.b.y - 6} width={12} height={12} onPointerDown={(e) => grabHandle(e, 'size')}>
            <title>Drag to size them all, from their middle</title>
          </rect>
        </g>
      )}
      {M && <rect className="repeat-marquee" x={Math.min(M[0].x, M[1].x)} y={Math.min(M[0].y, M[1].y)} width={Math.abs(M[1].x - M[0].x)} height={Math.abs(M[1].y - M[0].y)} />}
    </svg>
  )
}
