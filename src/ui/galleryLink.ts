/**
 * The site's gallery page links here (its Add your own window): the app
 * opens with the Library ready to choose photos to submit.
 */
export const GALLERY_LINK = 'copyshop://gallery'
export const isGalleryLink = (url: string) => {
  const rest = url.trim().toLowerCase()
  return rest === GALLERY_LINK || rest.startsWith(`${GALLERY_LINK}/`) || rest.startsWith(`${GALLERY_LINK}?`) || rest.startsWith(`${GALLERY_LINK}#`)
}
