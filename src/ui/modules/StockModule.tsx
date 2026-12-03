import { stockById, STOCKS } from '../../engine/stocks'
import type { StockParams } from '../../engine/types'
import { Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'

interface Props {
  stock: StockParams
  setStock: (patch: Partial<StockParams>) => void
}

/** Film stock: a real film's colour response, laid over the photo before the rest of the grade. */
export function StockModule({ stock, setStock }: Props) {
  const none = stock.id === 'none'
  return (
    <Module id="stock" title="Film stock" summary={none ? undefined : stockById(stock.id).label}>
      <div className="chips">
        {STOCKS.map((s) => (
          <button key={s.id} className={stock.id === s.id ? 'on' : ''} title={s.hint} onClick={() => setStock({ id: s.id })}>
            {s.label}
          </button>
        ))}
      </div>
      <Slider
        idle={none && 'Natural has no stock to strengthen: pick another'}
        label="Strength"
        title="How much of the stock's colour"
        value={stock.strength}
        def={FACTORY.effects.stock.strength}
        min={0}
        max={1.5}
        step={0.01}
        onChange={(strength) => setStock({ strength })}
      />
      <Slider
        idle={none && 'Natural has no stock: pick another'}
        label="Keep tones"
        title="100 keeps your photo's brightness everywhere and takes only the stock's colour"
        value={stock.keepTone}
        def={FACTORY.effects.stock.keepTone}
        min={0}
        max={1}
        step={0.01}
        onChange={(keepTone) => setStock({ keepTone })}
      />
    </Module>
  )
}
