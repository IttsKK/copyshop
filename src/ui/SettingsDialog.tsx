import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CloseIcon } from './icons'

export interface SettingsTab {
  id: string
  label: string
  icon: ReactNode
  content: ReactNode
}

const LAST_TAB = 'copyshop.settings.tab'
const lastTab = () => {
  try {
    return localStorage.getItem(LAST_TAB)
  } catch {
    return null
  }
}

/**
 * The app's settings (Cmd+,): things set once, not part of an edit. A
 * window of its own, as a Mac app's: its tabs down the side, one page at a
 * time, opened on the one left last.
 */
export function SettingsDialog({ tabs, onClose }: { tabs: SettingsTab[]; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  const [id, setId] = useState(() => {
    const had = lastTab()
    return tabs.some((t) => t.id === had) ? had! : tabs[0].id
  })
  const tab = tabs.find((t) => t.id === id) ?? tabs[0]
  useEffect(() => card.current?.focus(), [])
  const go = (next: string) => {
    setId(next)
    try {
      localStorage.setItem(LAST_TAB, next)
    } catch {
      /* it opens on the first next time */
    }
  }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay-card settings-card settings-window" role="dialog" aria-label="Settings" tabIndex={-1} ref={card} onClick={(e) => e.stopPropagation()}>
        <nav
          className="settings-side"
          role="tablist"
          aria-orientation="vertical"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            const i = tabs.findIndex((t) => t.id === tab.id)
            const next = tabs[(i + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length]
            go(next.id)
            card.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus()
          }}
        >
          <h2>Settings</h2>
          {tabs.map((t) => (
            <button key={t.id} data-tab={t.id} role="tab" aria-selected={t.id === tab.id} tabIndex={t.id === tab.id ? 0 : -1} className={`settings-tab${t.id === tab.id ? ' on' : ''}`} onClick={() => go(t.id)}>
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-main">
          <header className="settings-main-head">
            <h3>{tab.label}</h3>
            <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </header>
          <div className="settings-body" role="tabpanel" key={tab.id}>
            {tab.content}
          </div>
        </div>
      </div>
    </div>
  )
}
