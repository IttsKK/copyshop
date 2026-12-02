import { setBypass, setSmall, setZoom, useBypass, useSmall, useZoom } from './state/view'
import { keyLabel } from './shortcuts'
import { CloseIcon } from './icons'

interface Props {
  /** The snapshot being compared, by name, or null. */
  comparing: string | null
  onStopComparing: () => void
}

/** The bar over the photo: Fit, 100%, the small preview and the original. */
export function ViewBar({ comparing, onStopComparing }: Props) {
  const zoom = useZoom()
  const small = useSmall()
  const bypass = useBypass()

  return (
    <div className="viewbar">
      <div className="segmented">
        <button className={!small && zoom === 'fit' ? 'on' : ''} title={`Fit (${keyLabel('cmd+0')})`} onClick={() => setZoom('fit')}>
          Fit
        </button>
        <button className={!small && zoom === 1 ? 'on' : ''} title={`100% (${keyLabel('cmd+1')}, or Z to switch with Fit)`} onClick={() => setZoom(1)}>
          100%
        </button>
      </div>
      {/* Its room is kept when there's nothing to say, so the buttons after it don't shift while zooming. */}
      <span className="zoom-readout" aria-hidden={small || typeof zoom !== 'number' || zoom === 1}>
        {!small && typeof zoom === 'number' && zoom !== 1 ? `${Math.round(zoom * 100)}%` : ''}
      </span>
      <button
        className={small ? 'on' : ''}
        title="The finished picture small, about the size a photo is seen on a phone, upright or wide: how the grain and texture read at that size"
        onClick={() => setSmall(!small)}
      >
        Small preview
      </button>
      <button
        className={bypass ? 'on' : ''}
        title={`Hold to see the photo without the edit (or hold ${keyLabel('\\')})`}
        onPointerDown={() => setBypass(true)}
        onPointerUp={() => setBypass(false)}
        onPointerLeave={() => setBypass(false)}
      >
        Show original
      </button>
      {comparing && (
        <button className="on" onClick={onStopComparing}>
          Comparing: {comparing} <CloseIcon size={10} />
        </button>
      )}
    </div>
  )
}
