import { useEffect, useState, type ReactNode } from 'react'
import { exampleThumb, listExamples, type Example } from '../storage/examples'
import { CloseIcon } from './icons'

/** The examples there are: null while they're asked for, empty when the site can't be reached. */
export function useExamples(): Example[] | null {
  const [examples, setExamples] = useState<Example[] | null>(null)
  useEffect(() => {
    let live = true
    void listExamples().then((x) => live && setExamples(x))
    return () => {
      live = false
    }
  }, [])
  return examples
}

interface Props {
  onOpen: (e: Example) => void
  onClose: () => void
}

/**
 * Help › Examples: photos posted from copyshop, each opened as the original
 * with its edit as it was posted, to see how it was made (storage/examples.ts).
 */
export function ExamplesDialog({ onOpen, onClose }: Props) {
  const examples = useExamples()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay-card examples-card" role="dialog" aria-label="Examples" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Examples</h2>
          <span className="muted examples-sub">Posted photos with their original edits</span>
          <button className="icon" title="Close (Esc)" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {examples === null ? (
          <p className="muted examples-note">Getting the examples…</p>
        ) : !examples.length ? (
          <p className="muted examples-note">The examples couldn’t be reached. Check your connection.</p>
        ) : (
          // The first one large where that fills every row (rows fill their width): 7, 12, 17… in five columns.
          <div className={`examples-grid${examples.length >= 7 && (examples.length - 7) % 5 === 0 ? ' featured' : ''}`}>
            {examples.map((e) => (
              <button key={e.id} className="example-card" title={`Open ${e.title} with its edit`} onClick={() => onOpen(e)}>
                <img src={exampleThumb(e.id)} alt="" loading="lazy" draggable={false} />
                <span className="example-title">{e.title}</span>
                <span className="example-uses">{e.uses.slice(0, 3).join(' · ')}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** The empty canvas's row of examples: finished photos to open. `fallback` when they can't be reached. */
export function ExampleRow({ onOpen, onMore, fallback = null }: { onOpen: (e: Example) => void; onMore: () => void; fallback?: ReactNode }) {
  const examples = useExamples()
  if (examples === null) return null
  if (!examples.length) return <>{fallback}</>
  return (
    <div className="example-row">
      <span className="example-row-label">Or open an example</span>
      <div className="example-row-items">
        {examples.slice(0, examples.length > 8 ? 7 : 8).map((e) => (
          <button key={e.id} className="example-thumb" title={`${e.title}: ${e.uses.slice(0, 3).join(', ')}`} onClick={() => onOpen(e)}>
            <img src={exampleThumb(e.id)} alt={e.title} draggable={false} />
          </button>
        ))}
        {examples.length > 8 && (
          <button className="example-thumb example-more" title="Every example" onClick={onMore}>
            +{examples.length - 7}
          </button>
        )}
      </div>
    </div>
  )
}
