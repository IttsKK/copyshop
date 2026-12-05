import { describe, expect, it } from 'vitest'
import { DEFAULT_BLEND_PARAMS } from '../engine/types'
import type { OutputSettings } from '../storage/presets'
import type { GrainSource } from '../sources/GrainSource'
import { observe, resetHistory, startHistory, type EditState } from './history'
import { OPENED_EDITED } from './historySteps'

const source = {} as GrainSource
const output = {} as OutputSettings
const edit = (amount: number): EditState => ({ blend: { ...DEFAULT_BLEND_PARAMS, amount }, source, output, look: null, presetId: '' })
const press = { down: false, gesture: 0, clickAt: 0 }
const noop = () => undefined

describe('the edit history', () => {
  it('takes the first change after the app reopens on the last photo as a step', () => {
    const r = startHistory()
    // The app starts on the session's edit; the photo comes in after, with that edit.
    const restored = edit(0.4)
    observe(r, restored, press, noop)
    resetHistory(r, OPENED_EDITED, true)
    observe(r, edit(0.6), press, noop)
    expect(r.past).toHaveLength(1)
    expect(r.past[0].state).toBe(restored)
  })

  it("doesn't take the change that opens another photo as a step", () => {
    const r = startHistory()
    observe(r, edit(0.4), press, noop)
    observe(r, edit(0.5), press, noop)
    expect(r.past).toHaveLength(1)
    resetHistory(r, OPENED_EDITED, false)
    const opened = edit(0.9)
    observe(r, opened, press, noop)
    expect(r.past).toHaveLength(0)
    observe(r, edit(0.7), press, noop)
    expect(r.past).toHaveLength(1)
    expect(r.past[0].state).toBe(opened)
  })
})
