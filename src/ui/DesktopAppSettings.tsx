import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { confirmWith, isNative, openUrl } from '../platform/native'
import { BUY_URL, OFFICIAL } from '../platform/build'
import { changeLicenseEmail, deactivate, knownLicense, licenseEmail, loadLicense, onLicense, requestLicenseChange, type License } from '../transfer/license'
import { DESKTOP_CHECKOUT, checkoutWithEdit, newPairing, receivePairing, type Pairing } from '../transfer/transfer'
import { PRICE } from '../transfer/buy'
import { TRIAL_DAYS, requestBuy, trialView } from '../transfer/trial'
import { isMac } from '../platform/os'
import { LicenseCard, issuedOn, trialRows } from './LicenseReveal'
import { linkedPhones, onPhoneLink, unlinkPhone, type LinkedPhone } from '../transfer/linkComputer'

/** Development: the license section as in copyshop's own builds, in a browser (App's ?trial-test). */
const TRIAL_TEST = import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('trial-test')

interface Props {
  onStatus: (message: string) => void
}

/** Whether this is the app (or a browser showing its license as the app does, ?trial-test): its license and the browser's photos; else buying it. */
export const desktopLicense = () => isNative() || TRIAL_TEST

/** Buying the desktop app from the browser: also shown by Export when a setting needs the app (GetDesktopDialog). */
export function BuySection() {
  const [bring, setBring] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buy = async () => {
    setError(null)
    if (!bring) return void (location.href = DESKTOP_CHECKOUT)
    setBusy(true)
    try {
      location.href = await checkoutWithEdit()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-head">
        <h3>Desktop app</h3>
      </div>
      <div className="settings-row">
        <span>
          copyshop Desktop <small className="muted">{PRICE}, one time</small>
        </span>
        <button onClick={buy} disabled={busy}>
          {busy ? 'Sending your edit…' : 'Buy'}
        </button>
      </div>
      <p className="settings-note">Adds full-size and PNG exports, RAW files, an export folder that keeps your originals, editing a whole folder at once, and a photo library.</p>
      <label className="check-row">
        <input type="checkbox" checked={bring} disabled={busy} onChange={(e) => setBring(e.target.checked)} />
        Open this photo and its edit in the desktop app, with your other photos' edits, recipes, plates and collage photos
      </label>
      {bring && (
        <p className="settings-note">
          They're encrypted and sent to copyshop's server, which keeps the key apart from them so it can hand both to the desktop app once you enter your license there. They're deleted when the app picks them up, or after 7 days.
        </p>
      )}
      {error && (
        <div className="settings-row">
          <span className="settings-note">{error}</span>
          <button onClick={() => (location.href = DESKTOP_CHECKOUT)}>Buy without them</button>
        </div>
      )}
    </section>
  )
}

const computerWord = () => (isMac() ? 'Mac' : /Windows/.test(navigator.userAgent) ? 'PC' : 'computer')

/**
 * Settings › License: the license as its card, who it's for and its key,
 * the computers it's on, and changing or removing it. In the trial: the
 * card's outline, and buying or entering a key.
 */
export function LicenseSettings({ onStatus }: Props) {
  // As the app has it already (read at start): no blank moment, nothing filled in after.
  const [license, setLicense] = useState<License | null | undefined>(knownLicense)
  const { access, trial } = useSyncExternalStore(trialView.subscribe, trialView.get)
  useEffect(() => {
    const load = () => void loadLicense().then((l) => setLicense(l ?? null))
    load()
    return onLicense(load)
  }, [])
  if (license === undefined) return null
  // A build from the source: no key, no updates; where to buy it, quietly (platform/build.ts).
  if (!OFFICIAL && !TRIAL_TEST)
    return (
      <section className="settings-section">
        <div className="settings-row">
          <span>Built from source</span>
          <button onClick={() => void openUrl(BUY_URL)}>Buy copyshop</button>
        </div>
      </section>
    )
  return (
    <>
      <LicenseCard
        edition={license ? 'full' : trial ? 'trial' : null}
        rows={
          license
            ? [
                { label: 'Key', value: license.displayKey },
                { label: 'Devices', value: 'Up to 3' },
                { label: 'Issued', value: issuedOn(license.activatedAt) },
              ]
            : trial
              ? trialRows(trial.endsAt, TRIAL_DAYS)
              : []
        }
        empty={access === 'ended' ? 'Trial ended' : 'No license'}
      />
      {license ? (
        <>
          <section className="settings-section">
            <EmailRow license={license} onStatus={onStatus} />
            <div className="settings-row">
              <span>Key</span>
              <span className="settings-value-row">
                <span className="settings-value mono">{license.displayKey}</span>
                <button onClick={() => void navigator.clipboard.writeText(license.key).then(() => onStatus('License key copied.'))}>Copy</button>
              </span>
            </div>
            <div className="settings-row">
              <span>
                This {computerWord()} <small className="muted">since {issuedOn(license.activatedAt)}</small>
              </span>
              <button
                title={`Free this ${computerWord()}'s place, so the key can be used on another device`}
                onClick={async () => {
                  if (!(await confirmWith(`Remove the license from this ${computerWord()}? copyshop will ask for a key again.`))) return
                  await deactivate()
                }}
              >
                Remove
              </button>
            </div>
          </section>
          <div className="settings-after">
            <button className="link" onClick={requestLicenseChange}>
              Change key…
            </button>
          </div>
        </>
      ) : (
        <div className="settings-actions">
          <button className="primary" onClick={requestBuy}>
            Buy copyshop…
          </button>
          <button onClick={requestLicenseChange}>Enter key…</button>
        </div>
      )}
    </>
  )
}

/**
 * The license's email, where a lost key is sent: as Polar has it (kept with
 * the license once read, so it shows at once after the first time), changed
 * in place. An App Store purchase has none of the buyer's yet: Not set, Add.
 */
function EmailRow({ license, onStatus }: { license: License; onStatus: (message: string) => void }) {
  const [email, setEmail] = useState<string | null | undefined>(license.email)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void licenseEmail(license).then((e) => live && e !== undefined && setEmail(e))
    return () => {
      live = false
    }
  }, [license])

  const save = async () => {
    if (!draft.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const now = await changeLicenseEmail(license, draft)
      setEmail(now)
      setEditing(false)
      onStatus(`Your license's email is ${now}.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (editing)
    return (
      <form
        className="settings-row settings-edit"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input
          type="email"
          autoFocus
          value={draft}
          placeholder="you@example.com"
          aria-label="Email"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value)
            setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setEditing(false)
            }
          }}
        />
        {error && <small className="settings-error">{error}</small>}
        <span className="settings-value-row">
          <button type="button" disabled={busy} onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !draft.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </span>
      </form>
    )
  return (
    <div className="settings-row" title="Where your key is sent if you lose it">
      <span>Email</span>
      <span className="settings-value-row">
        <span className={`settings-value settings-fade${email === undefined ? '' : ' in'}`}>{email ?? (email === null ? 'Not set' : '')}</span>
        <button
          disabled={email === undefined}
          onClick={() => {
            setDraft(email ?? '')
            setError(null)
            setEditing(true)
          }}
        >
          {email ? 'Change…' : 'Add…'}
        </button>
      </span>
    </div>
  )
}

/**
 * Settings › Devices: this computer and the phones linked to it. A phone
 * with the same license links by itself; one without it is added by the
 * code (Link a phone), and takes the license as it links. Unlink stops photos
 * and edits going between them; each keeps its license.
 */
export function DevicesSettings({ onStatus, onAddPhone }: Props & { onAddPhone: () => void }) {
  const [phones, setPhones] = useState<LinkedPhone[] | null>(null)
  useEffect(() => {
    const load = () => void linkedPhones().then(setPhones, () => setPhones([]))
    load()
    return onPhoneLink((e) => e.kind === 'phones' && setPhones(e.phones))
  }, [])
  if (!phones) return null
  return (
    <>
      <section className="settings-section">
        <div className="settings-row">
          <span>
            This {computerWord()} <small className="muted">this one</small>
          </span>
        </div>
        {phones.map((p) => (
          <div key={p.id} className="settings-row">
            <span>
              {p.name} <small className="muted">linked {issuedOn(p.linkedAt)}</small>
            </span>
            <button
              title="Photos and edits stop going between them; each keeps its license and what it has"
              onClick={async () => {
                if (!(await confirmWith(`Unlink ${p.name}? Each keeps its license, photos and edits.`))) return
                await unlinkPhone(p.id)
                onStatus(`Unlinked ${p.name}.`)
              }}
            >
              Unlink
            </button>
          </div>
        ))}
      </section>
      <div className="settings-actions" title="A code to scan with copyshop on your phone: it links, and takes this computer's license if it has none">
        <button onClick={onAddPhone}>Link a phone…</button>
      </div>
      <p className="settings-note">A phone with your license links by itself</p>
    </>
  )
}

/** Library › the photo open in the browser playground, with its edit, brought in here. */
export function BringInRow({ onStatus }: Props) {
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const waiting = useRef<AbortController | null>(null)
  useEffect(() => () => waiting.current?.abort(), [])

  const bringIn = async () => {
    const p = newPairing()
    const ctrl = new AbortController()
    waiting.current?.abort()
    waiting.current = ctrl
    setPairing(p)
    await openUrl(p.url)
    try {
      await receivePairing(p, ctrl.signal)
      onStatus('Opening the photo from the playground.')
      setTimeout(() => location.reload(), 600)
    } catch (e) {
      if (!ctrl.signal.aborted) onStatus(`The photo from the playground didn't come across: ${(e as Error).message}`)
    } finally {
      if (waiting.current === ctrl) {
        waiting.current = null
        setPairing(null)
      }
    }
  }

  return (
    <>
      <div className="settings-row" title="Brings in the photo open in the browser playground, with its edit">
        <span>Photo from the browser</span>
        {pairing ? (
          <button onClick={() => waiting.current?.abort()}>Stop waiting</button>
        ) : (
          <button onClick={() => void bringIn()}>Bring in…</button>
        )}
      </div>
      {pairing && (
        <p className="settings-note">
          Press Send in the browser. Another browser?{' '}
          <button className="link inline-link" onClick={() => void navigator.clipboard.writeText(pairing.url).then(() => onStatus('Link copied.'))}>
            Copy link
          </button>
        </p>
      )}
    </>
  )
}
