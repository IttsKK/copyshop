import { useEffect, useRef, useState, type ReactNode } from 'react'
import appIcon from './assets/app-icon.png'
import { openUrl } from '../platform/native'
import { activate } from '../transfer/license'
import { PRICE, UPGRADE_PRICE, openCheckout } from '../transfer/buy'
import { DESKTOP_CHECKOUT, emailLostKey, receiveTransfers } from '../transfer/transfer'
import { TRIAL_DAYS, trialLabel, type TrialState } from '../transfer/trial'
import { CloseIcon } from './icons'

interface Props {
  /**
   * 'start': the first launch, before the trial; 'invalid': the license stopped
   * working. Nothing else answers until one of its ways in is taken.
   * 'change': another key, from Settings; 'key': the key, during or after the
   * trial; 'buy': during or after the trial (from the trial button, Settings,
   * something that needs buying, or the trial's end, once). These close.
   */
  mode: 'start' | 'invalid' | 'change' | 'key' | 'buy'
  /** The trial, for 'buy': days left, or over. */
  trial?: TrialState | null
  /** The trial's end, said the one time. */
  ended?: boolean
  /** A linked phone's copyshop for phone purchase: Buy is the computer at the difference. */
  phonePurchase?: string | null
  /** Start the 7-day trial ('start'). */
  onTrial?: () => Promise<void>
  onDone: () => void
  onClose?: () => void
}

type Tab = 'trial' | 'license' | 'buy'

const TABS: Record<Tab, { label: string; tint: string; glyph: ReactNode }> = {
  trial: {
    label: 'Trial',
    tint: '#e9935f',
    glyph: (
      <>
        <circle cx="10" cy="10" r="6.5" />
        <path d="M10 6.5V10l2.5 1.8" />
      </>
    ),
  },
  license: {
    label: 'License',
    tint: '#6fc7a4',
    glyph: (
      <>
        <circle cx="7" cy="10" r="3.2" />
        <path d="M10.2 10H16.5M14.2 10v2.4M16.5 10v1.8" />
      </>
    ),
  },
  buy: {
    label: 'Buy',
    tint: '#e3b469',
    glyph: (
      <>
        <path d="M4.5 7.5h11l-.8 8.5H5.3z" />
        <path d="M7.5 7.5V6a2.5 2.5 0 0 1 5 0v1.5" />
      </>
    ),
  },
}

/** The tabs each way in shows, the first chosen: the trial first for a new install. */
const TABS_FOR: Record<Props['mode'], Tab[]> = {
  start: ['trial', 'license', 'buy'],
  invalid: ['license', 'buy'],
  buy: ['buy', 'license'],
  key: ['license', 'buy'],
  change: ['license'],
}

/**
 * The desktop app's license sheet, as small Mac apps have: three ways in side
 * by side (the trial, a key, buying), each tab's part under them. During and
 * after the trial, buying and entering the key. Activating also brings in an
 * edit sent from the browser version with the purchase.
 */
export function ActivateDialog({ mode, trial = null, ended = false, phonePurchase = null, onTrial, onDone, onClose }: Props) {
  const tabs = TABS_FOR[mode]
  const [tab, setTab] = useState<Tab>(tabs[0])
  const input = useRef<HTMLInputElement>(null)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** "Lost your key?": the field takes the email it was bought with, and the key is emailed there. */
  const [lost, setLost] = useState(false)
  const [email, setEmail] = useState('')
  /** Said under the field: the key is on its way, or the checkout is open. */
  const [note, setNote] = useState<string | null>(null)
  const closable = (mode === 'change' || mode === 'key' || mode === 'buy') && !!onClose

  useEffect(() => {
    if (tab === 'license') input.current?.focus()
  }, [tab, lost])
  useEffect(() => {
    if (!closable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose?.()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closable, onClose, busy])

  const run = async (label: string, fn: () => Promise<void>) => {
    setError(null)
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const activateKey = async () => {
    setError(null)
    setBusy('Activating…')
    let license
    try {
      license = await activate(key)
    } catch (e) {
      setError((e as Error).message)
      setBusy(null)
      return
    }
    // Bought from the browser version: its edit is waiting for this key.
    setBusy('Opening your edit from the browser…')
    try {
      if ((await receiveTransfers(license.key)) > 0) {
        location.reload()
        return
      }
    } catch {
      /* activated all the same; it can be brought in from Settings */
    }
    onDone()
  }

  const sendKey = () =>
    run('Sending…', async () => {
      await emailLostKey(email.trim())
      setLost(false)
      setNote('If that email bought copyshop, the key is on its way.')
    })

  /** The checkout in the browser; then the key from its email goes in here. */
  const buy = (full = false) =>
    run('Opening the checkout…', async () => {
      await (full ? openUrl(DESKTOP_CHECKOUT) : openCheckout(phonePurchase))
      setTab('license')
      setNote('Checkout is open in your browser. Paste the key from your email.')
    })

  const upgrade = !!phonePurchase
  const buyLabel = upgrade ? `Add the computer for ${UPGRADE_PRICE}` : `Buy for ${PRICE}`

  const title =
    mode === 'change'
      ? 'Change license key'
      : mode === 'buy'
        ? ended
          ? 'Your trial has ended'
          : 'Buy copyshop'
        : mode === 'start'
          ? 'Welcome to copyshop'
          : 'Activate copyshop'
  const lede =
    mode === 'change'
      ? 'This computer moves over to the new key.'
      : mode === 'invalid'
        ? "The license on this computer isn't valid any more."
        : mode === 'buy'
          ? ended
            ? 'Everything you made is still here. Buy copyshop to keep editing and exporting.'
            : trial?.active
              ? `${trialLabel(trial)}. Then ${PRICE} once.`
              : `${PRICE} once.`
          : mode === 'key'
            ? 'Enter the key from your purchase email.'
            : 'Choose how to start.'

  const primary = () => {
    if (busy) return
    if (tab === 'trial') void run('Starting…', async () => onTrial?.())
    else if (tab === 'buy') void buy()
    else if (lost) email.trim() && void sendKey()
    else if (key.trim()) void activateKey()
  }
  const primaryLabel = tab === 'trial' ? `Start ${TRIAL_DAYS}-day free trial` : tab === 'buy' ? buyLabel : lost ? 'Email my key' : 'Activate'
  const primaryOff = !!busy || (tab === 'license' && !(lost ? email : key).trim())

  /** What each tab says under the panel, before anything is done. */
  const said: Record<Tab, ReactNode> = {
    trial: 'Refunds within 14 days of buying, no questions asked.',
    buy: 'Checkout opens in your browser. Refunds within 14 days.',
    license: lost ? (
      <button type="button" className="link inline-link" onClick={() => setLost(false)}>
        Enter a key instead
      </button>
    ) : (
      <>
        {note ?? 'Lost your key?'}{' '}
        {!note && (
          <button
            type="button"
            className="link inline-link"
            onClick={() => {
              setLost(true)
              setError(null)
            }}
          >
            Email it to me
          </button>
        )}
      </>
    ),
  }

  const status = busy ?? error
  return (
    <div className="overlay intro-overlay" onClick={closable && !busy ? onClose : undefined}>
      <div className="intro-card activate-card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {closable && (
          <button className="intro-close" title="Close (Esc)" aria-label="Close" disabled={!!busy} onClick={onClose}>
            <CloseIcon />
          </button>
        )}
        <img className="intro-icon" src={appIcon} alt="" width={64} height={64} draggable={false} />
        <h2>{title}</h2>
        <p className="intro-lede">{lede}</p>

        <form
          className="activate-panel"
          onSubmit={(e) => {
            e.preventDefault()
            primary()
          }}
        >
          {tabs.length > 1 && (
            <div className="activate-tabs" role="tablist" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
              {tabs.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={`activate-tab${tab === id ? ' on' : ''}`}
                  style={{ ['--tint' as string]: TABS[id].tint }}
                  disabled={!!busy}
                  onClick={() => {
                    setTab(id)
                    setError(null)
                  }}
                >
                  <span className="activate-glyph">
                    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
                      {TABS[id].glyph}
                    </svg>
                  </span>
                  {TABS[id].label}
                </button>
              ))}
            </div>
          )}

          {/* Every tab's part in the same place, the others hidden: the panel is
              as tall as the tallest, so switching tabs never resizes it. */}
          <div className="activate-body">
            {tabs.includes('trial') && (
              <div className={`activate-pane${tab === 'trial' ? ' on' : ''}`} aria-hidden={tab !== 'trial'}>
                <p>
                  Everything, free for {TRIAL_DAYS} days. Then {PRICE} once to keep editing. Nothing is charged by itself.
                </p>
              </div>
            )}
            <div className={`activate-pane${tab === 'license' ? ' on' : ''}`} aria-hidden={tab !== 'license'}>
              <label className="activate-key">
                <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden>
                  {lost ? (
                    <>
                      <rect x="3" y="5" width="14" height="10" rx="2" />
                      <path d="M3.5 6l6.5 5 6.5-5" />
                    </>
                  ) : (
                    TABS.license.glyph
                  )}
                </svg>
                {lost ? (
                  <input
                    ref={input}
                    type="email"
                    value={email}
                    placeholder="The email you bought it with"
                    aria-label="Email address"
                    spellCheck={false}
                    autoCapitalize="off"
                    disabled={!!busy}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setError(null)
                    }}
                  />
                ) : (
                  <input
                    ref={input}
                    type="text"
                    value={key}
                    placeholder="License key"
                    aria-label="License key"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="off"
                    disabled={!!busy}
                    onChange={(e) => {
                      setKey(e.target.value)
                      setError(null)
                    }}
                  />
                )}
              </label>
            </div>
            {tabs.includes('buy') && (
              <div className={`activate-pane${tab === 'buy' ? ' on' : ''}`} aria-hidden={tab !== 'buy'}>
                <p>
                  {upgrade
                    ? `You have copyshop for phone: add the computer for ${UPGRADE_PRICE}.`
                    : `${PRICE} once, updates included, on up to three computers. Your key comes by email.`}
                </p>
              </div>
            )}
          </div>
        </form>

        <div className={`activate-status${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>
          {status ??
            tabs.map((id) => (
              <span key={id} className={`activate-pane${tab === id ? ' on' : ''}`} aria-hidden={tab !== id}>
                {said[id]}
              </span>
            ))}
        </div>

        <button type="button" className="primary intro-go" disabled={primaryOff} onClick={primary}>
          {primaryLabel}
        </button>

        {(mode === 'buy' || (tab === 'buy' && upgrade)) && (
          <div className="intro-links">
            {mode === 'buy' && (
              <button type="button" className="link" disabled={!!busy} onClick={onClose}>
                Not now
              </button>
            )}
            {tab === 'buy' && upgrade && (
              <button type="button" className="link" disabled={!!busy} title="copyshop on its own checkout, without the phone purchase" onClick={() => void buy(true)}>
                Full price instead
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
