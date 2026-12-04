import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './licenseReveal.css'

/** Which license: copyshop for mobile (the App Store's phone app), or the full license (computer and phone). */
/** Which license: the free trial, copyshop for mobile (the App Store's phone app), or the full license (computer and phone). */
export type LicenseEdition = 'trial' | 'mobile' | 'full'

const EDITION_NAME: Record<LicenseEdition, string> = { trial: 'Trial', mobile: 'Mobile', full: 'Full' }

export interface LicenseRow {
  label: string
  value: string
  /** Before an upgrade (the trial's or mobile card's), when it differs. */
  was?: string
  wasLabel?: string
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * The card in the hand, once it's out: it tips toward the finger (or the
 * pointer, on a computer), a light moves across its paper, and it springs
 * back when let go. `onTouch`: a finger put on it, for a phone's haptics.
 */
function useTicketTilt(on: boolean, onTouch?: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const touched = useRef(onTouch)
  touched.current = onTouch
  useEffect(() => {
    const el = ref.current
    if (!el || !on || reduced()) return
    let frame = 0
    let held = false
    const set = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1))
      const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1))
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        el.style.setProperty('--lc-ry', `${(x * 14).toFixed(2)}deg`)
        el.style.setProperty('--lc-rx', `${(-y * 12).toFixed(2)}deg`)
        el.style.setProperty('--lc-gx', `${((x + 1) * 50).toFixed(1)}%`)
        el.style.setProperty('--lc-gy', `${((y + 1) * 50).toFixed(1)}%`)
      })
    }
    const lift = (e: PointerEvent) => {
      el.classList.add('lc-held')
      set(e)
    }
    const drop = () => {
      held = false
      cancelAnimationFrame(frame)
      el.classList.remove('lc-held', 'lc-pressed')
      el.style.setProperty('--lc-rx', '0deg')
      el.style.setProperty('--lc-ry', '0deg')
    }
    const enter = (e: PointerEvent) => e.pointerType === 'mouse' && lift(e)
    const down = (e: PointerEvent) => {
      held = true
      el.classList.add('lc-pressed')
      if (e.pointerType !== 'mouse') {
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* a pointer the page doesn't know (or already gone): it tips all the same */
        }
        touched.current?.()
      }
      lift(e)
    }
    const move = (e: PointerEvent) => (e.pointerType === 'mouse' || held) && set(e)
    const up = (e: PointerEvent) => {
      el.classList.remove('lc-pressed')
      if (e.pointerType !== 'mouse') drop()
    }
    const leave = (e: PointerEvent) => (e.pointerType === 'mouse' || !held) && drop()
    el.addEventListener('pointerenter', enter)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', drop)
    el.addEventListener('pointerleave', leave)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('pointerenter', enter)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', drop)
      el.removeEventListener('pointerleave', leave)
    }
  }, [on])
  return ref
}

/** The desktop app's dialog (its welcome and license sheets) and its main button; the phone passes its own. */
export const DESKTOP_LOOK = { window: 'intro-card', button: 'primary intro-go' }

/** How far the card comes out of the slot at each step (a share of its height), as a printer feeds paper. */
const STEPS = [0.14, 0.3, 0.45, 0.6, 0.74, 0.88, 1]
const MOVE_MS = 95
const HOLD_MS = 115

/**
 * A license just got, in a window of its own: the card prints out of a
 * slot a step at a time, tears off and settles, then says what it is. An
 * upgrade starts from the mobile card, already out: a band in the full
 * license's colour is laid over its own, with one light pass and a few
 * sparks. `still`: shown as it is, no printing (looking at it again).
 *
 * `onTick` hears each step and the end, for a phone's haptics.
 */
export function LicenseReveal({
  edition,
  upgrade = false,
  from,
  still = false,
  rows,
  title,
  line,
  onTick,
  onClosing,
  onDone,
  look = DESKTOP_LOOK,
}: {
  edition: LicenseEdition
  /** From the mobile license (upgrade), or `from` another (the trial): that card first, its band covered by this one's. */
  upgrade?: boolean
  from?: LicenseEdition
  still?: boolean
  rows: LicenseRow[]
  title: string
  line: string
  onTick?: (what: 'step' | 'done') => void
  /** Done pressed, as it starts to fade: what's under it can change then, unseen. */
  onClosing?: () => void
  onDone: () => void
  /** The app's own window and button, so it reads as the app's dialog (each app's classes). */
  look?: { window: string; button: string }
}) {
  const card = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const quiet = still || reduced()
  // printing (in the slot), out (torn off, settling), upgrading (the band going on), shown (text and Done).
  const was: LicenseEdition | null = from ?? (upgrade ? 'mobile' : null)
  upgrade = !!was && was !== edition
  const [phase, setPhase] = useState<'printing' | 'out' | 'upgrading' | 'shown'>(quiet ? 'shown' : upgrade ? 'out' : 'printing')
  const [closing, setClosing] = useState(false)
  // Upgraded: the card reads as the full one from the band's going on.
  const [now, setNow] = useState<LicenseEdition>(upgrade && !quiet && was ? was : edition)
  const tilt = useTicketTilt(phase === 'shown' && !closing, () => onTick?.('step'))

  useLayoutEffect(() => {
    if (quiet) return
    const el = card.current
    if (!el) return
    let live = true
    const run = async () => {
      if (!upgrade) {
        // Fed out a step at a time: a quick move, then a pause, as a receipt printer does.
        el.style.transform = 'translateY(-100%)'
        await wait(380)
        let from = 0
        for (const to of STEPS) {
          if (!live) return
          const a = el.animate([{ transform: `translateY(${(from - 1) * 100}%)` }, { transform: `translateY(${(to - 1) * 100}%)` }], { duration: MOVE_MS, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', fill: 'forwards' })
          onTick?.('step')
          await a.finished.catch(() => undefined)
          el.style.transform = `translateY(${(to - 1) * 100}%)`
          a.cancel()
          from = to
          await wait(HOLD_MS)
        }
        await wait(160)
        if (!live) return
        el.style.transform = ''
        setPhase('out')
        await wait(520)
        if (!live) return
        onTick?.('done')
        setPhase('shown')
        return
      }
      // The upgrade: the mobile card, then the full band laid over its own.
      await wait(450)
      if (!live) return
      setPhase('upgrading')
      await wait(560)
      if (!live) return
      setNow(edition)
      await wait(300)
      if (!live) return
      onTick?.('done')
      await wait(250)
      if (!live) return
      setPhase('shown')
    }
    void run()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (phase === 'shown') button.current?.focus({ preventScroll: true })
  }, [phase])
  const close = () => {
    if (closing) return
    setClosing(true)
    onClosing?.()
    setTimeout(onDone, reduced() ? 0 : 200)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Escape' || e.key === 'Enter') && phase === 'shown') {
        e.preventDefault()
        e.stopImmediatePropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const before = upgrade && now !== edition
  const shownRows = rows.map((r) => ({ label: before ? (r.wasLabel ?? r.label) : r.label, shown: before && r.was !== undefined ? r.was : r.value }))
  return (
    <div className={`lc-back${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`lc-window ${look.window} lc-${phase}${upgrade ? ` lc-upgrade lc-from-${was} lc-to-${edition}` : ''}${quiet ? ' lc-quiet' : ''}`}>
        <div className="lc-stage">
          {!upgrade && <div className="lc-slot" aria-hidden="true" />}
          <div className="lc-feed">
            <div className="lc-drop">
              <div ref={tilt} className="lc-tilt">
              <div className="lc-shadow">
                <div ref={card} className={`lc-card lc-${now}`} aria-label={`${EDITION_NAME[edition]} license`}>
                  <div className="lc-band">
                    {upgrade && <span className="lc-band-new" aria-hidden="true" />}
                    <span className="lc-band-dots" aria-hidden="true" />
                    <b className="lc-mark">copyshop</b>
                    <span className="lc-edition">
                      <span key={now}>{EDITION_NAME[now]}</span>
                    </span>
                  </div>
                  <dl className="lc-rows">
                    {shownRows.map((r, i) => (
                      <div key={i} className="lc-row">
                        <dt key={r.label}>{r.label}</dt>
                        <dd key={r.shown}>{r.shown}</dd>
                      </div>
                    ))}
                  </dl>
                  <span className="lc-grain" aria-hidden="true" />
                  <span className="lc-glare" aria-hidden="true" />
                  {upgrade && <span className="lc-sheen" aria-hidden="true" />}
                </div>
              </div>
              </div>
              {upgrade && (
                <span className="lc-sparks" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <svg key={i} viewBox="0 0 10 10" className={`lc-spark lc-spark-${i}`}>
                      <path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z" />
                    </svg>
                  ))}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="lc-words">
          <div>
            <h2>{title}</h2>
            <p>{line}</p>
            <button ref={button} className={`lc-done ${look.button}`} onClick={close} disabled={phase !== 'shown'}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The day a license was got, as the card prints it: 1 Dec 2026. */
export const issuedOn = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * The card on its own, still (Settings › License): the same paper, band and
 * rows the reveal prints. `edition` null: no license yet, the card's outline
 * with `empty` in it.
 */
export function LicenseCard({ edition, rows, empty }: { edition: LicenseEdition | null; rows: LicenseRow[]; empty?: string }) {
  const tilt = useTicketTilt(!!edition)
  if (!edition)
    return (
      <div className="lc-still">
        <div className="lc-card-empty">{empty}</div>
      </div>
    )
  return (
    <div className="lc-still">
      <div ref={tilt} className="lc-tilt">
      <div className="lc-shadow">
        <div className={`lc-card lc-${edition}`} aria-label={`${EDITION_NAME[edition]} license`}>
          <div className="lc-band">
            <span className="lc-band-dots" aria-hidden="true" />
            <b className="lc-mark">copyshop</b>
            <span className="lc-edition">
              <span>{EDITION_NAME[edition]}</span>
            </span>
          </div>
          <dl className="lc-rows">
            {rows.map((r) => (
              <div key={r.label} className="lc-row">
                <dt>{r.label}</dt>
                <dd>{r.value}</dd>
              </div>
            ))}
          </dl>
          <span className="lc-grain" aria-hidden="true" />
          <span className="lc-glare" aria-hidden="true" />
        </div>
      </div>
      </div>
    </div>
  )
}

/** The trial's card: when it started and ends, and that it's everything. */
export const trialRows = (endsAt: number, days: number): LicenseRow[] => [
  { label: 'Started', value: issuedOn(endsAt - days * 86_400_000) },
  { label: 'Ends', value: issuedOn(endsAt) },
  { label: 'Includes', value: 'Everything' },
]
