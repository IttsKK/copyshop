/** An element's controls out of reach (and out of the tab order) while editing waits for a license. */
export const inertIf = (on: boolean) => (on ? ({ inert: '' } as object) : {})

/** Over a panel whose controls wait for a license: the one way on. */
export function LockedBar({ onBuy }: { onBuy: () => void }) {
  return (
    <button className="locked-bar" title="The trial has ended. Your photos and edits are kept; editing and exporting need a license" onClick={onBuy}>
      <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden>
        <rect x="4.5" y="9" width="11" height="8" rx="1.5" />
        <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
      </svg>
      Buy to keep editing
    </button>
  )
}
