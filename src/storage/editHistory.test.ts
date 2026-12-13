import { beforeEach, describe, expect, it, vi } from 'vitest'

// The app's storage, in memory: `${store}/${id}`.
const disk = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./db', () => ({
  EDIT_STORE: 'edits',
  HISTORY_STORE: 'history',
  get: async (store: string, id: string) => disk.get(`${store}/${id}`),
  getAll: async () => [],
  put: async (store: string, value: { id: string }) => void disk.set(`${store}/${value.id}`, JSON.parse(JSON.stringify(value))),
  remove: async (store: string, id: string) => void disk.delete(`${store}/${id}`),
}))

import { DEFAULT_BLEND_PARAMS, STREAK_DEFAULTS, type BlendParams } from '../engine/types'
import type { GrainSource } from '../sources/GrainSource'
import { attachHistory, keepHistory, observe, resetHistory, startHistory, WHOLE_STEP, type EditState, type HistoryRecord, type HistoryStore } from '../ui/history'
import { historyView, OLDEST, OPENED_EDITED, travel } from '../ui/historySteps'
import { NONE_LOOK } from '../ui/looks'
import { applyOps, editOps, storedOps, storeState } from './editDiff'
import {
  capHistory,
  HISTORY_STEPS,
  keptOf,
  loadHistory,
  noteOutsideChange,
  packHistory,
  saveHistory,
  setOpenHistory,
  stateFingerprint,
  type SavedHistory,
} from './editHistory'
import { removeEdit } from './photoEdits'
import { DEFAULT_OUTPUT, PRESET_SCHEMA_VERSION, parsePreset, presetToJson } from './presets'

const grain = NONE_LOOK.doc.grainSource
const source = { serialize: () => grain } as unknown as GrainSource
const state = (blend: BlendParams): EditState => ({ blend, source, output: DEFAULT_OUTPUT, look: null, presetId: '' })
const press = { down: false, gesture: 0, clickAt: 0 }
const noop = () => undefined
/** The list as the History panel reads it. */
const viewOf = (r: HistoryRecord) => historyView(r.past, r.future, r.openedAt, r.trimmed, r.opened, r.opens)
const SHA = 'a'.repeat(64)

const streak = (seed: number) => ({
  ...STREAK_DEFAULTS,
  outline: [
    { x: 0.2, y: 0.2 },
    { x: 0.6, y: 0.2 },
    { x: 0.6, y: 0.6 },
  ],
  angle: 0,
  band: 0.02,
  seed,
  mode: 'fill' as const,
})
const withAmount = (s: EditState, amount: number) => state({ ...s.blend, amount })
const withStreaks = (s: EditState, shapes: ReturnType<typeof streak>[]) =>
  state({ ...s.blend, effects: { ...s.blend.effects, streaks: { ...s.blend.effects.streaks, enabled: true, shapes } } })

/** The edit as its saved record reads back when the photo opens again (saveEdit, then loadEdit). */
const reopened = (s: EditState): EditState => {
  const doc = parsePreset(JSON.parse(presetToJson({ schemaVersion: PRESET_SCHEMA_VERSION, name: 'photo.jpg', grainSource: grain, blend: s.blend, output: DEFAULT_OUTPUT })))
  return state(doc.blend)
}
const record = (s: EditState) => ({ id: SHA, doc: JSON.parse(presetToJson({ schemaVersion: PRESET_SCHEMA_VERSION, name: 'photo.jpg', grainSource: grain, blend: s.blend, output: DEFAULT_OUTPUT })), lookId: null, presetId: '' })

/** A store kept in a map, as History is kept on disk. */
function memoryStore(): HistoryStore & { kept: Map<string, SavedHistory> } {
  const kept = new Map<string, SavedHistory>()
  return {
    kept,
    load: async (sha) => (kept.has(sha) ? JSON.parse(JSON.stringify(kept.get(sha))) : null),
    save: async (saved) => void kept.set(saved.id, JSON.parse(JSON.stringify(saved))),
    remove: async (sha) => void kept.delete(sha),
  }
}

/** A step, named, as the app takes one. */
const step = (r: HistoryRecord, to: EditState, name: string) => {
  r.hint = `${WHOLE_STEP}${name}`
  observe(r, to, press, noop)
}

/** A photo opened with its saved edit and History (App's restoreEdit). */
async function reopen(store: HistoryStore, edit: EditState): Promise<HistoryRecord> {
  const r = startHistory()
  resetHistory(r, OPENED_EDITED, false)
  const settled = attachHistory(r, SHA, true, store, noop)
  // The edit comes in on the next render.
  observe(r, reopened(edit), press, noop)
  await settled
  return r
}

/** One session: open on `s0`, take the steps, and keep the History as the edit is saved. */
async function session(store: HistoryStore) {
  const s0 = state(DEFAULT_BLEND_PARAMS)
  const s1 = withAmount(s0, 0.7)
  const s2 = withStreaks(s1, [streak(1)])
  const s3 = withStreaks(s2, [streak(1), streak(2)])
  const s4 = withStreaks(s3, [streak(2)])
  const r = startHistory()
  resetHistory(r, OPENED_EDITED, false)
  await attachHistory(r, SHA, false, store, noop)
  observe(r, s0, press, noop)
  step(r, s1, 'a stronger grain')
  step(r, s2, 'adding a streak')
  step(r, s3, 'adding a streak')
  step(r, s4, 'removing a streak')
  await keepHistory(r, store)
  // Another photo opened in the editor.
  setOpenHistory(null)
  return { r, states: [s0, s1, s2, s3, s4] }
}

beforeEach(() => {
  disk.clear()
  setOpenHistory(null)
})

describe('an edit’s changes as paths', () => {
  it('take one edit to the other and back, streaks added and removed', () => {
    const a = withAmount(state(DEFAULT_BLEND_PARAMS), 0.3)
    const b = withStreaks(withAmount(a, 0.8), [streak(1), streak(2)])
    const c = withStreaks(b, [streak(2)])
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      expect(applyOps(storeState(from), editOps(from, to))).toEqual(storeState(to))
      expect(applyOps(storeState(from), storedOps(storeState(from), storeState(to)))).toEqual(storeState(to))
    }
  })

  it('are small for a slider and nothing for no change', () => {
    const a = state(DEFAULT_BLEND_PARAMS)
    expect(editOps(a, withAmount(a, 0.9))).toEqual([[['blend', 'amount'], 0.9]])
    expect(editOps(a, a)).toEqual([])
  })

  it('take a setting away where it was taken away', () => {
    const a = state({ ...DEFAULT_BLEND_PARAMS, photoSeed: 4 })
    const b = state({ ...DEFAULT_BLEND_PARAMS })
    delete (b.blend as Partial<BlendParams>).photoSeed
    const back = applyOps(storeState(a), editOps(a, b))
    expect('photoSeed' in back.blend).toBe(false)
  })
})

describe('an edit’s fingerprint', () => {
  it('is the same for the edit in the app and as it opens again', () => {
    const s = withStreaks(withAmount(state(DEFAULT_BLEND_PARAMS), 0.55), [streak(3)])
    expect(stateFingerprint(s)).not.toBe('')
    expect(stateFingerprint(reopened(s))).toBe(stateFingerprint(s))
  })

  it('differs for another edit', () => {
    const s = state(DEFAULT_BLEND_PARAMS)
    expect(stateFingerprint(withAmount(s, 0.2))).not.toBe(stateFingerprint(withAmount(s, 0.21)))
  })
})

describe('the History kept with a photo', () => {
  it('comes back when the photo opens again, and goes back across times it was open', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    expect(store.kept.get(SHA)?.rows).toHaveLength(4)

    const r = await reopen(store, states[4])
    expect(r.past.map((e) => e.title)).toEqual(['Stronger grain added', 'A streak added', 'A streak added', 'A streak removed'])
    expect(r.future).toHaveLength(0)
    expect(viewOf(r).steps).toHaveLength(5)
    expect(viewOf(r).opens).toEqual([{ row: 4, at: expect.any(Number) }])
    // Before the streak was removed: both are there again.
    const back = travel(r.past, r.future, r.last!, 3)!
    expect(back.state.blend.effects.streaks.shapes.map((s) => s.seed)).toEqual([1, 2])
    expect(back.state.blend.amount).toBe(0.7)
    // As first opened.
    const first = travel(r.past, r.future, r.last!, 0)!
    expect(first.state.blend.amount).toBe(DEFAULT_BLEND_PARAMS.amount)
    expect(first.state.blend.effects.streaks.shapes).toEqual([])
  })

  it('keeps steps undone, to redo after a restart', async () => {
    const store = memoryStore()
    const { r, states } = await session(store)
    const went = travel(r.past, r.future, r.last!, 2)!
    r.past = went.past
    r.future = went.future
    r.restoring = went.state
    await keepHistory(r, store)
    expect(store.kept.get(SHA)?.current).toBe(2)

    const again = await reopen(store, states[2])
    expect(again.past).toHaveLength(2)
    expect(again.future).toHaveLength(2)
    const redo = travel(again.past, again.future, again.last!, 4)!
    expect(redo.state.blend.effects.streaks.shapes.map((s) => s.seed)).toEqual([2])
  })

  it('keeps where an earlier time began among steps undone, until a new step', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    const r = await reopen(store, states[4])
    const went = travel(r.past, r.future, r.last!, 2)!
    r.past = went.past
    r.future = went.future
    r.restoring = went.state
    await keepHistory(r, store)
    const again = await reopen(store, states[2])
    expect(viewOf(again).opens.map((m) => m.row)).toEqual([2, 4])
    step(again, withAmount(again.last!, 0.15), 'a weaker grain')
    expect(again.future).toHaveLength(0)
    expect(viewOf(again).opens.map((m) => m.row)).toEqual([2])
  })

  it('carries on: a step taken after opening again is kept after the earlier ones, with where this time began', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    const r = await reopen(store, states[4])
    step(r, withAmount(r.last!, 0.2), 'a weaker grain')
    await keepHistory(r, store)
    const kept = store.kept.get(SHA)!
    expect(kept.rows).toHaveLength(5)
    expect(kept.opens.map((m) => m.row)).toEqual([4])
    const third = await reopen(store, withAmount(states[4], 0.2))
    expect(third.past).toHaveLength(5)
    expect(viewOf(third).opens.map((m) => m.row)).toEqual([4, 5])
  })

  it('is let go when the photo opens with an edit it was not kept with', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    const r = await reopen(store, withAmount(states[4], 0.33))
    expect(r.past).toHaveLength(0)
    expect(viewOf(r).steps).toHaveLength(1)
    expect(store.kept.has(SHA)).toBe(false)
  })

  it('is let go when the photo opens with no saved edit', async () => {
    const store = memoryStore()
    await session(store)
    const r = startHistory()
    resetHistory(r, OPENED_EDITED, false)
    await attachHistory(r, SHA, false, store, noop)
    expect(store.kept.has(SHA)).toBe(false)
  })
})

describe('the caps', () => {
  /** A setting holding `text`: a stand-in for a mask's raster, the big part of an edit. */
  const withText = (s: EditState, text: string) => state({ ...s.blend, effects: { ...s.blend.effects, stamp: { ...s.blend.effects.stamp, text } } as typeof s.blend.effects })
  /** A History of `n` steps, each `size` characters of change. */
  function long(n: number, size = 0) {
    const r = startHistory()
    resetHistory(r, OPENED_EDITED, false)
    r.sha = SHA
    let s = state(DEFAULT_BLEND_PARAMS)
    observe(r, s, press, noop)
    for (let i = 1; i <= n; i++) {
      const next = size ? withText(s, `${i}`.padEnd(size, 'x')) : withAmount(s, i / 1000)
      step(r, next, `step ${i}`)
      s = next
    }
    return r
  }

  it(`keeps the last ${HISTORY_STEPS} steps, the older ones in the oldest row`, async () => {
    const r = long(150)
    const kept = packHistory(SHA, { ...r, last: r.last! })!
    expect(kept.rows).toHaveLength(HISTORY_STEPS)
    expect(kept.current).toBe(HISTORY_STEPS)
    expect(kept.trimmed).toBe(true)
    expect(kept.first.title).toBe(OLDEST)
    expect(kept.rows[0].title).toBe('Step 51')

    const store = memoryStore()
    await store.save(kept)
    const again = await reopen(store, r.last!)
    expect(again.past).toHaveLength(HISTORY_STEPS)
    expect(viewOf(again).steps[0].title).toBe(OLDEST)
    // The oldest row is the edit as it was after step 50.
    expect(travel(again.past, again.future, again.last!, 0)!.state.blend.amount).toBe(0.05)
  })

  it('keeps about a megabyte of changes', () => {
    const r = long(12, 200_000)
    const kept = packHistory(SHA, { ...r, last: r.last! })!
    expect(kept.rows.length).toBeLessThan(12)
    expect(kept.rows.length).toBeGreaterThan(1)
    expect(JSON.stringify(kept).length).toBeLessThan(1_100_000)
    expect(kept.rows[kept.rows.length - 1].title).toBe('Step 12')
  })

  it('drops steps undone from the newest end once only they are left', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ title: `${i}`, label: '', at: i, named: true, ops: [] }))
    const saved: SavedHistory = { id: SHA, v: 1, fp: 'x', current: 2, first: { title: 'Opened', at: 0 }, trimmed: false, opens: [], rows, savedAt: 0 }
    const capped = capHistory(saved, 4)!
    expect(capped.rows.map((r) => r.title)).toEqual(['2', '3', '4', '5'])
    expect(capped.current).toBe(0)
  })

  it('takes away what was kept when not one step fits', async () => {
    const store = memoryStore()
    // Each row keeps what its step changed back from: the second step takes away 1.2 MB of text.
    const r = long(1, 1_200_000)
    step(r, withText(r.last!, ''), 'a small one')
    await store.save({ id: SHA } as SavedHistory)
    await keepHistory(r, store)
    expect(store.kept.has(SHA)).toBe(false)
  })
})

describe('a change made while the photo is not open', () => {
  it('is a step on top of its History, going back to the edit before it', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    await saveHistory(store.kept.get(SHA)!)
    const after = withAmount(states[4], 0.12)
    await noteOutsideChange(SHA, keptOf(record(states[4])), keptOf(record(after)), 'the Tide recipe')
    const kept = (await loadHistory(SHA))!
    expect(kept.rows.map((r) => r.title).slice(-1)).toEqual(['Recipe: Tide'])

    const disked: HistoryStore = { load: loadHistory, save: saveHistory, remove: async () => undefined }
    const r = await reopen(disked, after)
    expect(r.past).toHaveLength(5)
    expect(travel(r.past, r.future, r.last!, 4)!.state.blend.amount).toBe(0.7)
  })

  it('lets the History go when it was kept for another edit', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    await saveHistory(store.kept.get(SHA)!)
    await noteOutsideChange(SHA, keptOf(record(states[3])), keptOf(record(states[0])), 'the Tide recipe')
    expect(await loadHistory(SHA)).toBeNull()
  })

  it('is left to the editor when the photo is open there', async () => {
    const store = memoryStore()
    const { states } = await session(store)
    await saveHistory(store.kept.get(SHA)!)
    setOpenHistory(SHA)
    await noteOutsideChange(SHA, keptOf(record(states[4])), keptOf(record(states[0])), 'the Tide recipe')
    expect((await loadHistory(SHA))!.rows).toHaveLength(4)
  })

  it('goes with the edit when the edit is taken away', async () => {
    const store = memoryStore()
    await session(store)
    await saveHistory(store.kept.get(SHA)!)
    await removeEdit(SHA)
    expect(await loadHistory(SHA)).toBeNull()
  })
})
