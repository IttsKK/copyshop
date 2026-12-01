import { useEffect, useRef, useState } from 'react'
import { openUrl } from '../platform/native'
import { track } from '../platform/usage'
import { keptGalleryDetails, submitToGallery, type GalleryDetails, type GalleryItem } from './gallery'
import { CloseIcon } from './icons'

interface Props {
  /** The photos to send (GALLERY_MAX at most), each made with its edit while the form is filled in. */
  items: GalleryItem[]
  /** Where they were chosen, for the usage counts: the editor's open photo, or the Library. */
  from: 'editor' | 'library'
  onClose: () => void
}

type Made = { photo: Blob; tools: string[]; url: string } | { error: string } | null

/**
 * Submit to Gallery (File menu, the Library's menu and sidebar, and the
 * site's Add your own link): the photos with their edits, how to be
 * credited, and the box that says they're theirs to share. Each is sent on
 * its own and gives the link that takes it down.
 * The playground's form says the same (src/web/Playground.tsx ShareForm).
 */
export function GalleryDialog({ items: given, from, onClose }: Props) {
  const [items, setItems] = useState(given)
  const [details, setDetails] = useState<GalleryDetails>(keptGalleryDetails)
  const [rights, setRights] = useState(false)
  const [made, setMade] = useState<Record<string, Made>>({})
  /** Each photo's take-down link, once sent. */
  const [sent, setSent] = useState<Record<string, string>>({})
  const [sending, setSending] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => card.current?.querySelector('input')?.focus(), [])
  useEffect(() => {
    let live = true
    const urls: string[] = []
    for (const it of given)
      it.made.then(
        ({ photo, tools }) => {
          if (!live) return
          const url = URL.createObjectURL(photo)
          urls.push(url)
          setMade((m) => ({ ...m, [it.key]: { photo, tools, url } }))
        },
        (err: Error) => live && setMade((m) => ({ ...m, [it.key]: { error: err.message } })),
      )
    return () => {
      live = false
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [given])
  const many = items.length > 1
  const ready = (it: GalleryItem) => {
    const m = made[it.key]
    return m && 'photo' in m ? m : null
  }
  const toSend = items.filter((it) => !sent[it.key])
  const allMade = toSend.every((it) => made[it.key])
  const canSend = toSend.some(ready) && allMade && details.credit.trim().length > 0 && rights && sending === null
  const send = async () => {
    if (!canSend) return
    setError(null)
    let n = 0
    let ok = 0
    for (const it of toSend) {
      const m = ready(it)
      if (!m) continue
      setSending(++n)
      try {
        const remove = await submitToGallery(m.photo, details, m.tools)
        setSent((s) => ({ ...s, [it.key]: remove }))
        ok++
      } catch (e) {
        setError((e as Error).message)
        break
      }
    }
    setSending(null)
    if (ok) track('share_sent', 'desktop', from, ok)
  }
  const sentItems = items.filter((it) => sent[it.key])
  const done = sentItems.length > 0 && sentItems.length === items.filter((it) => ready(it)).length
  const links = sentItems.map((it) => (many ? `${it.name}: ${sent[it.key]}` : sent[it.key])).join('\n')
  const failed = items.filter((it) => {
    const m = made[it.key]
    return m && 'error' in m
  })
  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="overlay-card settings-card feedback-card gallery-card"
        role="dialog"
        aria-label="Submit to Gallery"
        tabIndex={-1}
        ref={card}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
        }}
      >
        <header>
          <h2>Submit to Gallery</h2>
          <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="settings-body feedback-body">
          {many ? (
            <div className="gallery-photos" style={{ ['--cols' as string]: String(items.length <= 5 ? items.length : Math.ceil(items.length / 2)) }}>
              {items.map((it) => {
                const m = made[it.key]
                return (
                  <figure key={it.key} className={`gallery-thumb${sent[it.key] ? ' sent' : ''}`} title={it.name}>
                    {m && 'url' in m ? <img src={m.url} alt={it.name} /> : <span className="hint-line">{m ? 'Could not make it' : 'Making…'}</span>}
                    {sent[it.key] && <i className="gallery-thumb-sent" aria-label="Sent">✓</i>}
                    {!sent[it.key] && sending === null && (
                      <button
                        className="gallery-thumb-drop"
                        title="Leave this one out"
                        aria-label={`Leave out ${it.name}`}
                        onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}
                      >
                        ×
                      </button>
                    )}
                  </figure>
                )
              })}
            </div>
          ) : (
            <div className="gallery-photo">
              {(() => {
                const m = items[0] && made[items[0].key]
                return m && 'url' in m ? <img src={m.url} alt="The photo to submit" /> : <span className="hint-line">{m ? '' : 'Making the photo…'}</span>
              })()}
            </div>
          )}
          {failed.length > 0 && (
            <p className="feedback-error">
              {many
                ? `Could not make ${failed.map((it) => it.name).join(', ')}. ${failed.length === 1 ? 'It is' : 'They are'} left out.`
                : `Could not make the photo: ${(made[failed[0].key] as { error: string }).error}`}
            </p>
          )}
          {done ? (
            <>
              <p>{many ? `Sent ${sentItems.length} photos. Each shows in the gallery once it has been looked at.` : 'Sent. It shows in the gallery once it has been looked at.'}</p>
              <label className="feedback-field">
                <span>{many ? 'To take one down later, keep its link' : 'To take it down later, keep this link'}</span>
                {many ? (
                  <textarea readOnly rows={Math.min(5, sentItems.length)} value={links} onFocus={(e) => e.currentTarget.select()} />
                ) : (
                  <input readOnly value={links} onFocus={(e) => e.currentTarget.select()} />
                )}
              </label>
              <div className="feedback-actions">
                <button
                  onClick={() =>
                    void navigator.clipboard?.writeText(links).then(
                      () => setCopied(true),
                      () => setCopied(false),
                    )
                  }
                >
                  {copied ? 'Copied' : many ? 'Copy links' : 'Copy link'}
                </button>
                <button className="primary" onClick={onClose}>
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="feedback-field">
                <span>Credit</span>
                <input value={details.credit} maxLength={60} placeholder="@instagram or your name" autoComplete="nickname" onChange={(e) => setDetails({ ...details, credit: e.target.value })} />
              </label>
              <label className="check-row">
                <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
                {many ? "I took these photos, and if anyone is in them, they're OK with them being shown" : "I took this photo, and if anyone is in it, they're OK with it being shown"}
              </label>
              {error && <p className="feedback-error">{sentItems.length ? `Sent ${sentItems.length}, then: ${error}` : error}</p>}
              <div className="feedback-actions">
                <button className="link" onClick={() => void openUrl('https://getcopyshop.com/gallery')}>
                  See the gallery
                </button>
                <button className="primary" disabled={!canSend} onClick={() => void send()}>
                  {sending !== null
                    ? many
                      ? `Sending ${sending} of ${toSend.filter(ready).length}…`
                      : 'Sending…'
                    : many
                      ? `Send ${toSend.filter(ready).length} photos`
                      : 'Send'}
                </button>
              </div>
              <p className="hint-line">
                Each photo is looked at first, then may be shown in the gallery on getcopyshop.com and on copyshop's Instagram, credited to you. Its metadata is taken out.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
