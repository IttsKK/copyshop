import { useEffect, useRef, useState, type ReactNode } from 'react'
import appIcon from './assets/app-icon.png'
import { openUrl } from '../platform/native'
import { track } from '../platform/usage'
import { activate, type License } from '../transfer/license'
import { UPGRADE_PRICE, openCheckout } from '../transfer/buy'
import { DESKTOP_CHECKOUT, emailLostKey, receiveTransfers } from '../transfer/transfer'
import { TRIAL_DAYS, trialView, type TrialState } from '../transfer/trial'
import { CloseIcon } from './icons'
import { issuedOn } from './LicenseReveal'
import { showLicenseCard } from './licenseShow'

interface Props {
  /**
   * 'start': the first launch, before the trial; 'invalid': the license stopped
   * working. Nothing else answers until one of its ways in is taken.
   * 'change': another key, from Settings; 'key': the key, during or after the
   * trial; 'buy': during or after the trial (from the trial button, Settings,
   * something that needs buying, or the trial's end, once). These close.
   */
  mode: 'start' | 'removed' | 'invalid' | 'change' | 'key' | 'buy'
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
  /** Link your phone (its code): a phone with a license gives it to this computer as it links. */
  onFromPhone?: () => void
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

/** The tabs each way in shows, always in the same order. The trial's tile, once it's started, says how it stands and can't be chosen. */
const TABS_FOR: Record<Props['mode'], Tab[]> = {
  start: ['trial', 'license', 'buy'],
  removed: ['trial', 'license', 'buy'],
  invalid: ['license', 'buy'],
  buy: ['trial', 'license', 'buy'],
  key: ['license', 'buy'],
  change: ['license'],
}

/**
 * The desktop app's license sheet, as small Mac apps have: three ways in side
 * by side (the trial, a key, buying), each tab's part under them. During and
 * after the trial, buying and entering the key. Activating also brings in an
 * edit sent from the browser version with the purchase.
 */
export function ActivateDialog({ mode, trial = null, ended = false, phonePurchase = null, onTrial, onDone, onClose, onFromPhone }: Props) {
  const tabs = TABS_FOR[mode]
  /** The trial started already: its tile only says how it stands. */
  const trialUsed = mode === 'buy'
  const [tab, setTab] = useState<Tab>(trialUsed ? 'buy' : mode === 'removed' ? 'license' : tabs[0])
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
  /** The license just activated, printing (LicenseReveal); then finishing (nothing shown) till what comes after is done. */
  const [got, setGot] = useState<License | null>(null)
  const [finishing, setFinishing] = useState(false)
  /** The trial this key comes after (its card, then the full license's band laid over it). */
  const [trialBefore] = useState(() => trialView.get().trial ?? trial)
  /** Bought from the browser version: its edit, waiting for this key, fetched while the license prints (true: brought in, reload). */
  const after = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    if (tab === 'license') input.current?.focus()
  }, [tab, lost])
  useEffect(() => {
    if (!closable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || got) return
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
    // Bought from the browser version: its edit is waiting for this key (activated all the same if that fails; it can be brought in from Settings).
    after.current = receiveTransfers(license.key).then(
      (n) => n > 0,
      () => false,
    )
    setBusy(null)
    setGot(license)
    // Printed over the whole app: a sheet that blocked it closes the moment the key is in.
    const fromTrial = !phonePurchase && trialBefore
    showLicenseCard({
      edition: 'full',
      from: phonePurchase ? 'mobile' : fromTrial ? 'trial' : undefined,
      rows: fromTrial
        ? [
            { label: 'Key', value: license.displayKey, wasLabel: 'Started', was: issuedOn(fromTrial.endsAt - TRIAL_DAYS * 86_400_000) },
            { label: 'Devices', value: 'Up to 3', wasLabel: 'Ends', was: issuedOn(fromTrial.endsAt) },
            { label: 'Issued', value: issuedOn(license.activatedAt || Date.now()), wasLabel: 'Includes', was: 'Everything' },
          ]
        : [
            { label: 'Key', value: license.displayKey, wasLabel: 'Bought', was: 'App Store' },
            { label: 'Devices', value: 'Up to 3', wasLabel: 'For', was: 'Your phone' },
            { label: 'Issued', value: issuedOn(license.activatedAt || Date.now()) },
          ],
      title: 'Full license',
      line: phonePurchase ? 'The computer app is yours too' : 'Computer and phone, up to 3 devices',
      then: () => void finish(),
    })
  }

  /** The license seen: on into the app (with the browser's edit, when one came). */
  const finish = async () => {
    setFinishing(true)
    if (await after.current) {
      location.reload()
      return
    }
    onDone()
  }

  const sendKey = () =>
    run('Sending…', async () => {
      await emailLostKey(email.trim())
      setLost(false)
      setNote('If that email bought copyshop, the key has been sent to it')
    })

  /** The checkout in the browser; then the key from its email goes in here. */
  const buy = (full = false) =>
    run('Opening the checkout…', async () => {
      // For the admin page's trials (the way to a license): which checkout opened.
      track('checkout_open', full || !phonePurchase ? 'desktop' : 'upgrade')
      await (full ? openUrl(DESKTOP_CHECKOUT) : openCheckout(phonePurchase))
      setTab('license')
      setNote('Checkout opened in your browser, so enter the key from your email here')
    })

  const upgrade = !!phonePurchase
  const buyLabel = upgrade ? 'Add the computer...' : 'Buy copyshop...'

  const title =
    mode === 'change' ? 'Change license key' : mode === 'buy' && ended ? 'Your trial has ended' : mode === 'buy' ? 'Buy copyshop' : mode === 'start' ? 'Welcome to copyshop' : 'Activate copyshop'
  /** One short line under the title. */
  const lede =
    mode === 'invalid'
      ? 'The license on this computer is no longer valid'
      : mode === 'removed'
        ? 'Your photos and edits are still here'
      : mode === 'buy' && ended
        ? 'Your photos and edits are still here'
        : mode === 'buy' && trial?.active
          ? `You have ${trial.daysLeft === 1 ? '1 day' : `${trial.daysLeft} days`} left in your trial`
          : mode === 'start'
            ? 'Choose how you want to start using copyshop'
            : mode === 'change'
              ? 'Enter the new key for this computer'
              : mode === 'buy'
                ? null
                : 'Enter the key from your purchase email'

  const primary = () => {
    if (busy) return
    if (tab === 'trial') void run('Starting…', async () => onTrial?.())
    else if (tab === 'buy') void buy()
    else if (lost) email.trim() && void sendKey()
    else if (key.trim()) void activateKey()
  }
  const primaryLabel = tab === 'trial' ? 'Start trial' : tab === 'buy' ? buyLabel : lost ? 'Email my key' : 'Activate'
  const primaryOff = !!busy || (tab === 'license' && !(lost ? email : key).trim())

  /** What each tab says over the button, before anything is done: one line. */
  const said: Record<Tab, ReactNode> = {
    trial: `The trial lasts ${TRIAL_DAYS} days and includes everything`,
    buy: upgrade ? `Add the computer to copyshop for phone for ${UPGRADE_PRICE}` : 'Use on up to 3 devices, a phone counts as one',
    license: lost ? (
      <button type="button" className="link inline-link" onClick={() => setLost(false)}>
        Enter a key instead
      </button>
    ) : (
      note ?? (
        <>
          Lost your key?{' '}
          <button
            type="button"
            className="link inline-link"
            onClick={() => {
              setLost(true)
              setError(null)
            }}
          >
            Recover key
          </button>
        </>
      )
    ),
  }

  const status = busy ?? error
  if (finishing) return null
  if (got) return null
  return (
    <div className="overlay intro-overlay" onClick={closable && !busy ? onClose : undefined}>
      <div className="intro-card activate-card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {closable && (
          <button className="intro-close" title="Close (Esc)" aria-label="Close" disabled={!!busy} onClick={onClose}>
            <CloseIcon />
          </button>
        )}
        <img className="intro-icon" src={appIcon} alt="" width={56} height={56} draggable={false} />
        <h2>{title}</h2>
        {lede && <p className="intro-lede">{lede}</p>}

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
                  disabled={!!busy || (id === 'trial' && trialUsed)}
                  onClick={() => {
                    setTab(id)
                    setError(null)
                  }}
                >
                  <span className="activate-tile">
                    <span className="activate-glyph">
                      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden>
                        {TABS[id].glyph}
                      </svg>
                    </span>
                  </span>
                  <span className="activate-label">{id === 'trial' && trialUsed ? (trial?.active ? (trial.daysLeft === 1 ? '1 day left' : `${trial.daysLeft} days left`) : 'Trial ended') : TABS[id].label}</span>
                </button>
              ))}
            </div>
          )}
          {tab === 'license' && (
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
          )}
        </form>

        <div className={`activate-status${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>
          {status ?? said[tab]}
        </div>

        <button type="button" className={`primary intro-go${tab === 'buy' ? ' quiet' : ''}`} disabled={primaryOff} onClick={primary}>
          {primaryLabel}
        </button>

        {/* On every tab: someone who bought on their phone opens a new computer to this sheet, on the trial. */}
        {!lost && onFromPhone && !(tab === 'buy' && upgrade) && (
          <div className="intro-links">
            <button type="button" className="link" disabled={!!busy} title="Scan the code with copyshop on your phone: its license comes across as it links" onClick={onFromPhone}>
              Bought it on your phone? Link a phone
            </button>
          </div>
        )}
        {tab === 'buy' && upgrade && (
          <div className="intro-links">
            <button type="button" className="link" disabled={!!busy} title="copyshop on its own checkout, without the phone purchase" onClick={() => void buy(true)}>
              Full price instead
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
