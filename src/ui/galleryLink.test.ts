import { describe, expect, it } from 'vitest'
import { isGalleryLink } from './galleryLink'

describe('copyshop://gallery', () => {
  it('is the site’s Add your own link, with or without anything after it', () => {
    expect(isGalleryLink('copyshop://gallery')).toBe(true)
    expect(isGalleryLink('copyshop://gallery/')).toBe(true)
    expect(isGalleryLink('COPYSHOP://Gallery?from=site')).toBe(true)
  })
  it('is not the playground’s link or another one', () => {
    expect(isGalleryLink('copyshop://open#abc.def')).toBe(false)
    expect(isGalleryLink('copyshop://gallerys')).toBe(false)
    expect(isGalleryLink('https://getcopyshop.com/gallery')).toBe(false)
  })
})
