import { useEffect, useRef } from 'react'
import { CloseIcon } from './icons'
import { capturePointer } from './pointer'

interface Props {
  /** Where it was clicked on the screen: the pad opens beside it. */
  at: { x: number; y: number }
  warmth: number
  magenta: number
  /** A drag on the pad: warmth across, tint up and down, -1..1 each. */
  onChange: (warmth: number, magenta: number) => void
  onClose: () => void
  /** Whose colour it is, as numbered on the photo ("Piece 2"). */
  name?: string
}

const SIZE = 132

/**
 * A piece's colour, beside it on the photo, opened with its Colour button: one pad, dragged
 * across for cooler or warmer and up or down for magenta or green, the gap
 * changing as it moves (as white balance moves a photo). Double-click puts it
 * back. A collage piece's Warmth and Tint, without going to the panel.
 */
export function GapColourPad({ at, warmth, magenta, onChange, onClose, name }: Props) {
  const pad = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const set = (e: React.PointerEvent) => {
    const r = pad.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(-1, ((e.clientX - r.left) / r.width) * 2 - 1))
    const y = Math.min(1, Math.max(-1, 1 - ((e.clientY - r.top) / r.height) * 2))
    // A little hold at the middle, so neutral is easy to find again.
    const snap = (v: number) => (Math.abs(v) < 0.04 ? 0 : Math.round(v * 100) / 100)
    onChange(snap(x), snap(y))
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  // Beside the click, kept on the screen.
  const left = Math.min(window.innerWidth - SIZE - 40, at.x + 18)
  const top = Math.min(window.innerHeight - SIZE - 70, Math.max(8, at.y - SIZE / 2))
  const signed = (v: number) => (Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}`)
  return (
    <div className="gap-colour" style={{ left, top }} role="group" aria-label="Its colour" onPointerDown={(e) => e.stopPropagation()}>
      <div className="gap-colour-head">
        <b>{name ? `${name} colour` : 'Colour'}</b>
        <span>
          Warmth {signed(warmth)} · Tint {signed(magenta)}
        </span>
        <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
          <CloseIcon size={10} />
        </button>
      </div>
      <div
        ref={pad}
        className="gap-colour-pad"
        style={{ width: SIZE, height: SIZE }}
        title="Drag: across for cooler or warmer, up or down for magenta or green. Double-click: back to its own colour."
        onPointerDown={(e) => {
          dragging.current = true
          capturePointer(e.currentTarget, e.pointerId)
          set(e)
        }}
        onPointerMove={(e) => dragging.current && set(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onDoubleClick={() => onChange(0, 0)}
      >
        <i className="gap-colour-cross" aria-hidden />
        <i className="gap-colour-dot" style={{ left: `${((warmth + 1) / 2) * 100}%`, top: `${((1 - magenta) / 2) * 100}%` }} aria-hidden />
      </div>
    </div>
  )
}
