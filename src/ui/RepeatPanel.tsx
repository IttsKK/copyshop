import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RepeatCopiesPicture } from './SettingPictures'
import { AngleDial } from './AngleDial'
import { CIRCLE_COPIES, CIRCLE_RINGS, DEFAULT_REPEAT, repeatCopyCount, repeatKind, type FreeCopy, type RepeatKind, type RepeatParams } from '../engine/repeatParams'
import { pieceBoxOf } from '../engine/repeat'
import type { FreePick } from './RepeatHandles'
import { CloseIcon } from './icons'
import { REPEAT_STYLES, repeatStyleOf } from './repeatStyles'
import { track } from '../platform/usage'
import type { MaskShape } from '../engine/types'
import { ModuleActions, RangeSlider, Slider } from './controls'
import { MaskGlyph, type AddKind } from './maskKinds'

interface Props {
  /** The box of an edit going on in this repeat (its pencil, EditBox), shown over its tabs, as a streak's is. */
  editBox?: ReactNode
  /** The box for setting its path or placed copies on the photo, where its button is (EditBox). */
  pathBox?: ReactNode
  repeat: RepeatParams
  /** What it copies: its own piece (or, from an older edit, a mask from the Masks list). */
  piece: MaskShape | null
  /** The Masks list's masks. */
  masks: MaskShape[]
  hasImage: boolean
  /** No room for another mask. */
  full: boolean
  /** Its points being set on the photo (path or placed). */
  editing: boolean
  onEdit: () => void
  /** `step` names the edit, so a slider's drag is one step to undo. */
  onChange: (patch: Partial<RepeatParams>, step: string) => void
  /** Space the grid's copies so the last reaches the photo's edge. */
  onFit?: () => void
  /** The copies as they are now made free (Free), each to place by hand. */
  onMakeFree?: () => void
  /** Free: the copy chosen (-1 the original), open in the list and on the photo. */
  picked?: FreePick
  onPick?: (k: FreePick) => void
  /** The copies' perspective from the subject's own edges (vanish); perspective on or off. */
  onLineUp?: () => void
  onPerspective?: (on: boolean) => void
  /** No piece (it was lost): make one for this repeat. */
  onSelectSubject: () => void
  onDraw: () => void
  onPaint: () => void
  /** Its piece's outline being reshaped on the photo, and starting or stopping that. */
  pieceEditing: boolean
  onEditPiece: (() => void) | null
  /** Its own piece, a selection, made into points to reshape by hand. */
  onPieceToPoints?: (() => void) | null
  /** Its own piece's settings (brush, select again, edge), or the selection under way. */
  pieceBody: ReactNode
  /** Its piece being brushed in or out on the photo. */
  brushingPiece: boolean
  /** The Piece tab left: stop brushing or reshaping it. */
  onStopPiece: () => void
  /** While the Piece tab shows (or the piece is brushed or reshaped), the piece shows on the photo. */
  onPieceShown?: (shown: boolean) => void
  /** A style (repeatStyles) shown on the photo while pointed at; null when the pointer leaves. */
  onPreviewStyle?: (id: string | null) => void
  /** A style set on this repeat, fitted to its piece. */
  onStyle?: (id: string) => void
}

type RepeatTab = 'layout' | 'copies' | 'blend' | 'piece'

/** Most copies along a path (its Copies slider's end). */
const PATH_MOST = 40

/**
 * Switching between Grid and Path keeps how many copies there are: a grid's
 * copies become as many along the path, and a path's as many in the grid's
 * one row or column. A grid of rows and columns at once is left as it is.
 */
function sameCopies(r: RepeatParams, to: RepeatParams['layout']): Partial<RepeatParams> {
  // A circle has as many all the way round as there were copies, the original among them.
  if (to === 'circle') return { count: Math.max(CIRCLE_COPIES.min, Math.min(CIRCLE_COPIES.max, repeatCopyCount(r) + 1)), followPath: true }
  if (r.layout === 'circle' && to === 'path') return { count: Math.max(1, Math.min(PATH_MOST, r.count - 1)), ...(r.path.length ? {} : { fitPending: 'reach' as const }) }
  // A path not drawn yet is given one to start from (fitRepeat), so the copies show at once.
  if (r.layout === 'grid' && to === 'path') return { count: Math.max(1, Math.min(PATH_MOST, repeatCopyCount(r))), ...(r.path.length ? {} : { fitPending: 'reach' as const }) }
  if (to === 'path' && !r.path.length) return { fitPending: 'reach' }
  if (r.layout === 'path' && to === 'grid') {
    // One row or column only: there the count reads straight across.
    if (r.across !== 0 && r.up !== 0) return {}
    const n = Math.max(1, Math.min(20, Math.round(r.both ? r.count / 2 : r.count)))
    return r.across !== 0 ? { across: Math.sign(r.across) * n } : { up: (Math.sign(r.up) || 1) * n }
  }
  return {}
}

/** The kinds, as the streak kinds show theirs: each with its own handles on the photo. */
const KINDS: { id: RepeatKind; name: string; title: string }[] = [
  { id: 'line', name: 'Line', title: 'Copies in a line out from the original: drag the arrow on the photo for which way and how far apart' },
  { id: 'grid', name: 'Grid', title: 'Rows and columns of copies: drag the handles on the photo for how far apart and which side' },
  { id: 'path', name: 'Path', title: 'Copies spread along a line or curve you draw on the photo' },
  { id: 'circle', name: 'Circle', title: 'Copies all the way round a point you drag on the photo' },
  { id: 'free', name: 'Free', title: 'Copies you place by hand, each moved, sized and turned on its own; the original too' },
]

const EDIT_TITLE: Record<RepeatKind, string> = {
  line: 'Drag the arrow on the photo: which way the copies go, and how far apart',
  grid: 'Drag the handles on the photo: how far apart the columns and rows are, and which side',
  path: 'Click the photo to add points, drag them to move',
  circle: 'Drag the centre the copies go round, or click where it goes',
  free: 'Click the photo to place a copy; drag one to move it, its corner to size it, its knob to turn it',
}

/** A kind's small picture. */
function KindGlyph({ kind }: { kind: RepeatKind }) {
  const sq = (x: number, y: number, s = 3.4) => <rect key={`${x},${y}`} x={x - s / 2} y={y - s / 2} width={s} height={s} rx={0.6} />
  const d: Record<RepeatKind, React.ReactNode> = {
    line: [sq(3.5, 8), sq(9, 8), sq(14.5, 8)],
    grid: [sq(5.5, 4.5), sq(12.5, 4.5), sq(5.5, 11.5), sq(12.5, 11.5)],
    path: (
      <>
        <path d="M2.5 13 C6 13 6 3 15.5 3" strokeDasharray="1.4 1.6" />
        {sq(3, 12.6, 3)}
        {sq(9, 7.8, 3)}
        {sq(15, 3.2, 3)}
      </>
    ),
    circle: [sq(9, 2.6, 3), sq(14.2, 6.4, 3), sq(12.3, 12.6, 3), sq(5.7, 12.6, 3), sq(3.8, 6.4, 3)],
    free: [sq(4, 11.5, 4.6), sq(10.5, 5, 3.4), sq(14.8, 11.8, 2.4)],
  }
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
      {d[kind]}
    </svg>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const degrees = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}°`
/** Turn, first to last: one full turn either way at most. */
const TURN_MAX = 360
const signedPct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`

const MAKE: { kind: AddKind; name: string; line: string; title: string }[] = [
  { kind: 'subject', name: 'Select subject', line: 'Drag a box round it or click it', title: 'A model on this computer finds the subject and its edge (Settings → Selection has a precise one)' },
  { kind: 'outline', name: 'Draw outline', line: 'Click points round it', title: 'Click points round what to copy. Double-click or Enter closes it.' },
  { kind: 'paint', name: 'Paint', line: 'Brush it on by hand', title: 'Paint over what to copy, on the photo' },
]

/**
 * Repeat: copies of a piece of the photo. The piece is its own, picked out
 * here as a mask is (selected, drawn round or painted) but kept in Repeat,
 * not the Masks list; or it copies a mask from the list. The copies go on a
 * grid, along a drawn path, or where they are placed, each a step on from
 * the one before in size, turn and opacity.
 */
export function RepeatPanel({
  editBox,
  pathBox,
  repeat: r,
  piece,
  hasImage,
  full,
  editing,
  onEdit,
  onChange,
  onFit,
  onMakeFree,
  picked = null,
  onPick,
  onLineUp,
  onPerspective,
  onSelectSubject,
  onDraw,
  onPaint,
  pieceEditing,
  onEditPiece,
  onPieceToPoints,
  pieceBody,
  brushingPiece,
  onStopPiece,
  onPieceShown,
  onPreviewStyle,
  onStyle,
}: Props) {
  const [tab, setTab] = useState<RepeatTab>('layout')
  const kind = repeatKind(r)
  const lineCount = Math.max(1, Math.abs(r.across || r.up))
  const freeCount = r.free?.length ?? 0
  /** To another kind, its copies kept as near as can be. */
  const toKind = (k: RepeatKind) => {
    if (k === kind) return
    track('repeat_kind', k)
    if (k === 'free') {
      // A rule's copies, made free the first time; back to the ones placed before after that.
      if (!freeCount && onMakeFree) return onMakeFree()
      return set({ layout: 'free' }, 'layout')
    }
    if (k === 'line') {
      const n = Math.max(1, Math.min(20, kind === 'grid' ? Math.max(Math.abs(r.across), Math.abs(r.up)) : repeatCopyCount(r)))
      if (kind === 'grid') return set(Math.abs(r.across) >= Math.abs(r.up) ? { up: 0 } : { across: 0 }, 'layout')
      return set({ layout: 'grid', ...(r.across !== 0 ? { across: Math.sign(r.across) * n, up: 0 } : { across: 0, up: (Math.sign(r.up) || 1) * n }), fitPending: 'reach' }, 'layout')
    }
    if (k === 'grid') {
      if (kind === 'line') return set(r.across !== 0 ? { up: 2 } : { across: 2 }, 'layout')
      return set({ layout: 'grid', across: 2, up: 2, fitPending: 'within' }, 'layout')
    }
    set({ layout: k, ...sameCopies(r, k) }, 'layout')
  }
  // Copies: the same for every one, or changing first to last (as a streak's
  // Along the bar). Changing shows while any setting differs, or once chosen.
  const differs = r.size[0] !== r.size[1] || r.turn[0] !== r.turn[1] || r.opacity[0] !== r.opacity[1]
  const [changingChosen, setChanging] = useState(false)
  const changing = differs || changingChosen
  // A piece just made: its tab, to brush it, match it to the photo, soften
  // it; not one that comes back with a photo reopened.
  const hadPiece = useRef(!!piece)
  useEffect(() => {
    if (piece && !hadPiece.current) setTab('piece')
    hadPiece.current = !!piece
  }, [piece])
  // Brushing or reshaping the piece (from elsewhere): its tab.
  useEffect(() => {
    if (brushingPiece || pieceEditing) setTab('piece')
  }, [brushingPiece, pieceEditing])
  // Setting the path on the photo: the layout's tab, the copies untinted.
  useEffect(() => {
    if (editing) setTab('layout')
  }, [editing])
  const pieceShown = !!piece && (tab === 'piece' || pieceEditing || brushingPiece)
  useEffect(() => {
    onPieceShown?.(pieceShown)
    return () => onPieceShown?.(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieceShown])
  const choose = (next: RepeatTab) => {
    if (tab === 'piece' && next !== 'piece') onStopPiece()
    setTab(next)
  }
  const set = (patch: Partial<RepeatParams>, step = Object.keys(patch).join(',')) => onChange(patch, `repeat:${step}`)
  const styleOn = repeatStyleOf(r)
  const tabs: [RepeatTab, string][] = [
    ['layout', 'Layout'],
    ['copies', 'Copies'],
    ['blend', 'Blend'],
    ['piece', 'Original'],
  ]
  return (
    <>
      {editBox}
      <div className="segmented streak-tabs repeat-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => choose(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'piece' &&
        (piece ? (
          <>
            {piece.owner && (onEditPiece || onPieceToPoints) && (
              <div className="row">
                {onEditPiece && (
                  <button className={pieceEditing ? 'on' : ''} disabled={!hasImage} title="Drag its points on the photo" onClick={onEditPiece}>
                    Reshape on the photo
                  </button>
                )}
                {onPieceToPoints && (
                  <button title="Make the selection into points round its edge, to reshape by dragging them" onClick={onPieceToPoints}>
                    Turn into points
                  </button>
                )}
              </div>
            )}
            {pieceBody}
          </>
        ) : (
          <>
            <p className="hint-line">Nothing to copy yet</p>
            {pieceBody ?? <RepeatMakers hasImage={hasImage} full={full} onSelectSubject={onSelectSubject} onDraw={onDraw} onPaint={onPaint} />}
          </>
        ))}
      {tab === 'layout' && (
      <>
      <div className="segmented streak-kinds" role="radiogroup" aria-label="How the copies are laid out">
        {KINDS.map((k) => (
          <button key={k.id} role="radio" aria-checked={kind === k.id} className={kind === k.id ? 'on' : ''} title={k.title} onClick={() => toKind(k.id)}>
            <KindGlyph kind={k.id} />
            <span>{k.name}</span>
          </button>
        ))}
      </div>
      {onStyle && (
        <div className="field streak-finishes">
          <span title="Ready-made looks for this repeat: its layout, sizes and fade. Point at one to see it on the photo; click to use it. The original stays as it is, and everything can be changed after.">Style</span>
          <div className="chips" onPointerLeave={() => onPreviewStyle?.(null)}>
            {REPEAT_STYLES.map((st) => (
              <button
                key={st.id}
                className={styleOn === st.id ? 'on' : ''}
                disabled={!piece}
                title={piece ? `${st.hint}. Point to see it on the photo.` : 'Choose what to copy first'}
                onPointerEnter={() => piece && onPreviewStyle?.(st.id)}
                onClick={() => {
                  onPreviewStyle?.(null)
                  track('repeat_style', st.id)
                  onStyle(st.id)
                }}
              >
                {st.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Every kind is set on the photo, right under the kinds; while it is, its Cancel and Done are here. */}
      {editing && pathBox ? (
        pathBox
      ) : (
        <ModuleActions>
          <button className={editing ? 'on' : ''} disabled={!hasImage || !piece} title={EDIT_TITLE[kind]} onClick={onEdit}>
            {kind === 'path' && !r.path.length ? 'Draw path on photo' : 'Edit on photo'}
          </button>
          {kind === 'circle' && (
            <button disabled={!r.centre} title="The centre back in the middle of the photo" onClick={() => set({ centre: null }, 'centre')}>
              Centre in middle
            </button>
          )}
          {kind === 'path' && r.path.length > 0 && <button onClick={() => set({ path: [] }, 'clear')}>Clear</button>}
          {kind === 'free' && (r.free?.length ?? 0) > 0 && <button title="Take every copy away" onClick={() => set({ free: [] }, 'clear')}>Clear</button>}
          {kind !== 'free' && onMakeFree && (
            <button disabled={!piece} title="Turn these copies into ones you place by hand, each where it is now, to move, size and turn on its own" onClick={onMakeFree}>
              Make free
            </button>
          )}
        </ModuleActions>
      )}
      {kind === 'line' && (
        <>
          <Slider
            label="Copies"
            title={r.both ? 'Copies each way from the original' : 'How many copies, out from the original'}
            value={lineCount}
            min={1}
            max={20}
            step={1}
            format={(v) => (r.both ? `${Math.round(v)} each way` : `${Math.round(v)}`)}
            onChange={(v) => set(r.across !== 0 ? { across: (Math.sign(r.across) || 1) * Math.round(v) } : { up: (Math.sign(r.up) || 1) * Math.round(v) })}
          />
          <RangeSlider
            label="Spacing"
            title="How far each copy is from the one before, first to last, as a share of the original: 100% side by side, less overlapping. The arrow on the photo sets it too."
            value={r.spacing ?? [1 + (r.up !== 0 ? r.gapY : r.gapX), 1 + (r.up !== 0 ? r.gapY : r.gapX)]}
            def={[1, 1]}
            min={0.05}
            max={3}
            step={0.01}
            format={pct}
            onChange={(spacing) => set({ spacing })}
          />
          <label className="check-row" title="Copies both ways from the original, which stays in the middle">
            <input type="checkbox" checked={!!r.both} onChange={(e) => set(e.target.checked ? { both: true, across: Math.abs(r.across), up: Math.abs(r.up) } : { both: false })} />
            Both ways
          </label>
          {r.both && (
            <label className="check-row" title="The copies the other way mirrored, as a reflection">
              <input type="checkbox" checked={!!r.mirror} onChange={(e) => set({ mirror: e.target.checked })} />
              Mirror the other way
            </label>
          )}
          {(onLineUp || onPerspective) && (
            <>
              <h3 className="streak-group" title="The copies carry the subject on in its own perspective, its edges meeting far off">
                Perspective
              </h3>
              <div className="row">
                {onLineUp && (
                  <button disabled={!piece || !hasImage} title="Find the subject's own straight edges and run the copies toward where they meet: a building going on up for ever" onClick={onLineUp}>
                    Line up with the photo
                  </button>
                )}
                {onPerspective && (
                  <button disabled={!piece} title={r.vanish ? 'The copies in a straight line again' : 'Drag two lines onto the subject’s edges yourself'} onClick={() => onPerspective(!r.vanish)}>
                    {r.vanish ? 'Off' : 'Set on photo'}
                  </button>
                )}
              </div>
            </>
          )}
          {onFit && !r.vanish && Math.abs(r.angle ?? 0) < 0.5 && (
            <div className="row">
              <button title="Space the copies so the last one reaches the edge of the photo, the way they go now" disabled={!piece} onClick={onFit}>
                Fit to the photo
              </button>
            </div>
          )}
        </>
      )}
      {kind === 'grid' && (
        <>
          <Slider label="Columns" title={r.both ? 'Columns each side of the original' : 'Columns of copies beside the original; the handle on the photo sets which side'} value={Math.abs(r.across)} min={1} max={20} step={1} format={(v) => `${Math.round(v)}`} onChange={(v) => set({ across: (Math.sign(r.across) || 1) * Math.round(v) })} />
          <Slider label="Rows" title={r.both ? 'Rows each side of the original' : 'Rows of copies over (or under) the original; the handle on the photo sets which'} value={Math.abs(r.up)} min={1} max={20} step={1} format={(v) => `${Math.round(v)}`} onChange={(v) => set({ up: (Math.sign(r.up) || 1) * Math.round(v) })} />
          <RangeSlider
            label="Column spacing"
            title="How far apart the columns are, nearest to furthest, as a share of the original's width: 100% side by side"
            value={r.spacing ?? [1 + r.gapX, 1 + r.gapX]}
            def={[1, 1]}
            min={0.05}
            max={3}
            step={0.01}
            format={pct}
            onChange={(spacing) => set({ spacing })}
          />
          <RangeSlider
            label="Row spacing"
            title="How far apart the rows are, nearest to furthest, as a share of the original's height: 100% one on the next"
            value={r.spacingUp ?? r.spacing ?? [1 + r.gapY, 1 + r.gapY]}
            def={[1, 1]}
            min={0.05}
            max={3}
            step={0.01}
            format={pct}
            onChange={(spacingUp) => set({ spacingUp, ...(r.spacing ? {} : { spacing: [1 + r.gapX, 1 + r.gapX] as [number, number] }) })}
          />
          <Slider label="Row offset" title="Every other row moved along by this share of a column, like bricks" value={r.stagger} min={-1} max={1} step={0.01} format={signedPct} onChange={(stagger) => set({ stagger })} />
          <AngleDial
            look="arrow"
            label="Turn"
            title="Turn the whole grid"
            value={r.angle ?? 0}
            def={0}
            min={-180}
            max={180}
            zero={0}
            format={(v) => (Math.round(v) === 0 ? 'Straight' : `${v > 0 ? '+' : ''}${Math.round(v)}°`)}
            onChange={(angle) => set({ angle })}
          />
          <label className="check-row" title="Copies on every side of the original, which stays in the middle">
            <input type="checkbox" checked={!!r.both} onChange={(e) => set(e.target.checked ? { both: true, across: Math.abs(r.across), up: Math.abs(r.up) } : { both: false })} />
            Original in the middle
          </label>
          {r.both && (
            <label className="check-row" title="The copies left of and under the original mirrored, as reflections">
              <input type="checkbox" checked={!!r.mirror} onChange={(e) => set({ mirror: e.target.checked })} />
              Mirror the other sides
            </label>
          )}
        </>
      )}
      {kind === 'free' && <FreeCopies r={r} box={piece ? pieceBoxOf(piece) : null} picked={picked} onPick={onPick} set={set} />}
      {r.layout === 'path' && (
        <>
          <div className="field valued">
            <span title="Where the original is on the path">Original</span>
            <div className="segmented">
              {(
                [
                  ['start', 'At the start', 'The path starts at the original, and the copies run on from it to the end'],
                  ['middle', 'In the middle', 'The path runs through the original, and the copies go both ways from it, toward each end. Draw the path across the original.'],
                  ['off', 'Not on it', 'The path is apart from the original: the first copy is at its first point'],
                ] as const
              ).map(([id, label, hint]) => (
                <button key={id} className={r.pieceOnPath === id ? 'on' : ''} title={hint} onClick={() => set({ pieceOnPath: id })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <Slider
            label="Copies"
            title={r.pieceOnPath === 'middle' ? 'How many copies along the path, shared between the two sides by their lengths' : 'How many copies along the path, from its start to its end'}
            value={r.count}
            min={1}
            max={40}
            step={1}
            format={(v) => `${Math.round(v)}`}
            onChange={(count) => set({ count })}
          />
          <RangeSlider
            label="Spacing"
            title="How the copies are spread along the path, first to last: a bigger share puts them further apart there"
            // An edit from before Spacing shows its gap, and takes up Spacing when this is moved.
            value={r.spacing ?? [1 + (r.up !== 0 ? r.gapY : r.gapX), 1 + (r.up !== 0 ? r.gapY : r.gapX)]}
            def={[1, 1]}
            min={0.05}
            max={3}
            step={0.01}
            format={pct}
            onChange={(spacing) => set({ spacing })}
          />
          <label className="check-row" title="Straight lines between the points, corners and all, instead of a smooth curve. Hold Shift while placing a point to keep its line to a straight direction.">
            <input type="checkbox" checked={!!r.straight} onChange={(e) => set({ straight: e.target.checked })} />
            Straight lines
          </label>
          <label className="check-row" title="Each copy turns as the path does">
            <input type="checkbox" checked={r.followPath} onChange={(e) => set({ followPath: e.target.checked })} />
            Turn with the path
          </label>
        </>
      )}
      {r.layout === 'circle' && (
        <>
          <Slider
            label="Copies"
            title={r.mirror ? 'How many there are all the way round, the original among them. Mirrored, always an even number, so every copy meets its neighbour.' : 'How many there are all the way round, the original among them'}
            value={r.count}
            def={8}
            min={CIRCLE_COPIES.min}
            max={CIRCLE_COPIES.max}
            step={r.mirror ? 2 : 1}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => set({ count: Math.round(v) })}
          />
          <label className="check-row" title="Each copy turns as it goes round, as on a wheel; off, they all stay upright">
            <input type="checkbox" checked={r.followPath} onChange={(e) => set({ followPath: e.target.checked })} />
            Turn with the circle
          </label>
          <label className="check-row" title="Every other copy flipped, so the copies meet edge to edge, as a kaleidoscope's mirrors show them">
            <input
              type="checkbox"
              checked={!!r.mirror}
              onChange={(e) => set(e.target.checked ? { mirror: true, count: Math.min(CIRCLE_COPIES.max, Math.round(r.count) + (Math.round(r.count) % 2)) } : { mirror: false })}
            />
            Mirror every other copy
          </label>
          <div className="field valued">
            <span title="Where the copies overlap the original, which is on top">On top</span>
            <div className="segmented">
              <button className={r.behind ? 'on' : ''} title="The original stays in front of the copies beside it" onClick={() => set({ behind: true })}>
                Original
              </button>
              <button className={!r.behind ? 'on' : ''} title="Each copy goes over the one before, all the way round, so the last overlaps the original" onClick={() => set({ behind: false })}>
                Each next copy
              </button>
            </div>
          </div>
          <Slider
            label="Rings"
            title="The whole circle again inside itself, smaller, toward the centre: how many rings, the outer one among them"
            value={r.rings ?? 1}
            def={1}
            min={CIRCLE_RINGS.min}
            max={CIRCLE_RINGS.max}
            step={1}
            format={(v) => (v <= 1 ? 'One' : `${Math.round(v)}`)}
            onChange={(v) => set({ rings: Math.round(v) })}
          />
          <Slider
            label="Ring size"
            title="Each ring's size against the one round it"
            value={r.ringSize ?? 0.6}
            def={0.6}
            min={0.2}
            max={0.95}
            step={0.01}
            format={pct}
            idle={(r.rings ?? 1) <= 1 ? 'With two rings or more' : false}
            onChange={(ringSize) => set({ ringSize })}
          />
          <AngleDial
            look="turn"
            label="Twist"
            title="How far each ring is turned from the one round it"
            value={r.twist ?? 0}
            def={0}
            min={-180}
            max={180}
            zero={-90}
            idle={(r.rings ?? 1) <= 1 ? 'With two rings or more' : false}
            onChange={(twist) => set({ twist })}
          />
        </>
      )}
      </>
      )}
      {tab === 'copies' && kind === 'free' && (
        <div className="colour-group">
          <Slider
            label="Opacity"
            title="Every copy's opacity; each copy's size and turn are its own, on the photo"
            value={r.opacity[0]}
            def={1}
            min={0}
            max={1}
            step={0.01}
            format={pct}
            onChange={(v) => set({ opacity: [v, v] })}
          />
        </div>
      )}
      {tab === 'copies' && kind !== 'free' && (
      <div className="colour-group">
        <div className="segmented">
          <button
            className={!changing ? 'on' : ''}
            title="Every copy the same size, turn and opacity"
            onClick={() => {
              setChanging(false)
              // Every copy takes the first's: one set is all there is.
              set({ size: [r.size[0], r.size[0]], turn: [r.turn[0], r.turn[0]], opacity: [r.opacity[0], r.opacity[0]] })
            }}
          >
            Same for every copy
          </button>
          <button
            className={changing ? 'on' : ''}
            title="The first copy one way and the last another, the ones between going evenly from one to the other"
            onClick={() => {
              setChanging(true)
              // Something to see straight away: the copies fade out toward the last.
              if (!differs) set({ opacity: [r.opacity[0], 0] })
            }}
          >
            Changes first to last
          </button>
        </div>
        <RepeatCopiesPicture r={r} />
        {changing && r.layout === 'path' && r.pieceOnPath === 'middle' && (
          <div className="field valued">
            <span title="Which way first to last goes, with the original in the middle of the path">Runs</span>
            <div className="segmented">
              {(
                [
                  ['out', 'Out', 'Out from the original both ways: a copy one step out is the same on either side, and the shorter side stops sooner'],
                  ['along', 'Start to end', 'Along the whole path, from its first point to its last, through the original'],
                  ['back', 'End to start', 'Along the whole path, from its last point to its first, through the original'],
                ] as const
              ).map(([id, label, hint]) => (
                <button key={id} className={(r.firstToLast ?? 'out') === id ? 'on' : ''} title={hint} onClick={() => set({ firstToLast: id })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {changing ? (
          <>
            <RangeSlider
              label="Size"
              title="The first copy's size and the last's, against the original's own: both under 100% and the copies shrink away"
              value={r.size}
              def={DEFAULT_REPEAT.size}
              min={0.1}
              max={2}
              step={0.01}
              format={pct}
              onChange={(size) => set({ size })}
            />
            <RangeSlider
              label="Turn"
              title="How far the first copy is turned, and the last: 0° to 360° turns them once round between the first and the last"
              value={r.turn}
              def={DEFAULT_REPEAT.turn}
              min={-TURN_MAX}
              max={TURN_MAX}
              step={1}
              format={degrees}
              onChange={(turn) => set({ turn })}
            />
            {r.turn[0] !== r.turn[1] && (
              <Slider
                label="Turn speed"
                title="How the turn goes from the first copy to the last: evenly, faster and faster toward the end (twisting in on itself), or most of it at the start"
                value={r.turnEase ?? 0}
                def={0}
                min={-1}
                max={1}
                step={0.01}
                format={(v) => (Math.abs(v) < 0.005 ? 'Even' : v > 0 ? `Faster at the end ${Math.round(v * 100)}%` : `Faster at the start ${Math.round(-v * 100)}%`)}
                onChange={(turnEase) => set({ turnEase })}
              />
            )}
            <RangeSlider
              label="Opacity"
              title="The first copy's opacity and the last's: 100% to 0% fades them out along the copies"
              value={r.opacity}
              def={DEFAULT_REPEAT.opacity}
              min={0}
              max={1}
              step={0.01}
              format={pct}
              onChange={(opacity) => set({ opacity })}
            />
          </>
        ) : (
          <>
            <Slider
              label="Size"
              title="Every copy's size against the original's own"
              value={r.size[0]}
              def={DEFAULT_REPEAT.size[0]}
              min={0.1}
              max={2}
              step={0.01}
              format={pct}
              onChange={(v) => set({ size: [v, v] })}
            />
            <AngleDial
              look="turn"
              label="Turn"
              title="How far every copy is turned"
              value={r.turn[0]}
              def={DEFAULT_REPEAT.turn[0]}
              min={-180}
              max={180}
              zero={-90}
              onChange={(v) => set({ turn: [v, v] })}
            />
            <Slider
              label="Opacity"
              title="Every copy's opacity"
              value={r.opacity[0]}
              def={DEFAULT_REPEAT.opacity[0]}
              min={0}
              max={1}
              step={0.01}
              format={pct}
              onChange={(v) => set({ opacity: [v, v] })}
            />
          </>
        )}
      </div>
      )}
      {tab === 'blend' && (
      <div className="colour-group">
        <div className="field valued">
          <span title="Whether the copies go behind the original itself or over it">Copies</span>
          <div className={`segmented${kind === 'circle' ? ' is-idle-block' : ''}`} title={kind === 'circle' ? 'Round a circle: On top, under Layout' : undefined}>
            <button className={r.behind ? 'on' : ''} title="The original itself stays in front of its copies" onClick={() => set({ behind: true })}>
              Behind
            </button>
            <button className={!r.behind ? 'on' : ''} title="Copies over everything, the original included" onClick={() => set({ behind: false })}>
              In front
            </button>
          </div>
        </div>
        <label className="field valued wide">
          <span title="How the copies mix with what is under them">Mode</span>
          <select value={r.blend} onChange={(e) => set({ blend: e.target.value as RepeatParams['blend'] })}>
            <option value="normal">Normal</option>
            <option value="lighten">Lighten</option>
            <option value="darken">Darken</option>
            <option value="screen">Screen</option>
            <option value="multiply">Multiply</option>
          </select>
        </label>
      </div>
      )}
    </>
  )
}

/** Making a repeat's piece: select it, draw round it, or paint it. */
export function RepeatMakers({ hasImage, full, onSelectSubject, onDraw, onPaint }: { hasImage: boolean; full: boolean; onSelectSubject: () => void; onDraw: () => void; onPaint: () => void }) {
  return (
    <div className="mask-choices">
      {MAKE.map((k) => (
        <button
          key={k.kind}
          className="mask-choice"
          disabled={!hasImage || full}
          title={full ? 'No room for another mask' : k.title}
          onClick={k.kind === 'subject' ? onSelectSubject : k.kind === 'outline' ? onDraw : onPaint}
        >
          <MaskGlyph kind={k.kind} />
          <span>
            <b>{k.name}</b>
            <small>{k.line}</small>
          </span>
        </button>
      ))}
    </div>
  )
}

/** A copy's few words: its size, turn, mirror and the edges it is on. */
function copyWords(c: FreeCopy): string {
  const parts = [`${Math.round(c.scale * 100)}%`]
  if (Math.round(c.turn) !== 0) parts.push(`${Math.round(c.turn)}°`)
  if (c.flipX) parts.push('flipped')
  if (c.snap?.length) parts.push(`on the ${c.snap.join(' and ')} edge`)
  return parts.join(' · ')
}

/**
 * Free's copies, listed: the original and each copy, numbered as on the
 * photo. A row chosen opens to tweak that one (and picks it on the photo);
 * × takes it away. Lighter than the repeats' own list it sits in: these are
 * parts of one repeat, not repeats.
 */
function FreeCopies({
  r,
  box,
  picked,
  onPick,
  set,
}: {
  r: RepeatParams
  box: { x: number; y: number; width: number; height: number } | null
  picked: FreePick
  onPick?: (k: FreePick) => void
  set: (patch: Partial<RepeatParams>, step?: string) => void
}) {
  const free = r.free ?? []
  const home: FreeCopy | null = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, scale: 1, turn: 0 } : null
  const original = r.original === null ? null : (r.original ?? home)
  const put = (k: number, c: FreeCopy, step: string) =>
    k < 0 ? set({ original: c }, `original:${step}`) : set({ free: free.map((q, i) => (i === k ? c : q)) }, `free:${step}${k}`)
  const remove = (k: number) => {
    if (k < 0) set({ original: null }, 'original')
    else set({ free: free.filter((_, i) => i !== k) }, 'free:remove')
    onPick?.(null)
  }
  const add = () => {
    // Beside the last (or the original), as big as it is.
    const like = free[free.length - 1] ?? original ?? home
    if (!like) return
    const c: FreeCopy = { x: Math.min(0.95, like.x + 0.08), y: like.y, scale: like.scale, turn: like.turn, ...(like.snap ? { snap: like.snap } : {}) }
    set({ free: [...free, c] }, 'free:add')
    onPick?.(free.length)
  }
  const rows: { k: number; c: FreeCopy | null; name: string; mark: string }[] = [
    { k: -1, c: original, name: 'Original', mark: 'O' },
    ...free.map((c, i) => ({ k: i, c, name: `Copy ${i + 1}`, mark: `${i + 1}` })),
  ]
  return (
    <div className="copy-list" role="list" aria-label="Copies">
      {rows.map(({ k, c, name, mark }) => {
        const open = picked === k && !!c
        const words = !c ? 'Taken out, its place filled' : k < 0 && r.original === undefined ? 'In its place' : copyWords(c)
        return (
          <div key={k} role="listitem" className={`copy-row${open ? ' open' : ''}${!c ? ' gone' : ''}`}>
            <div className="copy-row-head" onClick={() => c && onPick?.(open ? null : k)} title={c ? 'Choose it: its settings here, its handles on the photo' : undefined}>
              <span className={`copy-mark${k < 0 ? ' original' : ''}`}>{mark}</span>
              <span className="copy-name">{name}</span>
              <span className="copy-words">{words}</span>
              {c ? (
                <button
                  className="icon"
                  title={k < 0 ? 'Take the original out: its place is filled from the colours round it' : 'Take this copy away'}
                  aria-label={`Remove ${name}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    remove(k)
                  }}
                >
                  <CloseIcon />
                </button>
              ) : (
                <button
                  className="link"
                  title="The original back where it is in the photo"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ original: undefined }, 'original')
                  }}
                >
                  Put back
                </button>
              )}
            </div>
            {open && c && (
              <div className="copy-row-body">
                <Slider label="Size" title="Its size against the original" value={c.scale} def={1} min={0.05} max={3} step={0.01} format={pct} onChange={(scale) => put(k, { ...c, scale }, 'size')} />
                <AngleDial look="turn" label="Turn" title="How far it is turned" value={c.turn} def={0} min={-180} max={180} zero={-90} onChange={(turn) => put(k, { ...c, turn }, 'turn')} />
                <Slider label="Opacity" title="Its own opacity" value={c.opacity ?? 1} def={1} min={0} max={1} step={0.01} format={pct} onChange={(v) => put(k, { ...c, opacity: v < 0.999 ? v : undefined }, 'opacity')} />
                <label className="check-row" title="Mirrored left to right">
                  <input type="checkbox" checked={!!c.flipX} onChange={(e) => put(k, { ...c, flipX: e.target.checked || undefined }, 'flip')} />
                  Flipped
                </label>
                {!!c.snap?.length && (
                  <p className="hint-line">
                    {`Kept on the photo's ${c.snap.join(' and ')} edge `}
                    <button className="link" title="Let it go from the edge, to move freely" onClick={() => put(k, { ...c, snap: undefined }, 'snap')}>
                      Let go
                    </button>
                  </p>
                )}
              </div>
            )}
          </div>
        )
      })}
      <button className="copy-add" disabled={!home} title="Another copy, beside the last" onClick={add}>
        Add a copy
      </button>
    </div>
  )
}
