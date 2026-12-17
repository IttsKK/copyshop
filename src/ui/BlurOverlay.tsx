import { useRef } from 'react'
import { BLUR_MAX, blurSoftness, type BlurParams } from '../engine/blur'
import type { Rect, Size } from '../engine/types'
import { toScene, toView } from './lensView'
import { capturePointer } from './pointer'

export interface BlurEditor {
  blur: BlurParams
  /** `step` names the edit, so a drag is one step to undo. */
  onChange: (patch: Partial<BlurParams>, step: string) => void
  onDone: () => void
}

interface Props {
  editor: BlurEditor
  /** The frame its point is kept in, in print pixels. */
  frame: Rect
  /** Where the photo is in the print: lines are drawn only over it. */
  photo: Rect
  /** The short side its sizes are shares of, in print pixels. */
  unit: number
  region: Rect
  css: Size
}

type Pt = { x: number; y: number }
type Grab = { kind: 'point'; dx: number; dy: number } | { kind: 'tip' } | { kind: 'band' } | { kind: 'turn' } | { kind: 'spot' }

const RAD = Math.PI / 180

/**
 * Motion blur on the photo: its point (what it spins round or zooms out
 * from, where a band or a spot sits), a straight or wave blur's way and
 * length as an arrow from it, the band's edges and the spot's ring. Drag
 * any of them; click elsewhere to put the point there.
 */
export function BlurOverlay({ editor, frame, photo, unit, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const grab = useRef<Grab | null>(null)
  const b = editor.blur
  const sx = css.width / region.width
  const sy = css.height / region.height
  const toCss = (p: Pt) => {
    const v = toView(p)
    return { x: (v.x - region.x) * sx, y: (v.y - region.y) * sy }
  }
  const fromEvent = (e: React.PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect()
    return toScene({ x: (e.clientX - r.left) / sx + region.x, y: (e.clientY - r.top) / sy + region.y })
  }
  // The point, in print pixels.
  const c = { x: frame.x + b.x * frame.width, y: frame.y + b.y * frame.height }
  const straight = b.kind === 'linear' || b.kind === 'wave'
  const dir = { x: Math.cos(b.angle * RAD), y: Math.sin(b.angle * RAD) }
  const along = { x: Math.cos(b.bandAngle * RAD), y: Math.sin(b.bandAngle * RAD) }
  const across = { x: -along.y, y: along.x }
  const trail = Math.max(b.amount, 0.02) * BLUR_MAX.length * unit
  const soft = blurSoftness(b.soft) * unit
  const turnAt = 0.3 * unit
  const at = (u: Pt, k: number, o: Pt = c): Pt => ({ x: o.x + u.x * k, y: o.y + u.y * k })

  const start = (g: (p: Pt) => Grab) => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    grab.current = g(fromEvent(e))
    capturePointer(e.target, e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const g = grab.current
    if (!g) return
    const p = fromEvent(e)
    const rel = { x: p.x - c.x, y: p.y - c.y }
    if (g.kind === 'point') {
      const x = (p.x - g.dx - frame.x) / frame.width
      const y = (p.y - g.dy - frame.y) / frame.height
      editor.onChange({ x: Math.min(1.2, Math.max(-0.2, x)), y: Math.min(1.2, Math.max(-0.2, y)) }, 'blur:point')
    } else if (g.kind === 'tip') {
      const angle = Math.round(Math.atan2(rel.y, rel.x) / RAD)
      const amount = Math.min(1, Math.max(0.01, Math.hypot(rel.x, rel.y) / (BLUR_MAX.length * unit)))
      editor.onChange({ angle, amount: Math.round(amount * 100) / 100 }, 'blur:direction')
    } else if (g.kind === 'band') {
      const w = (2 * Math.abs(rel.x * across.x + rel.y * across.y)) / unit
      editor.onChange({ bandWidth: Math.min(1.5, Math.max(0.01, w)) }, 'blur:band')
    } else if (g.kind === 'turn') {
      // Level either way round: -90..90.
      const o = at(across, -half)
      let a = Math.atan2(p.y - o.y, p.x - o.x) / RAD
      if (a > 90) a -= 180
      if (a < -90) a += 180
      editor.onChange({ bandAngle: Math.round(a) }, 'blur:band angle')
    } else {
      editor.onChange({ spotSize: Math.min(1.5, Math.max(0.01, Math.hypot(rel.x, rel.y) / unit)) }, 'blur:spot')
    }
  }
  const end = () => (grab.current = null)

  const C = toCss(c)
  const reach = Math.hypot(photo.width, photo.height)
  const line = (o: Pt) => {
    const a = toCss(at(along, -reach, o))
    const z = toCss(at(along, reach, o))
    return `M${a.x} ${a.y} L${z.x} ${z.y}`
  }
  const ring = (r: number) => {
    const pts = Array.from({ length: 64 }, (_, i) => toCss(at({ x: Math.cos((i / 64) * 2 * Math.PI), y: Math.sin((i / 64) * 2 * Math.PI) }, r)))
    return pts.map((q, i) => `${i ? 'L' : 'M'}${q.x} ${q.y}`).join(' ') + ' Z'
  }
  const p0 = toCss({ x: photo.x, y: photo.y })
  const p1 = toCss({ x: photo.x + photo.width, y: photo.y + photo.height })
  const half = (b.bandWidth * unit) / 2
  const spot = b.spotSize * unit
  const tip = toCss(at(dir, trail))
  // On the band's top edge, clear of a straight blur's arrow along the middle.
  const turn = toCss(at(along, turnAt, at(across, -half)))
  const pointTitle =
    b.kind === 'spin' ? 'Drag to move the point it spins round' : b.kind === 'zoom' ? 'Drag to move the point it zooms out from' : b.shape === 'band' ? 'Drag to move the band' : 'Drag to move the spot'
  return (
    <svg ref={svg} className="repeat-overlay blur-overlay" width={css.width} height={css.height} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={editor.onDone}>
      <defs>
        <clipPath id="blur-photo">
          <rect x={p0.x} y={p0.y} width={p1.x - p0.x} height={p1.y - p0.y} />
        </clipPath>
      </defs>
      <rect
        className="repeat-catch"
        x={0}
        y={0}
        width={css.width}
        height={css.height}
        onPointerDown={start((p) => {
          // Put the point here, and go on dragging it.
          editor.onChange({ x: (p.x - frame.x) / frame.width, y: (p.y - frame.y) / frame.height }, 'blur:point')
          return { kind: 'point', dx: 0, dy: 0 }
        })}
      />
      <g clipPath="url(#blur-photo)">
        {b.shape === 'band' && (
          <>
            <path className="blur-soft" d={line(at(across, half + soft))} />
            <path className="blur-soft" d={line(at(across, -half - soft))} />
            {[half, -half].map((k) => (
              <g key={k}>
                <path className="blur-line" d={line(at(across, k))} />
                <path className="blur-hit" d={line(at(across, k))} onPointerDown={start(() => ({ kind: 'band' }))}>
                  <title>Drag to make the sharp band wider or narrower</title>
                </path>
              </g>
            ))}
          </>
        )}
        {b.shape === 'spot' && (
          <>
            <path className="blur-soft" d={ring(spot + soft)} />
            <path className="blur-line" d={ring(spot)} />
            <path className="blur-hit" d={ring(spot)} onPointerDown={start(() => ({ kind: 'spot' }))}>
              <title>Drag to make the sharp spot bigger or smaller</title>
            </path>
          </>
        )}
        {straight && <line className="blur-arrow" x1={C.x} y1={C.y} x2={tip.x} y2={tip.y} />}
      </g>
      {b.shape === 'band' && (
        <circle className="glass-handle" cx={turn.x} cy={turn.y} r={6} onPointerDown={start(() => ({ kind: 'turn' }))}>
          <title>Drag to turn the band</title>
        </circle>
      )}
      {straight && (
        <circle className="glass-handle blur-tip" cx={tip.x} cy={tip.y} r={6} onPointerDown={start(() => ({ kind: 'tip' }))}>
          <title>Drag to set the way it moves and how far</title>
        </circle>
      )}
      <g className="kaleido-centre" transform={`translate(${C.x} ${C.y})`} onPointerDown={start((p) => ({ kind: 'point', dx: p.x - c.x, dy: p.y - c.y }))}>
        <circle r={9} />
        <path d="M-5 0 H5 M0 -5 V5" />
        <title>{pointTitle}</title>
      </g>
    </svg>
  )
}
