import type { BlendParams } from '../engine/types'
import type { ExportPreset } from '../pipeline/exportPresets'
import type { OutputSettings } from '../storage/presets'
import { ExportPresets } from './ExportPresets'

/** Where the Library's Export saves: beside each photo, the export folder, or a folder asked for each time. */
export type LibraryDest = 'photo' | 'folder' | 'ask'

interface Props {
  output: OutputSettings
  onOutput: (o: OutputSettings) => void
  blend: BlendParams
  yours: ExportPreset[]
  onYours: (p: ExportPreset[]) => void
  dest: LibraryDest
  /** The places offered: a post has no "beside each photo". */
  dests: LibraryDest[]
  /** The export folder's name, when there is one. */
  folderName: string | null
  /** A place chosen, or `choose`: pick another export folder. */
  onDest: (to: LibraryDest | 'choose') => void
}

const DEST_LABEL: Record<LibraryDest, string> = { photo: 'Beside each photo', folder: '', ask: 'Ask each time' }

/**
 * The Library sidebar's export settings: the editor's Export page's file
 * settings (ExportPresets, the same settings), where the files go and what is
 * added to their names. Export itself is LibrarySide's button under them.
 */
export function LibraryExport({ output, onOutput, blend, yours, onYours, dest, dests, folderName, onDest }: Props) {
  const offered = dests.filter((d) => d !== 'folder' || folderName)
  const shown = offered.includes(dest) ? dest : 'ask'
  return (
    <div className="xp lexport">
      <ExportPresets output={output} onOutput={onOutput} photo={null} blend={blend} yours={yours} onYours={onYours} head={false} />
      <label className="field valued xp-row">
        <span>Save to</span>
        <select
          aria-label="Save to"
          value={shown}
          title={shown === 'photo' ? 'Each export beside its photo, the photo moved to Originals there' : shown === 'folder' ? `Into ${folderName}` : 'A folder chosen when you export'}
          onChange={(e) => onDest(e.target.value as LibraryDest | 'choose')}
        >
          {offered.map((d) => (
            <option key={d} value={d}>
              {d === 'folder' ? folderName : DEST_LABEL[d]}
            </option>
          ))}
          <option value="choose">{folderName ? 'Another folder…' : 'Choose a folder…'}</option>
        </select>
      </label>
      <label className="field valued xp-row">
        <span title="Added to each photo’s own name: IMG_2041 becomes IMG_2041_grain">Suffix</span>
        <input type="text" value={output.suffix} placeholder="Nothing" onChange={(e) => onOutput({ ...output, suffix: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      </label>
    </div>
  )
}
