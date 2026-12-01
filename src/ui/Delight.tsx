import { useEffect, useState } from 'react'
import { delightNow, onMoment, type DelightLevel, type Moment } from './moments'
import './delight.css'

/*
 * What a finished moment looks like (moments.ts), at each level. All of it
 * CSS animations started once (no timers moving things), each overlay gone
 * when its last animation ends.
 *
 * Export:  safe, an ink stamp pressed on the Export button;
 *          bold, a small print of the photo fed out of the button, as a
 *          printer feeds paper, and let fall;
 *          wild, a print head run down the photo (paper ahead of it, wet
 *          halftone behind), the sheet lifted off and dropped into Export.
 * Recipe:  safe, its row takes the ink (a press);
 *          bold, registration marks snap to the photo's corners;
 *          wild, the photo's three colour plates slide into register, a
 *          press's knock, the marks.
 */

type Rect = { x: number; y: number; w: number; h: number }
type Show = { id: number; level: DelightLevel; moment: Moment; photo: Rect | null; seen: Rect | null; button: Rect | null; plates?: string | null }

const rectOf = (el: Element | null | undefined): Rect | null => {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}
/** The photo as it shows: its canvas, cut to the stage it's seen in (a wide photo runs past it). */
const photoRect = (): Rect | null => {
  const c = rectOf(photoCanvas())
  const st = rectOf(document.querySelector('.stage'))
  if (!c || !st) return c
  const x = Math.max(c.x, st.x)
  const y = Math.max(c.y, st.y)
  const w = Math.min(c.x + c.w, st.x + st.w) - x
  const h = Math.min(c.y + c.h, st.y + st.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : c
}
const exportButton = () => [...document.querySelectorAll('.stack-rail button')].find((b) => b.querySelector('.rail-label')?.textContent?.trim() === 'Export')
const photoCanvas = () => document.querySelector<HTMLCanvasElement>('.stage .preview-canvas')
const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))

/** The photo as it shows now, small enough to copy three times (the plates). */
async function photoNow(): Promise<string | null> {
  const c = photoCanvas()
  if (!c || !c.width) return null
  const k = Math.min(1, 900 / Math.max(c.width, c.height))
  const t = document.createElement('canvas')
  t.width = Math.round(c.width * k)
  t.height = Math.round(c.height * k)
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height)
  const blob = await new Promise<Blob | null>((r) => t.toBlob(r, 'image/jpeg', 0.85))
  return blob ? URL.createObjectURL(blob) : null
}

let n = 0

/** Where the moments show (App mounts it once). */
export function DelightHost() {
  const [shows, setShows] = useState<Show[]>([])
  useEffect(
    () =>
      onMoment((moment) => {
        const level = delightNow()
        if (level === 'off') return
        void (async () => {
          if (moment.kind === 'recipe') {
            // Its row and the photo as the recipe left them: a moment for them to show it.
            await frames()
            if (level === 'safe') {
              const row = document.querySelector<HTMLElement>('.recipe-item.on')
              if (row) {
                row.classList.remove('dl-ink')
                void row.offsetWidth
                row.classList.add('dl-ink')
                row.addEventListener('animationend', () => row.classList.remove('dl-ink'), { once: true })
              }
              return
            }
            if (level === 'wild') await new Promise((r) => setTimeout(r, 380))
          }
          const plates = moment.kind === 'recipe' && level === 'wild' ? await photoNow() : null
          setShows((s) => [...s, { id: ++n, level, moment, photo: rectOf(photoCanvas()), seen: photoRect(), button: rectOf(exportButton()), plates }])
        })()
      }),
    [],
  )
  const done = (id: number) =>
    setShows((s) => {
      const gone = s.find((x) => x.id === id)
      if (gone?.plates) URL.revokeObjectURL(gone.plates)
      if (gone?.moment.kind === 'export' && gone.moment.picture) URL.revokeObjectURL(gone.moment.picture)
      return s.filter((x) => x.id !== id)
    })
  return (
    <>
      {shows.map((s) =>
        s.moment.kind === 'export' ? (
          s.level === 'safe' ? (
            <Stamp key={s.id} at={s.button} onDone={() => done(s.id)} />
          ) : s.level === 'bold' ? (
            <FeedOut key={s.id} at={s.button} picture={s.moment.picture} onDone={() => done(s.id)} />
          ) : (
            <PrintRun key={s.id} photo={s.photo} seen={s.seen} button={s.button} picture={s.moment.picture} onDone={() => done(s.id)} />
          )
        ) : s.level === 'bold' ? (
          <Registration key={s.id} photo={s.seen} onDone={() => done(s.id)} />
        ) : (
          <Plates key={s.id} photo={s.photo} seen={s.seen} picture={s.plates ?? null} onDone={() => done(s.id)} />
        ),
      )}
    </>
  )
}

const box = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h })
/** Gone once the named animation (the last) ends. */
const endOn = (name: string, onDone: () => void) => (e: React.AnimationEvent) => {
  if (e.animationName === name) onDone()
}

const Check = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 12.5l4 4 8-9" />
  </svg>
)

/** Export, safe: an ink stamp, a tick in a ring, pressed onto the Export button and left to fade. */
function Stamp({ at, onDone }: { at: Rect | null; onDone: () => void }) {
  useEffect(() => {
    if (!at) onDone()
  })
  if (!at) return null
  return (
    <div className="dl-layer dl-stamp" style={box(at)} aria-hidden="true">
      <i onAnimationEnd={endOn('dl-stamp', onDone)}>
        <Check />
      </i>
    </div>
  )
}

/** Export, bold: a small print of the photo fed out of the Export button a step at a time, then let fall. */
function FeedOut({ at, picture, onDone }: { at: Rect | null; picture: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!at) onDone()
  })
  if (!at) return null
  return (
    <div className="dl-layer dl-feed" style={{ left: at.x - 150, top: Math.min(at.y + at.h / 2 - 64, window.innerHeight - 150), width: 150, height: 128 }} aria-hidden="true">
      <span className="dl-slot" />
      <div className="dl-sheet" onAnimationEnd={endOn('dl-fall', onDone)}>
        <div className="dl-paper">{picture ? <img src={picture} alt="" /> : <span className="dl-sheet-blank" />}</div>
      </div>
    </div>
  )
}

/** Export, wild: a print head run down the photo, the sheet lifted off and dropped into Export, stamped there. */
function PrintRun({ photo, seen, button, picture, onDone }: { photo: Rect | null; seen: Rect | null; button: Rect | null; picture: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!photo) onDone()
  })
  if (!photo) return null
  // Where the sheet lands: the Export button's middle, from the photo's.
  const to = button ? { x: button.x + button.w / 2 - (photo.x + photo.w / 2), y: button.y + button.h / 2 - (photo.y + photo.h / 2) } : { x: 0, y: 120 }
  return (
    <>
      <div className="dl-layer dl-run" style={{ ...box(seen ?? photo), ['--h' as string]: `${(seen ?? photo).h}px` }} aria-hidden="true">
        <span className="dl-run-paper" />
        <span className="dl-run-wet" />
        <span className="dl-run-head" />
      </div>
      <div className="dl-layer dl-lift" style={{ ...box(photo), ['--to-x' as string]: `${to.x}px`, ['--to-y' as string]: `${to.y}px` }} aria-hidden="true">
        {picture ? <img src={picture} alt="" onAnimationEnd={endOn('dl-lift', () => undefined)} /> : null}
      </div>
      {button && (
        <div className="dl-layer dl-stamp late" style={box(button)} aria-hidden="true">
          <i onAnimationEnd={endOn('dl-stamp', onDone)}>
            <Check />
          </i>
        </div>
      )}
    </>
  )
}

const MARKS = ['tl', 'tr', 'bl', 'br'] as const

/** Recipe, bold: registration marks snapped to the photo's corners, as a printer lines plates up. */
function Registration({ photo, onDone, late = false }: { photo: Rect | null; onDone: () => void; late?: boolean }) {
  useEffect(() => {
    if (!photo) onDone()
  })
  if (!photo) return null
  return (
    <div className={`dl-layer dl-reg${late ? ' late' : ''}`} style={box(photo)} aria-hidden="true">
      {MARKS.map((m, i) => (
        <svg key={m} className={`dl-mark ${m}`} viewBox="0 0 24 24" style={{ ['--i' as string]: i }} onAnimationEnd={i === 3 ? endOn('dl-mark', onDone) : undefined}>
          <circle cx="12" cy="12" r="6.5" />
          <path d="M12 1v22M1 12h22" />
        </svg>
      ))}
    </div>
  )
}

/** Recipe, wild: the photo's red, green and blue plates off register, slid into it with a press's knock; the marks with them. */
function Plates({ photo, seen, picture, onDone }: { photo: Rect | null; seen: Rect | null; picture: string | null; onDone: () => void }) {
  if (!picture) return <Registration photo={seen} onDone={onDone} />
  if (!photo) return null
  return (
    <>
      <div className="dl-layer dl-plates" style={box(photo)} aria-hidden="true" onAnimationEnd={endOn('dl-plates-out', onDone)}>
        {(['r', 'g', 'b'] as const).map((p) => (
          <div key={p} className={`dl-plate ${p}`}>
            <img src={picture} alt="" />
          </div>
        ))}
      </div>
      <Registration photo={seen} late onDone={() => undefined} />
    </>
  )
}
