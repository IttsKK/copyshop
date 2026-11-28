import { parsePreset, type PresetDoc } from './presets'

/**
 * Finished edits to open and take apart: photos posted from copyshop, each
 * the original as it went in and its edit as it was posted. Kept on the site
 * (getcopyshop.com/examples), not in the app: the list can grow without a
 * release, and the site's tutorials open the same ones (copyshop://example/<id>).
 */
export const EXAMPLES_URL: string = import.meta.env.VITE_EXAMPLES_URL ?? 'https://getcopyshop.com/examples'

export interface Example {
  id: string
  title: string
  /** The modules it uses, the main one first. */
  uses: string[]
  width: number
  height: number
}

/** The finished photo, small (720 px), for a list. */
export const exampleThumb = (id: string) => `${EXAMPLES_URL}/${id}-finished.jpg`

const ID = /^[a-z0-9-]{1,40}$/

let listed: Promise<Example[]> | null = null

/** The examples there are; empty when the site can't be reached (asked again next time). */
export function listExamples(): Promise<Example[]> {
  listed ??= fetch(`${EXAMPLES_URL}/index.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: { examples?: unknown }) =>
      (Array.isArray(j.examples) ? j.examples : []).filter(
        (e): e is Example => !!e && typeof e.id === 'string' && ID.test(e.id) && typeof e.title === 'string' && Array.isArray(e.uses),
      ),
    )
    .catch(() => {
      listed = null
      return []
    })
  return listed
}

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
