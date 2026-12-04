import { useEffect, useRef } from 'react'
import { keyWords } from '../platform/os'
import { repeatCopies } from '../engine/repeat'
import { edgesNear, snappedAt, type FreeCopy, type RepeatParams, type RepeatPoint } from '../engine/repeatParams'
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
    const spacing = respaced(r.spacing, len / (across ? piece.width : piece.height))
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
  const colAt = (r.spacing?.[0] ?? 1 + r.gapX) * piece.width * sAcross
  const rowAt = (r.spacingUp?.[0] ?? r.spacing?.[0] ?? 1 + r.gapY) * piece.height * sUp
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
      editor.onChange({ across: s * Math.abs(r.across || 1), spacing: respaced(r.spacing, Math.abs(d) / piece.width) }, 'repeat:columns')
    } else {
      const d = v.x * ey.x + v.y * ey.y
      const s = r.both ? 1 : d >= 0 ? 1 : -1
      editor.onChange({ up: s * Math.abs(r.up || 1), spacingUp: respaced(r.spacingUp ?? r.spacing, Math.abs(d) / piece.height), ...(r.spacing ? {} : { spacing: [1 + r.gapX, 1 + r.gapX] as [number, number] }) }, 'repeat:rows')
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
export type FreePick = number | null

/**
 * Free on the photo: each copy as a box the original's shape, the original
 * too (dashed). Click the photo to place a copy; drag a box to move it (with
 * Snap, flush with the photo's edges near it, and kept there as it is
 * sized), its corner to size it, its knob to turn it. Delete takes the
 * chosen one away; the original, taken away, leaves its place filled.
 */
export function RepeatFree({ editor, frame, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ k: number; what: 'move' | 'size' | 'turn'; from: RepeatPoint; start: FreeCopy } | null>(null)
  const { toCss, fromEvent } = useSpace({ frame, region, css }, svg)
  const r = editor.repeat
  const box = editor.box
  const free = r.free ?? []
  const picked = editor.picked ?? null
  // Delete or Backspace: the chosen one goes (the original, out of the photo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inTextField(e.target) || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (picked === null) return
      if (picked < 0) editor.onChange({ original: null }, 'repeat:original')
      else if (picked < free.length) editor.onChange({ free: free.filter((_, i) => i !== picked) }, 'repeat:free:remove')
      editor.onPick?.(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  if (!box) return null
  const piece = { width: box.width, height: box.height }
  const home: FreeCopy = { x: box.x + box.width / 2, y: box.y + box.height / 2, scale: 1, turn: 0 }
  // The original where it is drawn: moved, or in its place; taken out, none.
  const original = r.original === null ? null : (r.original ?? home)
  const copyOf = (k: number) => (k < 0 ? original : free[k])
  const put = (k: number, c: FreeCopy, step: string) => {
    if (k < 0) editor.onChange({ original: c }, `repeat:original:${step}`)
    else editor.onChange({ free: free.map((q, i) => (i === k ? c : q)) }, `repeat:free:${step}${k}`)
  }
  const frac = (p: { x: number; y: number }): RepeatPoint => ({ x: p.x / frame.width, y: p.y / frame.height })
  const px = (p: RepeatPoint) => ({ x: p.x * frame.width, y: p.y * frame.height })
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = frac(fromEvent(e))
    const c = d.start
    const at = snappedAt(c, piece)
    if (d.what === 'move') {
      const next = { x: at.x + p.x - d.from.x, y: at.y + p.y - d.from.y }
      const snap = editor.snap ? edgesNear(next, c.scale, piece) : []
      put(d.k, { ...c, ...next, ...(snap.length ? { snap } : { snap: undefined }) }, 'move')
    } else if (d.what === 'size') {
      // How far the pointer is from its middle, against the corner's at its size now (in pixels: the corner is not square in fractions).
      const m = px(at)
      const q = px(p)
      const f = px(d.from)
      const k = Math.hypot(q.x - m.x, q.y - m.y) / Math.max(1, Math.hypot(f.x - m.x, f.y - m.y))
      put(d.k, { ...c, scale: Math.round(Math.min(4, Math.max(0.05, c.scale * k)) * 1000) / 1000 }, 'size')
    } else {
      const m = px(at)
      const q = px(p)
      let deg = (Math.atan2(q.y - m.y, q.x - m.x) * 180) / Math.PI + 90
      if (deg > 180) deg -= 360
      if (Math.abs(deg) < 3) deg = 0
      put(d.k, { ...c, turn: Math.round(deg * 2) / 2 }, 'turn')
    }
  }
  const end = () => (drag.current = null)
  const begin = (e: React.PointerEvent, k: number, what: 'move' | 'size' | 'turn') => {
    e.stopPropagation()
    e.preventDefault()
    const c = copyOf(k)
    if (!c) return
    editor.onPick?.(k)
    if (e.altKey && what === 'move') {
      if (k < 0) editor.onChange({ original: null }, 'repeat:original')
      else editor.onChange({ free: free.filter((_, i) => i !== k) }, 'repeat:free:remove')
      editor.onPick?.(null)
      return
    }
    drag.current = { k, what, from: frac(fromEvent(e)), start: c }
    capturePointer(e.target, e.pointerId)
  }
  const add = (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const p = frac(fromEvent(e))
    // As big as the one chosen (or the last placed), turned and mirrored as it is.
    const like = (picked !== null ? copyOf(picked) : null) ?? free[free.length - 1] ?? null
    const c: FreeCopy = { x: p.x, y: p.y, scale: like?.scale ?? 1, turn: like?.turn ?? 0, ...(like?.flipX ? { flipX: true } : {}), ...(like?.flipY ? { flipY: true } : {}) }
    const snap = editor.snap ? edgesNear(p, c.scale, piece) : []
    const placed = { ...c, ...(snap.length ? { snap } : {}) }
    editor.onChange({ free: [...free, placed] }, 'repeat:free:add')
    editor.onPick?.(free.length)
    drag.current = { k: free.length, what: 'move', from: p, start: placed }
    capturePointer(e.target, e.pointerId)
  }
  const shape = (k: number, c: FreeCopy) => {
    const at = snappedAt(c, piece)
    const m = px(at)
    const hw = (piece.width * frame.width * c.scale) / 2
    const hh = (piece.height * frame.height * c.scale) / 2
    const t = (c.turn * Math.PI) / 180
    const rot = (dx: number, dy: number) => toCss({ x: m.x + dx * Math.cos(t) - dy * Math.sin(t), y: m.y + dx * Math.sin(t) + dy * Math.cos(t) })
    const corners = [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)]
    const knob = rot(0, -hh - 22 / Math.max(1e-6, css.width / region.width))
    const top = rot(0, -hh)
    const on = picked === k
    return (
      <g key={k} className={`repeat-free${k < 0 ? ' original' : ''}${on ? ' picked' : ''}`}>
        <polygon className="repeat-free-box" points={corners.map((q) => `${q.x},${q.y}`).join(' ')} onPointerDown={(e) => begin(e, k, 'move')}>
          <title>{keyWords(k < 0 ? 'The original: drag to move it (its place is filled); Delete or Option-click takes it out' : 'Drag to move; Delete or Option-click takes it away')}</title>
        </polygon>
        {/* Its number, as the copies list has it. */}
        <text className="repeat-free-mark" x={corners[0].x + 5} y={corners[0].y + 13}>
          {k < 0 ? 'O' : k + 1}
        </text>
        {on && (c.snap ?? []).length > 0 && <text className="repeat-free-snap" x={corners[3].x + 4} y={corners[3].y - 4}>{`On the ${(c.snap ?? []).join(' and ')} edge`}</text>}
        {on && (
          <>
            <path className="repeat-arrow" d={`M${top.x} ${top.y} L${knob.x} ${knob.y}`} />
            <circle className="repeat-free-knob" cx={knob.x} cy={knob.y} r={6} onPointerDown={(e) => begin(e, k, 'turn')}>
              <title>Drag to turn it</title>
            </circle>
            <rect className="repeat-free-corner" x={corners[2].x - 6} y={corners[2].y - 6} width={12} height={12} onPointerDown={(e) => begin(e, k, 'size')}>
              <title>Drag to size it</title>
            </rect>
          </>
        )}
      </g>
    )
  }
  return (
    <svg ref={svg} className="repeat-overlay" width={css.width} height={css.height} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
      <rect className="repeat-catch" x={0} y={0} width={css.width} height={css.height} onPointerDown={add} onDoubleClick={editor.onDone} />
      {original && shape(-1, original)}
      {free.map((c, k) => shape(k, c))}
    </svg>
  )
}
