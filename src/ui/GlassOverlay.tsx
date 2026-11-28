import { useRef } from 'react'
import { DEFAULT_GLASS_PANEL, type GlassPanel, type GlassParams, type Rect, type Size } from '../engine/types'
import { toScene, toView } from './lensView'
import { capturePointer } from './pointer'

export interface GlassEditor {
  glass: GlassParams
  /** `step` names the edit, so a drag is one step to undo. */
  onChange: (panel: GlassPanel, step: string) => void
  onDone: () => void
}

interface Props {
  editor: GlassEditor
  /** The frame the pane is placed in (as the Kaleidoscope's centre), in print pixels. */
  frame: Rect
  region: Rect
  css: Size
}

type Grab = { kind: 'move'; dx: number; dy: number } | { kind: 'side' } | { kind: 'end' }

/**
 * The glass pane on the photo: drag it to move it, its sides to make it
 * wider or narrower, its ends to make it taller or shorter. It turns with
 * its ribs (the module's Angle).
 */
export function GlassOverlay({ editor, frame, region, css }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const grab = useRef<Grab | null>(null)
  const panel = editor.glass.panel ?? DEFAULT_GLASS_PANEL
  const sx = css.width / region.width
  const sy = css.height / region.height
  const unit = Math.min(frame.width, frame.height)
  const a = (editor.glass.angle * Math.PI) / 180
  const across = { x: Math.cos(a), y: Math.sin(a) }
  const along = { x: -across.y, y: across.x }
  const c = { x: frame.x + panel.x * frame.width, y: frame.y + panel.y * frame.height }
  const hw = (panel.w * unit) / 2
  const hh = (panel.h * unit) / 2
  const toCss = (p: { x: number; y: number }) => {
    const v = toView(p)
    return { x: (v.x - region.x) * sx, y: (v.y - region.y) * sy }
  }
  const at = (u: number, v: number) => toCss({ x: c.x + across.x * u + along.x * v, y: c.y + across.y * u + along.y * v })
  const fromEvent = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect()
    return toScene({ x: (e.clientX - b.left) / sx + region.x, y: (e.clientY - b.top) / sy + region.y })
  }
  const start = (g: (p: { x: number; y: number }) => Grab) => (e: React.PointerEvent) => {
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
    if (g.kind === 'move') {
      const x = (p.x - g.dx - frame.x) / frame.width
      const y = (p.y - g.dy - frame.y) / frame.height
      editor.onChange({ ...panel, x: Math.min(1.2, Math.max(-0.2, x)), y: Math.min(1.2, Math.max(-0.2, y)) }, 'glass:pane')
    } else if (g.kind === 'side') {
      const w = (2 * Math.abs(rel.x * across.x + rel.y * across.y)) / unit
      editor.onChange({ ...panel, w: Math.min(3, Math.max(0.04, w)) }, 'glass:width')
    } else {
      const h = (2 * Math.abs(rel.x * along.x + rel.y * along.y)) / unit
      editor.onChange({ ...panel, h: Math.min(4, Math.max(0.04, h)) }, 'glass:height')
    }
  }
  const end = () => (grab.current = null)

  const corners = [at(-hw, -hh), at(hw, -hh), at(hw, hh), at(-hw, hh)]
  const outline = corners.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ') + ' Z'
  const handles: { p: { x: number; y: number }; kind: 'side' | 'end'; title: string }[] = [
    { p: at(-hw, 0), kind: 'side', title: 'Drag to make the pane wider or narrower' },
    { p: at(hw, 0), kind: 'side', title: 'Drag to make the pane wider or narrower' },
    { p: at(0, -hh), kind: 'end', title: 'Drag to make the pane taller or shorter' },
    { p: at(0, hh), kind: 'end', title: 'Drag to make the pane taller or shorter' },
  ]
  return (
    <svg
      ref={svg}
      className="repeat-overlay glass-overlay"
      width={css.width}
      height={css.height}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={editor.onDone}
    >
      <path className="glass-pane" d={outline} onPointerDown={start((p) => ({ kind: 'move', dx: p.x - c.x, dy: p.y - c.y }))}>
        <title>Drag to move the pane</title>
      </path>
      {handles.map((h, i) => (
        <circle key={i} className="glass-handle" cx={h.p.x} cy={h.p.y} r={6} onPointerDown={start(() => ({ kind: h.kind }))}>
          <title>{h.title}</title>
        </circle>
      ))}
    </svg>
  )
}
