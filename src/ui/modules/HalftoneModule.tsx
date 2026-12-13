import { DEFAULT_HALFTONE, RISO_INKS } from '../../engine/extras'
import { AngleDial } from '../AngleDial'
import type { BlendParams, EffectParams } from '../../engine/types'
import { Disclosure, Module, Slider } from '../controls'
import { FACTORY } from '../moduleCatalog'

interface Props {
  blend: BlendParams
  setExtra: <K extends 'lens' | 'prism' | 'double' | 'stamp' | 'mono' | 'halftone'>(key: K, patch: Partial<EffectParams[K]>) => void
}

/**
 * Halftone & riso: the picture printed as a riso, a dot screen or a line
 * screen, in its own colours or in inks picked here. Only what the style
 * and the inks use is shown.
 */
export function HalftoneModule({ blend, setExtra }: Props) {
  const h = blend.effects.halftone
  const own = h.inks === 'own'
  return (
    <Module
      id="halftone"
      title="Halftone & riso"
      summary={[{ dots: 'Dots', lines: 'Lines', riso: 'Riso' }[h.style], !own && (h.style === 'riso' ? 'two inks' : 'one ink')].filter(Boolean).join(', ')}
    >
      <div className="segmented">
        {(
          [
            ['riso', 'Riso', 'A riso print: three inks dot on dot, one drum slightly out of line, the ink uneven'],
            ['dots', 'Dots', 'A newspaper dot screen'],
            ['lines', 'Lines', 'A line screen in rough toner, as a photocopy'],
          ] as const
        ).map(([id, label, hint]) => (
          <button key={id} title={hint} className={h.style === id ? 'on' : ''} onClick={() => setExtra('halftone', { style: id })}>
            {label}
          </button>
        ))}
      </div>
      <div className="segmented">
        {(
          [
            ['own', 'Its colours', "Prints the picture's own colours: the print goes over the edit"],
            ['chosen', h.style === 'riso' ? 'Two inks' : 'One ink', h.style === 'riso' ? 'Prints in two inks you pick, in place of its colours' : 'Prints in one ink you pick, in place of its colours'],
          ] as const
        ).map(([id, label, hint]) => (
          <button
            key={id}
            title={hint}
            className={h.inks === id ? 'on' : ''}
            // Each starts at its own strength: half the printing over its colours, the whole print in inks.
            onClick={() => h.inks !== id && setExtra('halftone', { inks: id, amount: id === 'own' ? DEFAULT_HALFTONE.amount : 1 })}
          >
            {label}
          </button>
        ))}
      </div>
      <Slider
        label="Amount"
        title={own ? 'How much of the printing shows: the screen, the uneven ink, the paper' : 'How much of the picture is the inked print'}
        value={h.amount}
        def={own ? FACTORY.effects.halftone.amount : 1}
        min={0}
        max={1}
        step={0.01}
        onChange={(amount) => setExtra('halftone', { amount })}
      />
      <Slider label={h.style === 'lines' ? 'Line spacing' : 'Dot size'} title="The screen's cell, as a share of the photo's short side" value={h.cell} def={FACTORY.effects.halftone.cell} min={0.002} max={0.03} step={0.0005} format={(v) => `${(v * 100).toFixed(2)}%`} onChange={(cell) => setExtra('halftone', { cell })} />
      {own ? null : h.style === 'riso' ? (
        <div className="field valued">
          <span>Inks</span>
          <div className="recipe-chips">
            {RISO_INKS.map((p) => (
              <button
                key={p.name}
                title={p.name}
                className={`swatch-btn${h.inkA.every((v, i) => Math.abs(v - p.a[i]) < 0.01) && h.inkB.every((v, i) => Math.abs(v - p.b[i]) < 0.01) ? ' on' : ''}`}
                onClick={() => setExtra('halftone', { inkA: p.a, inkB: p.b })}
              >
                <i style={{ background: `linear-gradient(90deg, ${`rgb(${p.a.map((v) => Math.round(v * 255)).join(',')})`} 50%, ${`rgb(${p.b.map((v) => Math.round(v * 255)).join(',')})`} 50%)` }} />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="field valued">
          <span>Ink</span>
          <div className="recipe-chips">
            {RISO_INKS.map((p) => (
              <button
                key={p.name}
                className={`swatch-btn${h.inkA.every((v, i) => Math.abs(v - p.a[i]) < 0.01) ? ' on' : ''}`}
                onClick={() => setExtra('halftone', { inkA: p.a })}
              >
                <i style={{ background: `rgb(${p.a.map((v) => Math.round(v * 255)).join(',')})` }} />
                {p.name.split(' & ')[0]}
              </button>
            ))}
          </div>
        </div>
      )}
      <Disclosure id="halftone-more" title="Fine-tune">
        <AngleDial
          look="axis"
          label="Angle"
          title="The way the screen's rows of dots (or its lines) run"
          value={h.angle}
          def={FACTORY.effects.halftone.angle}
          min={-90}
          max={90}
          zero={0}
          onChange={(angle) => setExtra('halftone', { angle })}
        />
        {h.style === 'riso' && (
          <Slider label="Slip" title={own ? "How far one drum's ink misses the others: thin colour fringes along edges" : 'How far the second ink misses the first'} value={h.slip} def={FACTORY.effects.halftone.slip} min={0} max={0.012} step={0.0002} format={(v) => `${(v * 100).toFixed(2)}%`} onChange={(slip) => setExtra('halftone', { slip })} />
        )}
        <div className="field valued">
          <span>Paper</span>
          <div className="recipe-chips">
            {(
              [
                ['White', [0.97, 0.97, 0.96]],
                ['Cream', [0.96, 0.94, 0.88]],
                ['Newsprint', [0.88, 0.86, 0.8]],
                ['Kraft', [0.78, 0.66, 0.5]],
              ] as const
            ).map(([name, c]) => (
              <button
                key={name}
                className={`swatch-btn${h.paper.every((v, i) => Math.abs(v - c[i]) < 0.01) ? ' on' : ''}`}
                onClick={() => setExtra('halftone', { paper: [...c] as [number, number, number] })}
              >
                <i style={{ background: `rgb(${c.map((v) => Math.round(v * 255)).join(',')})` }} />
                {name}
              </button>
            ))}
          </div>
        </div>
      </Disclosure>
    </Module>
  )
}
