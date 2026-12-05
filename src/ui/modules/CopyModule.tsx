import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { EditBox } from '../EditBox'
import { maskKind } from '../../engine/maskShapes'
import { pieceBoxOf } from '../../engine/repeat'
import { MAX_REPEATS, type RepeatParams } from '../../engine/repeatParams'
import { type BlendParams, type MaskShape, MAX_MASKS } from '../../engine/types'
import { MaskSettings, type Picking, type PickingState, PickPanel } from '../MasksPanel'
import { FreeCopies } from '../FreeCopies'
import type { FreePick } from '../RepeatHandles'
import { ItemList } from '../ItemList'
import { MaskGlyph, type AddKind } from '../maskKinds'
import type { TraceOutline } from '../TraceToKey'
import { Module, ModuleActions } from '../controls'
import type { LoadedImage } from '../loadedImage'
import type { MaskView } from '../maskKey'
import { moduleSummary } from '../moduleSummary'

interface Props {
  blend: BlendParams
  /** Copy's items, and each one's place in the whole list (they share Repeat's: `at` is what App's handlers take). */
  items: { r: RepeatParams; at: number }[]
  /** The item open (its place in the whole list), the one about to be made, or none. */
  openAt: number | null
  /** The open item (or the one about to be made). */
  repeat: RepeatParams
  onOpen: (at: number | null) => void
  /** A new item, its part selected, drawn round or painted (again while under way stops it). */
  onMake: (kind: 'subject' | 'outline' | 'paint') => void
  onRemove: (at: number) => void
  onToggle: (at: number) => void
  onDuplicate: (at: number) => void
  onMove: (from: number, to: number) => void
  /** The copy chosen (-1 the original), on the photo and open in the list. */
  picked: FreePick
  setPicked: (k: FreePick) => void
  setRepeat: (patch: Partial<RepeatParams>, step?: string | null) => void
  editing: boolean
  setEditing: Dispatch<SetStateAction<boolean>>
  pickingView: PickingState | null
  choosePickReading: (reading: number) => void
  finishPicking: (keep: boolean) => void
  picking: Picking | null
  maskEditing: boolean
  maskSolo: boolean
  maskDrawing: boolean
  selectedMask: number | null
  drawingPiece: boolean
  image: LoadedImage | null
  setBrushing: Dispatch<SetStateAction<{ index: number; mode: 'add' | 'remove' } | null>>
  brushing: { index: number; mode: 'add' | 'remove' } | null
  editMaskShape: (i: number) => void
  startPicking: (index: number | null, owner?: 'repeat') => void
  onPieceToPoints: () => void
  setPieceShown: Dispatch<SetStateAction<boolean>>
  brushSize: number
  setBrushSize: (value: number) => void
  setMaskDrawing: Dispatch<SetStateAction<boolean>>
  setMaskPlacing: Dispatch<SetStateAction<'radial' | 'gradient' | null>>
  matchMask: (i: number, to: 'off' | 'edge' | 'all' | 'again') => void
  setMasks: (masks: MaskShape[], step?: string | null) => void
  traceOutline: TraceOutline | undefined
  maskView: MaskView
  setMaskView: (value: MaskView) => void
  brushByColour: boolean
  setBrushByColour: (value: boolean) => void
}

/**
 * Copy: a part of the photo moved, resized and copied by hand, as a copy
 * and paste in an editor does. Over the list, the ways to choose a part
 * (select it, draw round it, paint it); in the list, each part; opened, its
 * original and its copies, each with its own size, turn, flip, opacity and
 * colour, and dragged on the photo. Its items live in Repeat's list (the
 * same engine draws them), placed by hand, and only here.
 */
export function CopyModule(p: Props) {
  const { blend, items, openAt, repeat, image, pickingView, maskDrawing, drawingPiece } = p
  const own = items.filter(({ r }) => r.tool === 'copy')
  const full = own.length >= MAX_REPEATS
  const masksFull = blend.effects.masks.length >= MAX_MASKS
  const openOne = openAt !== null ? own.findIndex(({ at }) => at === openAt) : -1
  const making = openAt !== null && openOne < 0 && !items.some(({ at }) => at === openAt)
  const pickingNew = pickingView?.owner === 'repeat' && pickingView.index === null && making
  const drawingNew = maskDrawing && drawingPiece && making
  const cannot = !image ? 'Open a photo first' : full ? `Up to ${MAX_REPEATS} parts` : masksFull ? 'No room for another mask' : null
  const glyphOf = (r: RepeatParams): AddKind => {
    const m = blend.effects.masks.find((x) => x.id === r.source)
    return !m ? 'subject' : maskKind(m) === 'outline' ? 'outline' : /^Painted\b/.test(m.name) ? 'paint' : 'subject'
  }
  const summaryOf = (r: RepeatParams) => {
    if (!r.source || !blend.effects.masks.some((m) => m.id === r.source)) return 'Nothing chosen'
    // Short enough to read whole under its name; the original's state shows in its list.
    const n = r.free?.length ?? 0
    if (n) return `${n} ${n === 1 ? 'copy' : 'copies'}`
    return r.original === null ? 'Taken out' : r.original ? 'Moved' : 'No copies yet'
  }
  return (
    <Module id="copy" title="Copy" summary={moduleSummary('copy', blend)}>
      <div className="module-actions-row repeat-make">
        <button className={pickingNew ? 'on' : ''} disabled={!!cannot && !pickingNew} title={cannot && !pickingNew ? cannot : 'Select what to copy: click it, or drag a box round it'} onClick={() => p.onMake('subject')}>
          Select
        </button>
        <button className={drawingNew ? 'on' : ''} disabled={!!cannot && !drawingNew} title={cannot && !drawingNew ? cannot : 'Draw round what to copy: click points round it, then Done'} onClick={() => p.onMake('outline')}>
          Draw
        </button>
        <button disabled={!!cannot} title={cannot ?? 'Paint over what to copy'} onClick={() => p.onMake('paint')}>
          Paint
        </button>
      </div>
      {pickingNew && pickingView && <PickPanel p={pickingView} onPickReading={p.choosePickReading} onPickDone={p.finishPicking} />}
      {making && <EditBox at="repeat" />}
      <ItemList
        open={openOne >= 0 ? openOne : null}
        onOpen={(k) => p.onOpen(k === null ? null : own[k].at)}
        onMove={(from, to) => p.onMove(own[from].at, own[to].at)}
        keysOff={!!pickingView || maskDrawing || !!p.brushing}
        items={own.map(({ r, at }, i) => ({
          key: r.id ?? `copy-${i}`,
          name: `Part ${i + 1}`,
          icon: <MaskGlyph kind={glyphOf(r)} />,
          summary: summaryOf(r),
          label: `part ${i + 1}`,
          on: r.enabled,
          onToggle: () => p.onToggle(at),
          onRemove: () => p.onRemove(at),
          onDuplicate: () => p.onDuplicate(at),
          full: full ? `Up to ${MAX_REPEATS} parts` : masksFull ? 'No room for another mask' : undefined,
          editing: openOne === i && p.editing,
          onEdit: () => {
            if (openOne !== i) p.onOpen(at)
            p.setEditing(!(openOne === i && p.editing))
            p.setBrushing(null)
          },
        }))}
      >
        {openOne >= 0 && <CopyPanel {...p} at={own[openOne].at} repeat={repeat} />}
      </ItemList>
    </Module>
  )
}

/** One part opened: its copies (the original first), and its selection. */
function CopyPanel(p: Props & { at: number }) {
  const { blend, repeat: r, at, image } = p
  const pieceIdx = blend.effects.masks.findIndex((m) => m.id === r.source)
  const piece = pieceIdx >= 0 ? blend.effects.masks[pieceIdx] : null
  const editingPiece = p.maskEditing && p.maskSolo && !p.maskDrawing && p.selectedMask === pieceIdx
  const brushingPiece = p.brushing?.index === pieceIdx
  const [tab, setTab] = useState<'copies' | 'part'>('copies')
  // Brushing or reshaping it from elsewhere: its tab.
  useEffect(() => {
    if (brushingPiece || editingPiece) setTab('part')
  }, [brushingPiece, editingPiece])
  const pieceShown = !!piece && (tab === 'part' || editingPiece || brushingPiece)
  useEffect(() => {
    p.setPieceShown(pieceShown)
    return () => p.setPieceShown(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieceShown])
  const stopPiece = () => {
    if (brushingPiece) p.setBrushing(null)
    if (editingPiece) p.editMaskShape(pieceIdx)
  }
  const set = (patch: Partial<RepeatParams>, step = Object.keys(patch).join(',')) => p.setRepeat(r.enabled || 'enabled' in patch ? patch : { ...patch, enabled: true }, `copy:${step}`)
  const pickHere = p.pickingView?.owner === 'repeat' && p.pickingView.index !== null ? <PickPanel p={p.pickingView} onPickReading={p.choosePickReading} onPickDone={p.finishPicking} /> : null
  return (
    <>
      {pickHere}
      <EditBox at={`repeat/${at}`} />
      <div className="segmented streak-tabs" role="tablist">
        {(
          [
            ['copies', 'Copies'],
            ['part', 'Selection'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => {
              if (tab === 'part' && id !== 'part') stopPiece()
              setTab(id)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'copies' && (
        <>
          {p.editing ? (
            <EditBox at={`repeat/${at}/path`} />
          ) : (
            <ModuleActions>
              <button
                className={p.editing ? 'on' : ''}
                disabled={!image || !piece}
                title="Drag the selection or a copy on the photo to move it, its corner to size it, its knob to turn it; click the photo to place another"
                onClick={() => {
                  if (!r.enabled) set({ enabled: true })
                  p.setEditing(true)
                  p.setBrushing(null)
                  if (editingPiece) p.editMaskShape(pieceIdx)
                }}
              >
                Edit on photo
              </button>
              {(r.free?.length ?? 0) > 0 && (
                <button title="Take every copy away; the selection stays" onClick={() => set({ free: [] }, 'clear')}>
                  Clear
                </button>
              )}
            </ModuleActions>
          )}
          <FreeCopies
            r={r}
            box={piece ? pieceBoxOf(piece) : null}
            picked={p.picked}
            onPick={(k) => {
              p.setPicked(k)
              // Chosen in the list: shown on the photo, its handles there.
              if (k.length && !p.editing) {
                p.setEditing(true)
                p.setBrushing(null)
              }
            }}
            set={set}
          />
        </>
      )}
      {tab === 'part' &&
        (piece ? (
          <>
            {piece.owner && (
              <div className="row">
                {maskKind(piece) === 'outline' && (
                  <button className={editingPiece ? 'on' : ''} disabled={!image} title="Drag its points on the photo" onClick={() => p.editMaskShape(pieceIdx)}>
                    Reshape on the photo
                  </button>
                )}
                {piece.raster && (
                  <button title="Make the selection into points round its edge, to reshape by dragging them" onClick={p.onPieceToPoints}>
                    Turn into points
                  </button>
                )}
                <button title="Select it again on the photo" onClick={() => p.startPicking(pieceIdx, 'repeat')}>
                  Select again
                </button>
              </div>
            )}
            {piece.owner ? (
              <MaskSettings
                mask={piece}
                index={pieceIdx}
                hasImage={!!image}
                picking={!!p.picking}
                brushing={p.brushing}
                brushSize={p.brushSize}
                onBrushSize={p.setBrushSize}
                onByColour={p.setBrushByColour}
                onBrush={(i, mode) => {
                  p.setBrushing(p.brushing?.index === i && p.brushing.mode === mode ? null : { index: i, mode })
                  p.setEditing(false)
                  p.setMaskDrawing(false)
                  p.setMaskPlacing(null)
                  if (editingPiece) p.editMaskShape(pieceIdx)
                }}
                onPick={(i) => p.startPicking(i, 'repeat')}
                editing={editingPiece}
                onMatch={p.matchMask}
                onChange={(i, patch, step) => p.setMasks(blend.effects.masks.map((m, j) => (j === i ? { ...m, ...patch } : m)), step)}
                trace={p.traceOutline}
                cleanEdges={false}
                named={false}
                view={p.maskView}
                onView={p.setMaskView}
                byColour={p.brushByColour}
              />
            ) : (
              <p className="hint-line">From the Masks list</p>
            )}
          </>
        ) : (
          <p className="hint-line">Nothing chosen: Select, Draw or Paint above</p>
        ))}
    </>
  )
}
