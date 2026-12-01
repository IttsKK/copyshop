import { useEffect, useState, type ComponentProps } from 'react'
import { LicenseReveal } from './LicenseReveal'

/**
 * A license printed over the whole app (LicenseReveal), whatever asked for
 * it: a key activated (the sheet that took it is gone by then), the trial
 * started. `then` runs once it's put away.
 */
type Shown = Omit<ComponentProps<typeof LicenseReveal>, 'onDone'> & { then?: () => void }

const listeners = new Set<(s: Shown) => void>()

export function showLicenseCard(shown: Shown): void {
  if (!listeners.size) return shown.then?.()
  for (const l of listeners) l(shown)
}

/** Where it prints (App mounts it once). */
export function LicenseShowHost() {
  const [shown, setShown] = useState<(Shown & { n: number }) | null>(null)
  useEffect(() => {
    let n = 0
    const l = (s: Shown) => setShown({ ...s, n: ++n })
    listeners.add(l)
    return () => void listeners.delete(l)
  }, [])
  if (!shown) return null
  const { then, n, ...props } = shown
  return (
    <LicenseReveal
      key={n}
      {...props}
      onDone={() => {
        setShown(null)
        then?.()
      }}
    />
  )
}
