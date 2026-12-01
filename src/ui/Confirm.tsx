import { useEffect, useRef, useState } from 'react'

/**
 * The app's own yes/no question, never the system's (platform/native.ts
 * confirmWith asks through it): the question, what it means under it, and
 * its two buttons, the answer named for what it does.
 */
type Asked = { message: string; labels?: { ok: string; cancel: string }; answer: (yes: boolean) => void }

const listeners = new Set<(a: Asked) => void>()

export function askInApp(message: string, labels?: { ok: string; cancel: string }): Promise<boolean> {
  return new Promise((answer) => {
    const a = { message, labels, answer }
    if (!listeners.size) return answer(false)
    for (const l of listeners) l(a)
  })
}

/** "Remove the license from this Mac? copyshop will ask for a key again." → its question, the rest, and the word the yes says. */
function parts(message: string) {
  const q = message.indexOf('?')
  const question = q >= 0 ? message.slice(0, q + 1) : message
  const rest = q >= 0 ? message.slice(q + 1).trim() : ''
  const verb = /^(Remove|Delete|Clear|Stop|Replace|Apply|Put|Use)\b/.exec(question)?.[1]
  return { question, rest, ok: verb ?? 'OK', danger: !!verb && /^(Remove|Delete|Clear|Stop)$/.test(verb) }
}

/** Where the questions show (App mounts it once). */
export function ConfirmHost() {
  const [queue, setQueue] = useState<Asked[]>([])
  useEffect(() => {
    const l = (a: Asked) => setQueue((q) => [...q, a])
    listeners.add(l)
    return () => void listeners.delete(l)
  }, [])
  const now = queue[0]
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (now) ok.current?.focus()
  }, [now])
  // Escape is No, before anything under it hears the key (Settings would close).
  useEffect(() => {
    if (!now) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      now.answer(false)
      setQueue((q) => q.slice(1))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [now])
  if (!now) return null
  const { question, rest, ok: okWord, danger } = parts(now.message)
  const done = (yes: boolean) => {
    now.answer(yes)
    setQueue((q) => q.slice(1))
  }
  return (
    <div
      className="overlay confirm-overlay"
      onClick={() => done(false)}
    >
      <div className="overlay-card confirm-card" role="alertdialog" aria-modal="true" aria-label={question} onClick={(e) => e.stopPropagation()}>
        <h2>{question}</h2>
        {rest && <p>{rest}</p>}
        <div className="confirm-buttons">
          <button onClick={() => done(false)}>{now.labels?.cancel ?? 'Cancel'}</button>
          <button ref={ok} className={danger ? 'danger' : 'primary'} onClick={() => done(true)}>
            {now.labels?.ok ?? okWord}
          </button>
        </div>
      </div>
    </div>
  )
}
