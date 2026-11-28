import { beforeEach, describe, expect, it, vi } from 'vitest'

const meta = new Map<string, unknown>()
vi.mock('../storage/db', () => ({
  get: async (_store: string, id: string) => structuredClone(meta.get(id)),
  put: async (_store: string, rec: { id: string }) => void meta.set(rec.id, structuredClone(rec)),
}))

const { TRIAL_DAYS, accessOf, blocksApp, canEdit, startTrial, takeEndNotice, trialLabel, trialState, trialStartedAt } = await import('./trial')

const DAY = 24 * 60 * 60 * 1000
const start = Date.UTC(2026, 10, 20, 9, 0)

describe('the trial clock', () => {
  it('counts whole days left, today included', () => {
    expect(trialState(start, start)).toEqual({ active: true, daysLeft: 7, endsAt: start + 7 * DAY })
    expect(trialState(start, start + 1).daysLeft).toBe(7)
    expect(trialState(start, start + DAY).daysLeft).toBe(6)
    expect(trialState(start, start + 6.5 * DAY).daysLeft).toBe(1)
    expect(trialState(start, start + 7 * DAY - 1)).toMatchObject({ active: true, daysLeft: 1 })
  })

  it('ends after seven days', () => {
    expect(TRIAL_DAYS).toBe(7)
    expect(trialState(start, start + 7 * DAY)).toMatchObject({ active: false, daysLeft: 0 })
    expect(trialState(start, start + 40 * DAY)).toMatchObject({ active: false, daysLeft: 0 })
  })

  it('never gives more than seven days when the clock is set back', () => {
    expect(trialState(start, start - 30 * DAY)).toMatchObject({ active: true, daysLeft: 7 })
  })

  it('says the days plainly', () => {
    expect(trialLabel(trialState(start, start))).toBe('7 days left in trial')
    expect(trialLabel(trialState(start, start + 6.5 * DAY))).toBe('1 day left in trial')
    expect(trialLabel(trialState(start, start + 8 * DAY))).toBe('Trial ended')
  })
})

describe('what the app lets you do', () => {
  it('goes by the license first, then the trial', () => {
    expect(accessOf('valid', null)).toBe('paid')
    expect(accessOf('valid', start, start + 30 * DAY)).toBe('paid')
    expect(accessOf('checking', start, start)).toBe('checking')
    expect(accessOf('invalid', start, start)).toBe('invalid')
    expect(accessOf('none', null)).toBe('none')
    expect(accessOf('none', start, start + 2 * DAY)).toBe('trial')
    expect(accessOf('none', start, start + 7 * DAY)).toBe('ended')
  })

  it('edits and exports with a license or in the trial only', () => {
    expect(canEdit('paid')).toBe(true)
    expect(canEdit('trial')).toBe(true)
    for (const a of ['ended', 'none', 'invalid', 'checking'] as const) expect(canEdit(a)).toBe(false)
  })

  it('opens the app after the trial: only no trial yet and a broken license ask first', () => {
    expect(blocksApp('ended')).toBe(false)
    expect(blocksApp('trial')).toBe(false)
    expect(blocksApp('paid')).toBe(false)
    expect(blocksApp('none')).toBe(true)
    expect(blocksApp('invalid')).toBe(true)
  })
})

describe('the trial on disk', () => {
  beforeEach(() => meta.clear())

  it('starts once', async () => {
    expect(await trialStartedAt()).toBeNull()
    expect(await startTrial(start)).toBe(start)
    expect(await startTrial(start + 3 * DAY)).toBe(start)
    expect(await trialStartedAt()).toBe(start)
  })

  it('says it has ended once', async () => {
    expect(await takeEndNotice(start)).toBe(false)
    await startTrial(start)
    expect(await takeEndNotice(start + 3 * DAY)).toBe(false)
    expect(await takeEndNotice(start + 8 * DAY)).toBe(true)
    expect(await takeEndNotice(start + 9 * DAY)).toBe(false)
    expect(await trialStartedAt()).toBe(start)
  })
})
