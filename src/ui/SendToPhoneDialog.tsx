import { useEffect, useMemo, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { airdropUrl, isNative, onMac, type PhotoFile } from '../platform/native'
import { checkPhones, linkedPhones, onPhoneLink } from '../transfer/linkComputer'
import { deleteSend, newPhonePairing, pairingText } from '../transfer/phone'
import { sendToPhone } from '../transfer/phoneSend'
import { SERVER } from '../transfer/transfer'

interface Props {
  files: PhotoFile[]
  onClose: () => void
}

type State = { kind: 'idle' } | { kind: 'sending'; to: string; done: number; of: number } | { kind: 'sent'; to: string } | { kind: 'received' } | { kind: 'error'; message: string }

/** Getting copyshop on a phone, nothing more: the site sends the phone to its store. */
const GET_APP = 'https://getcopyshop.com/phone'

/**
 * The Library's Phone: photos sent to copyshop on the phone, and the phone
 * linked to this computer. A phone linked before gets them straight away; a
 * new one scans the code with its camera (or copyshop's Scan code), which
 * links it too: the code is a link to the site, which copyshop on the phone
 * opens by itself, or the site sends the phone to get copyshop (the App
 * Store, or Android's test). On a Mac the same link goes by AirDrop; on
 * Windows and Linux a second, smaller code only gets the phone app. Once linked, photos come back from the phone into the Library's From
 * phone folder, and the edits of photos both have stay the same on both.
 * Everything goes encrypted, so copyshop's server can't open it.
 */
export function SendToPhoneDialog({ files, onClose }: Props) {
  const pairing = useMemo(newPhonePairing, [])
  const text = pairingText(pairing)
  const n = files.length
  const [state, setState] = useState<State>({ kind: 'idle' })
  // The code shows from the start (a linked phone gets photos straight from the Library, not here).
  const scanning = true
  const [copied, setCopied] = useState(false)
  /** A phone that linked while the code showed: the moment that says so (a phone giving its license closes this first, App.tsx). */
  const [linked, setLinked] = useState<string | null>(null)
  const known = useRef<Set<string> | null>(null)
  const abort = useRef(new AbortController())
  const codeSent = useRef(false)

  useEffect(() => {
    let wait: ReturnType<typeof setTimeout> | undefined
    void linkedPhones().then((p) => {
      known.current = new Set(p.map((x) => x.id))

    })
    const off = onPhoneLink((e) => {
      if (e.kind !== 'phones') return
      const added = known.current && e.phones.find((x) => !known.current!.has(x.id))
      if (added && !n) wait = setTimeout(() => setLinked(added.name), 250)
      if (known.current) for (const x of e.phones) known.current.add(x.id)
    })
    return () => {
      off()
      clearTimeout(wait)
    }
  }, [])

  // While the code shows, a phone that scans it says hello within a few seconds.
  useEffect(() => {
    if (!scanning) return
    const t = setInterval(() => void checkPhones(), 3000)
    return () => clearInterval(t)
  }, [scanning])

  const qr = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    return q
  }, [text])
  // AirDrop on a Mac; elsewhere the code for the app alone.
  const airdrop = isNative() && onMac()
  const getApp = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(GET_APP)
    q.make()
    return q
  }, [])
  const [dropped, setDropped] = useState<string | null>(null)

  // The send behind the code starts once the code shows (with no photos, it only links).
  useEffect(() => {
    if (!scanning || codeSent.current) return
    codeSent.current = true
    const ctl = abort.current
    setState({ kind: 'sending', to: 'code', done: 0, of: n })
    sendToPhone(files, pairing, (done, of) => setState({ kind: 'sending', to: 'code', done, of }), ctl.signal).then(
      () => setState({ kind: 'sent', to: 'code' }),
      (e: Error) => !ctl.signal.aborted && setState({ kind: 'error', message: e.message }),
    )
  }, [scanning, files, n, pairing])

  // Sent through the code: the phone deletes the send when it has it all, which is how this knows.
  useEffect(() => {
    if (state.kind !== 'sent' || state.to !== 'code') return
    const t = setInterval(async () => {
      const res = await fetch(`${SERVER}/v1/pairs/${pairing.id}/0`, { method: 'GET', cache: 'no-store' }).catch(() => null)
      if (res?.status === 404) setState({ kind: 'received' })
    }, 3000)
    return () => clearInterval(t)
  }, [state, pairing.id])



  const close = () => {
    abort.current.abort()
    if (codeSent.current && state.kind !== 'received') void deleteSend(pairing.id)
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // Linked by the code (and no license came with it, which prints instead): one moment, as the phone shows its own.
  if (linked || (!n && state.kind === 'received'))
    return (
      <div className="overlay intro-overlay" onClick={close}>
        <div className="intro-card send-phone linked" role="dialog" aria-label="Linked" onClick={(e) => e.stopPropagation()}>
          <svg className="linked-stamp" viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="24" />
            <path d="M15.5 27.5l7 7 14-15" />
          </svg>
          <h2>Linked to your {linked ?? 'phone'}</h2>
          <p className="intro-lede">Send it photos from the Library. Edits stay the same on both.</p>
          <button className="primary intro-go" autoFocus onClick={close}>
            Done
          </button>
        </div>
      </div>
    )

  const what = n === 1 ? 'a photo' : `${n} photos`
  // One line under the code: only what's happening, not what isn't.
  const status =
    state.kind === 'error'
      ? state.message
      : state.kind === 'received'
        ? n
          ? 'On your phone now'
          : 'Linked'
        : state.kind === 'sending' && n
          ? `Getting ${Math.min(state.of, state.done + 1)} of ${state.of} ready…`
          : state.kind === 'sent' && n
            ? 'Ready. Waiting for your phone…'
            : null

  return (
    <div className="overlay intro-overlay" onClick={close}>
      <div className="intro-card send-phone" role="dialog" aria-label={n ? `Send ${what} to your phone` : 'Link a phone'} onClick={(e) => e.stopPropagation()}>
        <h2>{n ? `Send ${what} to your phone` : 'Link a phone'}</h2>
        <p className="intro-lede">Scan with your phone's camera</p>
        <div
          className="send-phone-qr"
          role="img"
          aria-label="Code to scan with the phone"
          title="It links copyshop on the phone to this computer. What goes between them is encrypted here: copyshop's server can't open it, and deletes it once it arrives."
          dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true }) }}
        />
        {airdrop ? (
          <button
            className="send-phone-airdrop"
            onClick={() => {
              setDropped(null)
              airdropUrl(text).catch((e: Error) => setDropped(String(e?.message ?? e)))
            }}
          >
            AirDrop to your iPhone
          </button>
        ) : (
          <div className="send-phone-get">
            <div
              className="send-phone-qr small"
              role="img"
              aria-label="Code for getting copyshop on a phone"
              dangerouslySetInnerHTML={{ __html: getApp.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) }}
            />
            <span>Get copyshop on your phone</span>
          </div>
        )}
        {(dropped || status) && (
          <p className={`send-phone-status${state.kind === 'error' || dropped ? ' error' : ''}`} role={state.kind === 'error' || dropped ? 'alert' : 'status'}>
            {dropped ?? status}
          </p>
        )}
        <button className={`intro-go${state.kind === 'received' ? ' primary' : ''}`} onClick={close}>
          {state.kind === 'received' ? 'Done' : 'Close'}
        </button>
        <div className="intro-links">
          <button
            className="link"
            title="For pasting into Link a computer on a phone that can't scan"
            onClick={() =>
              void navigator.clipboard.writeText(text).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              })
            }
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>
    </div>
  )
}
