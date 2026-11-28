import { afterEach, describe, expect, it, vi } from 'vitest'
import { exampleFromAppLink, fetchExample, listExamples } from './examples'

describe('examples', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads a tutorial link', () => {
    expect(exampleFromAppLink('copyshop://example/glass-sky')).toBe('glass-sky')
    expect(exampleFromAppLink('copyshop://example/Pines/')).toBe('pines')
    expect(exampleFromAppLink('copyshop://example/../x')).toBeNull()
    expect(exampleFromAppLink('copyshop://open#abc')).toBeNull()
  })

  it('lists only well-formed examples, and nothing offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')))
    expect(await listExamples()).toEqual([])
    const good = { id: 'pines', title: 'Pines', uses: ['Curved streaks'], width: 1, height: 1 }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ examples: [good, { id: '../x', title: 'x', uses: [] }, { id: 'y' }] }))))
    expect(await listExamples()).toEqual([good])
  })

  it('refuses an id that could leave the examples folder', async () => {
    await expect(fetchExample('../secret')).rejects.toThrow('No such example')
  })
})
