import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { confirmWith, isNative, openUrl } from '../platform/native'
import { BUY_URL, OFFICIAL } from '../platform/build'
import { deactivate, licenseDetails, loadLicense, onLicense, requestLicenseChange, type License } from '../transfer/license'
import { DESKTOP_CHECKOUT, checkoutWithEdit, newPairing, receivePairing, type Pairing } from '../transfer/transfer'
import { PRICE } from '../transfer/buy'
import { TRIAL_DAYS, requestBuy, trialLabel, trialView } from '../transfer/trial'
import { isMac } from '../platform/os'
import { LicenseCard, issuedOn, trialRows } from './LicenseReveal'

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
  const [license, setLicense] = useState<License | null | undefined>(undefined)
  const [details, setDetails] = useState<{ email: string | null; devices: number | null } | null>(null)
  const { access, trial } = useSyncExternalStore(trialView.subscribe, trialView.get)

  useEffect(() => {
    const load = () => void loadLicense().then((l) => setLicense(l ?? null))
    load()
    return onLicense(load)
  }, [])
  useEffect(() => {
    if (!license) return setDetails(null)
    let live = true
    void licenseDetails(license).then((d) => live && setDetails(d))
    return () => {
      live = false
    }
  }, [license])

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
  const devices = details?.devices ?? 3
  return (
    <>
      <LicenseCard
        edition={license ? 'full' : trial ? 'trial' : null}
        rows={
          license
            ? [
                { label: 'Key', value: license.displayKey },
                { label: 'Devices', value: `Up to ${devices}` },
                { label: 'Issued', value: issuedOn(license.activatedAt) },
              ]
            : trial
              ? trialRows(trial.endsAt, TRIAL_DAYS)
              : []
        }
        empty={access === 'trial' && trial ? trialLabel(trial) : access === 'ended' ? 'Trial ended' : 'No license'}
      />
      {license ? (
        <>
          <section className="settings-section">
            {details?.email && (
              <div className="settings-row">
                <span>Bought by</span>
                <span className="settings-value">{details.email}</span>
              </div>
            )}
            <div className="settings-row">
              <span>Key</span>
              <span className="settings-value-row">
                <span className="settings-value mono">{license.displayKey}</span>
                <button onClick={() => void navigator.clipboard.writeText(license.key).then(() => onStatus('License key copied.'))}>Copy</button>
              </span>
            </div>
          </section>
          <section className="settings-section">
            <div className="settings-head">
              <h3>Devices</h3>
              <small className="muted">Up to {devices}</small>
            </div>
            <div className="settings-row">
              <span className="settings-device">
                <span>This {computerWord()}</span>
                <small>Since {issuedOn(license.activatedAt)}</small>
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
          <div className="settings-actions">
            <button onClick={requestLicenseChange}>Change key…</button>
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
