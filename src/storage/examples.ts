import { parsePreset, type PresetDoc } from './presets'

/**
 * Finished edits to open and take apart: photos from the site's tutorials
 * (getcopyshop.com/learn), each the original as it went in and its edit as it
 * was posted. Kept on the site, not in the app, and opened from a tutorial's
 * Open in copyshop (copyshop://example/<id>).
 */
export const EXAMPLES_URL: string = import.meta.env.VITE_EXAMPLES_URL ?? 'https://getcopyshop.com/examples'

const ID = /^[a-z0-9-]{1,40}$/

export interface ExampleEdit {
  doc: PresetDoc
  lookId: string | null
  presetId: string
}

/** A Collage image an example's pieces use (examples/collage/<id>.jpg), its id the one the pieces name. */
export interface ExampleImage {
  id: string
  name: string
  file: File
}

/** An example's original photo, its edit, and the Collage images it uses. */
export async function fetchExample(id: string, signal?: AbortSignal): Promise<{ file: File; edit: ExampleEdit; images: ExampleImage[] }> {
  if (!ID.test(id)) throw new Error('No such example')
  const [photo, edit] = await Promise.all([fetch(`${EXAMPLES_URL}/${id}.jpg`, { signal }), fetch(`${EXAMPLES_URL}/${id}.json`, { signal })])
  if (!photo.ok || !edit.ok) throw new Error(photo.status === 404 ? 'No such example' : "The example didn't download")
  const rec = (await edit.json()) as { doc?: unknown; lookId?: unknown; presetId?: unknown; collage?: unknown }
  const refs = (Array.isArray(rec.collage) ? rec.collage : []).filter(
    (r): r is { id: string; name: string } => !!r && /^img_[0-9a-f]{24}$/.test(r.id) && typeof r.name === 'string',
  )
  const images = await Promise.all(
    refs.map(async (r) => {
      const res = await fetch(`${EXAMPLES_URL}/collage/${r.id}.jpg`, { signal })
      if (!res.ok) throw new Error("The example's collage images didn't download")
      return { id: r.id, name: r.name, file: new File([await res.blob()], r.name, { type: 'image/jpeg' }) }
    }),
  )
  return {
    images,
    file: new File([await photo.blob()], `${id}.jpg`, { type: 'image/jpeg' }),
    edit: {
      doc: parsePreset(rec.doc),
      lookId: typeof rec.lookId === 'string' ? rec.lookId : null,
      presetId: typeof rec.presetId === 'string' ? rec.presetId : '',
    },
  }
}

/** copyshop://example/<id> (a tutorial's Open in copyshop): the example's id. */
export function exampleFromAppLink(url: string): string | null {
  const m = /^copyshop:\/\/example\/([a-z0-9-]{1,40})\/?$/i.exec(url.trim())
  return m ? m[1].toLowerCase() : null
}
