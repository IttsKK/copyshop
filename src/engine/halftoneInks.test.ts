import { describe, expect, it } from 'vitest'
import { DEFAULT_HALFTONE, OLD_DEFAULT_HALFTONE, parseHalftone } from './extras'
import { DEFAULT_BLEND_PARAMS } from './types'
import { PART_BUILTINS } from '../storage/partBuiltins'
import { LOOKS } from '../ui/looks'
import { startModule } from '../ui/moduleCatalog'
import { moduleSummary } from '../ui/moduleSummary'

/** The two-ink riso as the Riso recipe saved it before own colours (Dec 2026). */
const OLD_RISO = {
  enabled: true,
  style: 'riso',
  amount: 1,
  cell: 0.007,
  angle: 45,
  inkA: [0.0, 0.47, 0.58],
  inkB: [1, 0.36, 0.55],
  slip: 0.004,
  paper: [0.96, 0.94, 0.88],
}

describe('halftone inks', () => {
  it('reads an edit saved before own colours in its chosen inks, every setting as it was', () => {
    expect(parseHalftone(OLD_RISO)).toEqual({ ...OLD_RISO, inks: 'chosen' })
  })

  it('fills what an old edit leaves out with the old defaults, not the new ones', () => {
    const h = parseHalftone({ enabled: true, style: 'lines' })
    expect(h).toEqual({ ...OLD_DEFAULT_HALFTONE, enabled: true, style: 'lines', inks: 'chosen' })
    expect(h.amount).toBe(1)
  })

  it('keeps an old one switched off but set up in its chosen inks', () => {
    const h = parseHalftone({ ...OLD_RISO, enabled: false })
    expect(h.inks).toBe('chosen')
    expect(h.inkA).toEqual(OLD_RISO.inkA)
  })

  it('starts one never set up (switched off, at the old defaults) as a new one', () => {
    const { inks: _inks, ...oldStored } = OLD_DEFAULT_HALFTONE
    expect(parseHalftone(oldStored)).toEqual(DEFAULT_HALFTONE)
    expect(parseHalftone(undefined)).toEqual(DEFAULT_HALFTONE)
    expect(parseHalftone({})).toEqual(DEFAULT_HALFTONE)
  })

  it('new settings default to riso in its own colours at half, and keep what they say', () => {
    expect(DEFAULT_HALFTONE).toMatchObject({ style: 'riso', inks: 'own', amount: 0.5 })
    expect(parseHalftone({ ...DEFAULT_HALFTONE, enabled: true }).inks).toBe('own')
    expect(parseHalftone({ ...OLD_RISO, inks: 'chosen' }).inks).toBe('chosen')
    expect(parseHalftone({ ...DEFAULT_HALFTONE, inks: 'purple' }).inks).toBe('own')
  })

  it('switched on from new, starts at its own colours; an old one switched off keeps its inks at full', () => {
    const fresh = startModule('halftone', DEFAULT_BLEND_PARAMS).effects.halftone
    expect(fresh).toMatchObject({ enabled: true, inks: 'own', amount: 0.5 })
    const old = { ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, halftone: { ...parseHalftone({ ...OLD_RISO, enabled: false }), amount: 0 } } }
    expect(startModule('halftone', old).effects.halftone).toMatchObject({ inks: 'chosen', amount: 1 })
  })

  it('the Riso and Photocopy recipes print in the photo’s own colours, partly', () => {
    for (const id of ['riso', 'copy']) {
      const h = LOOKS.find((l) => l.id === id)!.doc.blend.effects.halftone
      expect(h.enabled, id).toBe(true)
      expect(h.inks, id).toBe('own')
      expect(h.amount, id).toBeLessThan(1)
    }
  })

  it('ships one two-ink riso among presets in their own colours', () => {
    const list = PART_BUILTINS.halftone.map((b) => b.data.blend.effects!.halftone!)
    expect(list.filter((h) => h.inks === 'chosen')).toHaveLength(1)
    expect(list.filter((h) => h.inks === 'own').length).toBe(list.length - 1)
  })

  it('says when it prints in chosen inks', () => {
    const fx = (h: object) => ({ ...DEFAULT_BLEND_PARAMS, effects: { ...DEFAULT_BLEND_PARAMS.effects, halftone: { ...DEFAULT_HALFTONE, enabled: true, ...h } } })
    expect(moduleSummary('halftone', fx({}))).toBe('Riso · 50%')
    expect(moduleSummary('halftone', fx({ inks: 'chosen', amount: 1 }))).toBe('Riso · Two inks · 100%')
    expect(moduleSummary('halftone', fx({ style: 'lines', inks: 'chosen', amount: 1 }))).toBe('Lines · One ink · 100%')
  })
})
