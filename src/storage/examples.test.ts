import { describe, expect, it } from 'vitest'
import { exampleFromAppLink, fetchExample } from './examples'

describe('examples', () => {
  it('reads a tutorial link', () => {
    expect(exampleFromAppLink('copyshop://example/glass-sky')).toBe('glass-sky')
    expect(exampleFromAppLink('copyshop://example/Pines/')).toBe('pines')
    expect(exampleFromAppLink('copyshop://example/../x')).toBeNull()
    expect(exampleFromAppLink('copyshop://open#abc')).toBeNull()
  })

  it('refuses an id that could leave the examples folder', async () => {
    await expect(fetchExample('../secret')).rejects.toThrow('No such example')
  })
})
