import { useEffect, useRef, useState } from 'react'
import { ModuleGlyph } from './ModuleGlyph'
import { PreciseDownloadButton } from './PreciseSettings'
import { CATEGORY_BY_ID, MODULE_BY_ID } from './moduleCatalog'
import { KIND_ORDER, RELEASES, type ChangeKind, type NewThing, type Release, useIsNew, whereIs } from './whatsNew'
import type { StackModuleId } from './moduleCatalog'
import { BackIcon, CloseIcon, FixedIcon, ImprovedIcon, NewIcon } from './icons'

interface Props {
  /** What's new (the releases given, cut short) or the changelog (every release, in full). */
  view: 'new' | 'all'
  /** What's new's releases: since the version updated from; missing, this version's. */
  releases?: Release[]
  onClose: () => void
  /** A new module shown where it lives in the panel, open. */
  onShowModule: (id: string) => void
}

/** Each kind's mark and its name on the tag. */
const KINDS: Record<ChangeKind, { label: string; Icon: () => React.JSX.Element }> = {
  new: { label: 'New', Icon: NewIcon },
  improved: { label: 'Improved', Icon: ImprovedIcon },
  fixed: { label: 'Fixed', Icon: FixedIcon },
}

/** A release's things in the order they're listed: new (modules first), then improved, then fixed. */
const inOrder = (things: NewThing[]) =>
  KIND_ORDER.flatMap((k) => things.filter((t) => t.kind === k).sort((a, b) => Number(!!b.module) - Number(!!a.module)))

const when = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

/** What's new shows this many things before See more. */
export const WHATS_NEW_CUT = 6

/**
 * What's new: the releases since the update, newest first, cut after
 * WHATS_NEW_CUT things with See more for the rest; Changelog: every release,
 * in full. Each thing is marked new, improved or fixed (whatsNew.ts). A
 * module is named and pictured as the panel has it, with where it is and
 * Show me; anything else, with where it is found.
 */
export function WhatsNewDialog({ view: opened, releases, onClose, onShowModule }: Props) {
  const card = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [view, setView] = useState(opened)
  const [more, setMore] = useState(false)
  useEffect(() => card.current?.focus(), [])
  useEffect(() => body.current?.scrollTo({ top: 0 }), [view])
  const all = view === 'all'
  const shown = all ? RELEASES : releases?.length ? releases : RELEASES.slice(0, 1)
  // Cut across releases: the newest release's things first, then the next one's.
  let left = all || more ? Infinity : WHATS_NEW_CUT
  const lists = shown.map((r) => {
    const things = inOrder(r.things)
    const kept = things.slice(0, Math.max(0, left))
    left -= kept.length
    return { r, things: kept }
  })
  const hidden = shown.reduce((n, r) => n + r.things.length, 0) - lists.reduce((n, l) => n + l.things.length, 0)
  const title = all ? 'Changelog' : 'What’s new'
  return (
    <div className="overlay" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className={`overlay-card settings-card whats-new${all ? ' is-changelog' : ''}`} role="dialog" aria-label={title} tabIndex={-1} ref={card} onClick={(e) => e.stopPropagation()}>
        <header>
          {all && opened === 'new' && (
            <button className="icon" title="Back to What’s new" aria-label="Back" onClick={() => setView('new')}>
              <BackIcon />
            </button>
          )}
          <h2>{title}</h2>
          <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="settings-body" ref={body}>
          {lists
            .filter((l) => l.things.length > 0)
            .map(({ r, things }) => (
              <section key={r.version} className="whats-new-release">
                <h3>
                  copyshop {r.version} <small>{when(r.date)}</small>
                </h3>
                <ul>
                  {things.map((t, i) => (
                    <Thing key={i} t={t} onShowModule={onShowModule} onClose={onClose} />
                  ))}
                </ul>
              </section>
            ))}
        </div>
        {!all && (
          <footer className="whats-new-foot">
            {hidden > 0 && (
              <button title="The rest of the changes, here" onClick={() => setMore(true)}>
                See more ({hidden})
              </button>
            )}
            <button title="Every version’s changes, newest first" onClick={() => setView('all')}>
              Changelog
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}

/** One change: its mark, name and kind, the line, and where it is. */
function Thing({ t, onShowModule, onClose }: { t: NewThing; onShowModule: (id: string) => void; onClose: () => void }) {
  const def = t.module ? MODULE_BY_ID[t.module] : undefined
  const kind = KINDS[t.kind]
  return (
    <li className={`whats-new-thing kind-${t.kind}`}>
      <span className="whats-new-mark">{def ? <ModuleGlyph id={def.id} tint={CATEGORY_BY_ID[def.category].tint} size={16} /> : <kind.Icon />}</span>
      <div>
        <b>
          {def ? def.title : t.title}
          <span className="whats-new-kind">{def && t.kind === 'new' ? 'New module' : kind.label}</span>
        </b>
        <p>{t.line}</p>
        {(def || t.where) && (
          <p className="whats-new-where">
            {def ? whereIs(def.id) : t.where}
            {def && (
              <button
                className="link"
                title={`Show ${def.title} in the panel, open`}
                onClick={() => {
                  onShowModule(def.id)
                  onClose()
                }}
              >
                Show me
              </button>
            )}
          </p>
        )}
        {t.download === 'precise' && (
          <p className="whats-new-where">
            <PreciseDownloadButton />
          </p>
        )}
      </div>
    </li>
  )
}

/**
 * A module's New tag, while it is new in this version and not yet opened
 * (whatsNew.ts). `dot`: a dot alone, where its name has no room to spare (a
 * module's header).
 */
export function NewTag({ id, dot = false }: { id: StackModuleId; dot?: boolean }) {
  if (!useIsNew(id)) return null
  const title = "New in this version: it goes once you've opened it"
  return dot ? <span className="new-dot" title={title} aria-label="New" /> : <span className="new-tag" title={title}>New</span>
}
