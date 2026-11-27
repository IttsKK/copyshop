import { useEffect, useRef, useState } from 'react'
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

type Screen = 'welcome' | 'buy' | 'key' | 'lost'

const KeyGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden>
    <circle cx="7" cy="10" r="3.2" />
    <path d="M10.2 10H16.5M14.2 10v2.4M16.5 10v1.8" />
  </svg>
)
const MailGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden>
    <rect x="3" y="5" width="14" height="10" rx="2" />
    <path d="M3.5 6l6.5 5 6.5-5" />
  </svg>
)

/**
 * The desktop app's license sheet, as small Mac apps have: the first launch
 * starts the 7-day trial (or takes a key, or buys); during and after the
 * trial, buying and entering the key. Activating also brings in an edit sent
 * from the browser version with the purchase.
 */
export function ActivateDialog({ mode, trial = null, ended = false, phonePurchase = null, onTrial, onDone, onClose }: Props) {
  const first: Screen = mode === 'start' ? 'welcome' : mode === 'buy' ? 'buy' : 'key'
  const [screen, setScreen] = useState<Screen>(first)
  const input = useRef<HTMLInputElement>(null)
  const [key, setKey] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Said under the field: the key is on its way, or emailed. */
  const [note, setNote] = useState<string | null>(null)
  const closable = (mode === 'change' || mode === 'key' || mode === 'buy') && !!onClose

  const go = (to: Screen) => {
    setScreen(to)
    setError(null)
  }

  useEffect(() => {
    if (screen === 'key' || screen === 'lost') input.current?.focus()
  }, [screen])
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

  const startTrial = () => run('Starting…', async () => onTrial?.())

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
      setNote('If that email bought copyshop, the key is on its way.')
      setScreen('key')
    })

  /** The checkout in the browser; then the key from its email goes in here. */
  const buy = (full = false) =>
    run('Opening the checkout…', async () => {
      await (full ? openUrl(DESKTOP_CHECKOUT) : openCheckout(phonePurchase))
      setNote('Checkout is open in your browser. Paste the key from your email.')
      setScreen('key')
    })

  const upgrade = !!phonePurchase
  const buyLabel = upgrade ? `Add the computer for ${UPGRADE_PRICE}` : `Buy for ${PRICE}`

  const title =
    screen === 'welcome'
      ? 'copyshop'
      : screen === 'buy'
        ? ended
          ? 'Your trial has ended'
          : 'Buy copyshop'
        : mode === 'change'
          ? 'Change license key'
          : screen === 'lost'
            ? 'Find your key'
            : 'Activate copyshop'
  const lede =
    screen === 'welcome'
      ? `Everything works for ${TRIAL_DAYS} days. Then ${PRICE} once, phone app included. Nothing is charged by itself.`
      : screen === 'buy'
        ? ended
          ? 'Everything you made is still here. Buy copyshop to keep editing and exporting.'
          : `${trial?.active ? `${trialLabel(trial)}. ` : ''}${PRICE} once, phone app included.`
        : screen === 'lost'
          ? 'The key goes to the email you bought with.'
          : mode === 'change'
            ? 'This computer moves over to the new key.'
            : mode === 'invalid'
              ? "The license on this computer isn't valid any more."
              : 'Enter the key from your purchase email.'

  const primary = () => {
    if (busy) return
    if (screen === 'welcome') void startTrial()
    else if (screen === 'buy') void buy()
    else if (screen === 'lost') email.trim() && void sendKey()
    else if (key.trim()) void activateKey()
  }
  const primaryLabel =
    screen === 'welcome' ? `Start ${TRIAL_DAYS}-day free trial` : screen === 'buy' ? buyLabel : screen === 'lost' ? 'Email my key' : 'Activate'
  const primaryOff = !!busy || (screen === 'key' && !key.trim()) || (screen === 'lost' && !email.trim())
  /** Where Back goes from the key screens: the screen this sheet opened on. */
  const back = first !== 'key' ? first : null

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

        {upgrade && (screen === 'welcome' || screen === 'buy') && (
          <p className="activate-offer" title="Your copyshop for phone purchase counts toward it. The App Store purchase is checked with Apple.">
            You have copyshop for phone: add the computer for {UPGRADE_PRICE}
          </p>
        )}

        {(screen === 'key' || screen === 'lost') && (
          <form
            className="activate-panel"
            onSubmit={(e) => {
              e.preventDefault()
              primary()
            }}
          >
            <label className="activate-key">
              {screen === 'lost' ? <MailGlyph /> : <KeyGlyph />}
              {screen === 'lost' ? (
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
          </form>
        )}

        <div className={`activate-status${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>
          {status ??
            (screen === 'key' ? (
              <span>
                {note ?? 'Lost your key?'}{' '}
                {!note && (
                  <button type="button" className="link inline-link" onClick={() => go('lost')}>
                    Email it to me
                  </button>
                )}
              </span>
            ) : screen === 'welcome' || screen === 'buy' ? (
              'Refunds within 14 days, no questions asked.'
            ) : null)}
        </div>

        <button type="button" className="primary intro-go" disabled={primaryOff} onClick={primary}>
          {primaryLabel}
        </button>

        {(screen === 'welcome' || screen === 'buy') && (
          <div className="activate-row">
            <button type="button" disabled={!!busy} onClick={() => go('key')}>
              Enter key
            </button>
            {screen === 'welcome' ? (
              <button type="button" disabled={!!busy} title={upgrade ? `Add the computer to copyshop for phone for ${UPGRADE_PRICE}` : `${PRICE} once, in your browser`} onClick={() => void buy()}>
                {upgrade ? `Add for ${UPGRADE_PRICE}` : 'Buy'}
              </button>
            ) : (
              <button type="button" disabled={!!busy} onClick={onClose}>
                Not now
              </button>
            )}
          </div>
        )}

        <div className="intro-links">
          {(screen === 'welcome' || screen === 'buy') && (
            <button type="button" className="link" disabled={!!busy} title="Email the key to the address you bought with" onClick={() => go('lost')}>
              Find your key
            </button>
          )}
          {(screen === 'welcome' || screen === 'buy') && upgrade && (
            <button type="button" className="link" disabled={!!busy} title="copyshop on its own checkout, without the phone purchase" onClick={() => void buy(true)}>
              Full price instead
            </button>
          )}
          {screen === 'key' && back && (
            <button type="button" className="link" disabled={!!busy} onClick={() => go(back)}>
              Back
            </button>
          )}
          {screen === 'key' && !back && (mode === 'invalid' || mode === 'key') && (
            <button type="button" className="link" disabled={!!busy} onClick={() => void buy()}>
              {buyLabel}
            </button>
          )}
          {screen === 'lost' && (
            <button type="button" className="link" disabled={!!busy} onClick={() => go('key')}>
              Enter a key instead
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
