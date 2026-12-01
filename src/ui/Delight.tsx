import { useEffect, useState } from 'react'
import { onMoment } from './moments'
import './delight.css'

/*
 * The finished moments (moments.ts), in copyshop's print-shop terms:
 * an export, an ink stamp (a tick in a gold ring) pressed on the Export
 * button and left to fade; a recipe of your own saved, its card in the list
 * set down with a press. CSS animations started once, each gone when it ends.
 */

type Rect = { x: number; y: number; w: number; h: number }

const exportButton = () => [...document.querySelectorAll('.stack-rail button')].find((b) => b.querySelector('.rail-label')?.textContent?.trim() === 'Export')
const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))

let n = 0

/** Where the moments show (App mounts it once). */
export function DelightHost() {
  const [stamps, setStamps] = useState<{ id: number; at: Rect }[]>([])
  useEffect(
    () =>
      onMoment((moment) => {
        void (async () => {
          if (moment.kind === 'recipe-saved') {
            // The saved recipe is the one in use: its row, once the list shows it.
            await frames()
            const row = document.querySelector<HTMLElement>('.recipe-item.on')
            if (!row) return
            row.classList.remove('dl-new')
            void row.offsetWidth
            row.classList.add('dl-new')
            row.addEventListener('animationend', (e) => e.animationName === 'dl-card' && row.classList.remove('dl-new'))
            return
          }
          const r = exportButton()?.getBoundingClientRect()
          if (!r || !r.width) return
          setStamps((s) => [...s, { id: ++n, at: { x: r.left, y: r.top, w: r.width, h: r.height } }])
        })()
      }),
    [],
  )
  return (
    <>
      {stamps.map((s) => (
        <div key={s.id} className="dl-layer dl-stamp" style={{ left: s.at.x, top: s.at.y, width: s.at.w, height: s.at.h }} aria-hidden="true">
          <i onAnimationEnd={(e) => e.animationName === 'dl-stamp' && setStamps((all) => all.filter((x) => x.id !== s.id))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 12.5l4 4 8-9" />
            </svg>
          </i>
        </div>
      ))}
    </>
  )
}
