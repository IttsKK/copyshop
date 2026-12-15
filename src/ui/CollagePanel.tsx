import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { confirmWith } from '../platform/native'
import { AngleDial } from './AngleDial'
import type { CollageArrange, CollageParams, CollagePiece } from '../engine/types'
import { imageAccept } from '../pipeline/formats'
import { MAX_COLLAGE_PIECES } from '../engine/types'
import {
  addCollageImage,
  collageImageNow,
  listCollageImages,
  onCollageImage,
  removeCollageImage,
  type CollageImage,
} from '../storage/collageImages'
import { Disclosure, Slider } from './controls'
import { ItemList } from './ItemList'
import './lists.css'
import { ChevronDownIcon, CloseIcon } from './icons'
import { PieceColour } from './PieceColour'
import { COLLAGE_IMAGE_DRAG, cssColourOf, gapCount } from './collageGaps'
import type { CollageHover } from './CollageOverlay'

interface Props {
  /** Auto fill, while it is set up: in place of the pieces. */
  fillBox?: ReactNode
  collage: CollageParams
  hasImage: boolean
  /** The open photo (see photoSeed): only its images are listed. */
  photo: number | null
  /** The pieces were made on another photo, so they do nothing here. */
  otherPhoto: boolean
  /** The piece selected (on the photo, or its row open here). */
  selected: number | null
  /** The image picked up by a click, to lay into the next gap clicked. */
  armed: string | null
  onArm: (id: string | null) => void
  /** An image is being dragged from here (null: the drag ended). */
  onDragImage: (id: string | null) => void
  onSelect: (index: number | null) => void
  onPiece: (index: number, patch: Partial<CollagePiece>, step?: string) => void
  onRemove: (index: number) => void
  /** A copy of piece `index`, next after it. */
  onDuplicate?: (index: number) => void
  /** Every piece at this one's size, once. */
  onMatchSizes: (index: number) => void
  /** The image back to just covering the piece, unturned. */
  onFit: (index: number) => void
  onClear: () => void
  /** The photo takes collage clicks (Collage in use). */
  onEditing: (on: boolean) => void
  onStatus: (message: string) => void
  onError: (message: string) => void
  /** Auto fill: clicks on the photo choose cells; the images strip chooses images (see CollageArrange). */
  arranging: boolean
  onArranging: (on: boolean) => void
  arrange: CollageArrange
  /** There are pieces Arrange made, so a change lays them out again. */
  arranged: boolean
  /** New settings or cells; `run` lays the images out with them. */
  onArrange: (arrange: CollageArrange, run: boolean, step?: string | null) => void
  /** Split piece `index`: a piece for each of its gaps. */
  onSplit: (index: number) => void
  /** The piece pointed at, here or on the photo. */
  hover: CollageHover | null
  onHover: (hover: CollageHover | null) => void
}

/**
 * A piece's image, as a select shows its choice: its picture and name on
 * one line, opening this photo's images to choose another (or add one).
 */
function ImageField({ images, current, onPick, onAdd }: { images: CollageImage[]; current: string; onPick: (img: CollageImage) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Esc closes the list, not the piece's row as well.
      e.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc, true)
    }
  }, [open])
  const cur = images.find((i) => i.id === current) ?? collageImageNow(current)
  return (
    <div className="field collage-image-field">
      <span>Image</span>
      <span className="menu-anchor collage-image-anchor" ref={ref}>
        <button className="collage-image-button" aria-haspopup="listbox" aria-expanded={open} title="Use another image for this piece" onClick={() => setOpen(!open)}>
          {cur ? <img src={cur.thumb} alt="" draggable={false} /> : <span className="collage-image-missing">?</span>}
          <span className="collage-image-name">{cur?.name ?? 'Image not on this computer'}</span>
          <ChevronDownIcon />
        </button>
        {open && (
          <div className="menu collage-image-menu" role="listbox" aria-label="This photo's images">
            <div className="collage-image-grid">
              {images.map((img) => (
                <button
                  key={img.id}
                  role="option"
                  aria-selected={img.id === current}
                  className={`collage-tile${img.id === current ? ' current' : ''}`}
                  title={img.id === current ? `${img.name}: this piece's image` : `Use ${img.name}`}
                  onClick={() => {
                    setOpen(false)
                    if (img.id !== current) onPick(img)
                  }}
                >
                  <img src={img.thumb} alt={img.name} draggable={false} />
                </button>
              ))}
            </div>
            <div className="menu-rule" />
            <button
              className="menu-item"
              onClick={() => {
                setOpen(false)
                onAdd()
              }}
            >
              Add an image…
            </button>
          </div>
        )}
      </span>
    </div>
  )
}

const stops = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`
const share = (v: number) => (v > 0 ? `${Math.round(v * 100)}%` : 'None')

/**
 * Collage: other images laid into gaps in this photo (between wires, say),
 * matched to its light. Two things only: the images (this photo's, in a
 * strip) and the pieces (an image in one or more gaps). An image is dragged
 * onto a gap to fill it, or onto a piece to replace that piece's image; a
 * click on it then a click on a gap does the same. A piece is selected by
 * clicking it, on the photo or in its row, and its image moved, sized and
 * turned on the photo. See engine/collage.ts.
 */
export function CollagePanel(props: Props) {
  const { collage, selected, armed } = props
  const [images, setImages] = useState<CollageImage[]>([])
  const input = useRef<HTMLInputElement>(null)
  const piece = selected !== null ? collage.pieces[selected] : undefined
  const used = new Set(props.otherPhoto ? [] : collage.pieces.map((p) => p.image))
  const usedKey = [...used].sort().join(',')
  const refresh = () => listCollageImages(props.photo, [...used]).then(setImages)
  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.photo, usedKey])
  // Images found on disk for this photo's pieces (see collageRecovery) join the list.
  useEffect(
    () => onCollageImage(() => void refresh()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.photo, usedKey],
  )
  const full = collage.pieces.length >= MAX_COLLAGE_PIECES
  // Filling several gaps with no images chosen yet: all of this photo's to start with.
  useEffect(() => {
    if (props.arranging && !props.arrange.images.length && images.length)
      props.onArrange({ ...props.arrange, images: images.map((i) => i.id) }, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.arranging, images.length])

  /** Images added; `into`: the piece whose image the first one becomes (its Image field's Add an image…). */
  const into = useRef<number | null>(null)
  const add = async (files: FileList | null) => {
    const target = into.current
    into.current = null
    if (!files?.length) return
    try {
      let first: CollageImage | null = null
      for (const f of Array.from(files)) {
        const img = await addCollageImage(f, f.name, props.photo)
        first ??= img
      }
      await refresh()
      if (first && target !== null && collage.pieces[target]) {
        props.onPiece(target, { image: first.id })
        props.onStatus(`Piece ${target + 1}: ${first.name}`)
      }
    } catch (err) {
      props.onError((err as Error).message)
    }
  }
  const addFiles = (target: number | null) => {
    into.current = target
    input.current?.click()
  }

  /** A click on an image: picked up, to lay into the gap clicked next (again: put down). */
  const pick = (img: CollageImage) => {
    if (props.arranging) {
      const has = props.arrange.images.includes(img.id)
      const next = has ? props.arrange.images.filter((id) => id !== img.id) : [...props.arrange.images, img.id]
      props.onArrange({ ...props.arrange, images: next }, props.arranged)
      return
    }
    if (armed === img.id) {
      props.onArm(null)
      return
    }
    props.onSelect(null)
    props.onArm(img.id)
    props.onEditing(true)
  }
  const canPlace = props.hasImage && !props.otherPhoto && !props.arranging
  const hint = !props.hasImage
    ? 'Open a photo first'
    : !images.length
      ? 'Add a few images'
      : armed
        ? 'Now click a gap'
        : 'Drag onto a gap, or Auto fill'

  return (
    <div className="collage">
      {props.otherPhoto && (
        <div className="collage-note">
          <span>These pieces were made on another photo, so they do nothing here.</span>
          <button className="link" onClick={props.onClear}>
            Clear them
          </button>
        </div>
      )}
      <div className="collage-library" role="list" aria-label="Collage images">
        {images.map((img) => {
          const left = props.arranging && !props.arrange.images.includes(img.id)
          const canDrag = canPlace && !(full && !collage.pieces.length)
          return (
            <div key={img.id} className="collage-tile-wrap" role="listitem">
              <button
                data-image={img.id}
                className={`collage-tile${armed === img.id ? ' armed' : ''}${left ? ' left-out' : ''}`}
                title={
                  props.arranging
                    ? props.arrange.images.includes(img.id)
                      ? `${img.name}: used. Click to leave it out.`
                      : `${img.name}: left out. Click to use it.`
                    : `${img.name}: drag it onto a gap to fill it, or onto a piece to use it there instead. Or click it, then click a gap or a piece.`
                }
                aria-pressed={props.arranging ? props.arrange.images.includes(img.id) : armed === img.id}
                disabled={!props.hasImage}
                draggable={canDrag}
                onDragStart={(e) => {
                  if (!canDrag) return e.preventDefault()
                  e.dataTransfer.setData(COLLAGE_IMAGE_DRAG, img.id)
                  e.dataTransfer.effectAllowed = 'copy'
                  props.onArm(null)
                  props.onEditing(true)
                  props.onDragImage(img.id)
                }}
                onDragEnd={() => props.onDragImage(null)}
                onClick={() => pick(img)}
              >
                <img src={img.thumb} alt={img.name} draggable={false} />
              </button>
              {!used.has(img.id) && (
                <button
                  className="collage-tile-remove"
                  title={`Remove ${img.name} from this photo's images`}
                  aria-label={`Remove ${img.name}`}
                  onClick={async () => {
                    if (props.photo === null) return
                    if (img.keepOut && !(await confirmWith(`Remove ${img.name}? Its parts marked not to use go with it.`))) return
                    await removeCollageImage(img.id, props.photo)
                    if (armed === img.id) props.onArm(null)
                    await refresh()
                  }}
                >
                  <CloseIcon />
                </button>
              )}
            </div>
          )
        })}
        <button className="collage-tile add" title="Add images (skies, textures…) to lay into this photo" onClick={() => addFiles(null)}>
          +
        </button>
      </div>
      <input ref={input} type="file" accept={imageAccept()} multiple hidden onChange={(e) => {
        void add(e.target.files)
        e.target.value = ''
      }} />
      {/* Auto fill says what to do in its own steps (CollageArrange). */}
      {!(props.hasImage && props.arranging) && <p className="hint-line">{hint}</p>}
      {props.hasImage && !props.otherPhoto && images.length > 0 && !props.arranging && (
        <button
          className="collage-fill-start"
          title="Lays your images into many gaps at once: click the gaps, choose the images, and they are laid in order of warmth, tone or hue, their light and colour evened out. What it fills are ordinary pieces afterwards."
          onClick={() => props.onArranging(true)}
        >
          Auto fill…
        </button>
      )}

      {props.arranging && props.fillBox}
      {collage.pieces.length > 0 && !props.otherPhoto && !props.arranging && (
        <ItemList
          hovered={props.hover?.piece ?? null}
          onHover={(i) => props.onHover(i === null ? null : { piece: i })}
          open={selected !== null && selected < collage.pieces.length ? selected : null}
          onOpen={(i) => {
            // A row open is its piece selected, on the photo too.
            props.onArm(null)
            props.onSelect(i)
            if (i !== null) props.onEditing(true)
          }}
          items={collage.pieces.map((p, i) => {
            const img = collageImageNow(p.image)
            return {
              key: p.id,
              // Its number and colour are the ones on its gaps on the photo.
              name: (
                <>
                  <span className="collage-piece-name" title={img?.name}>{img?.name ?? 'Image not on this computer'}</span>
                  <span className="collage-piece-gaps"> · {gapCount(p.seeds.length)}</span>
                </>
              ),
              icon: (
                <>
                  <span className="collage-num" style={{ background: cssColourOf(i + 1) }} title={`Piece ${i + 1}: the number on its gaps on the photo`}>
                    {i + 1}
                  </span>
                  {img ? (
                    <img className="collage-piece-thumb" src={img.thumb} alt="" draggable={false} />
                  ) : (
                    <span className="collage-piece-thumb" title="This image is not in your images on this computer">
                      ?
                    </span>
                  )}
                </>
              ),
              label: `piece ${i + 1}`,
              ...(props.onDuplicate ? { onDuplicate: () => props.onDuplicate!(i), full: full ? `A collage holds up to ${MAX_COLLAGE_PIECES} pieces` : undefined } : {}),
              actions: [
                {
                  label: 'Split apart',
                  disabled: p.seeds.length < 2,
                  title: 'A piece for each of its gaps, with the same image and settings',
                  onClick: () => props.onSplit(i),
                },
                {
                  label: 'Take out the last gap',
                  disabled: p.seeds.length < 2,
                  title: 'The gap added last goes back to the photo. Option-click a gap on the photo to take out that one.',
                  onClick: () => {
                    props.onPiece(i, { seeds: p.seeds.slice(0, -1) })
                    props.onStatus(`Last gap taken out of piece ${i + 1}: ${gapCount(p.seeds.length - 1)}`)
                  },
                },
                {
                  label: 'Make every piece this size',
                  disabled: collage.pieces.length < 2,
                  title: "Every piece's image at this one's size, once, so their clouds match",
                  onClick: () => props.onMatchSizes(i),
                },
              ],
              onRemove: () => props.onRemove(i),
            }
          })}
        >
          {piece && selected !== null && (
            <>
              <ImageField
                images={images}
                current={piece.image}
                onPick={(img) => {
                  props.onPiece(selected, { image: img.id })
                  props.onStatus(`Piece ${selected + 1}: ${img.name}`)
                }}
                onAdd={() => addFiles(selected)}
              />
              <Slider
                label="Size"
                title="How big this piece's image is, as a share of the photo's width (on the photo: a corner of its box, or scroll over it). New pieces start at the size you last gave one, so they match."
                value={Math.log2(piece.scale)}
                min={-3}
                max={3}
                step={0.01}
                format={(v) => `${Math.round(2 ** v * 100)}%`}
                onChange={(v) => props.onPiece(selected, { scale: 2 ** v }, `collage-size-${piece.id}`)}
              />
              <AngleDial
                look="turn"
                label="Rotation"
                title="Turn the image. On the photo, drag the round knob above its box (Shift for 15° steps)."
                value={piece.rotation ?? 0}
                def={0}
                min={-180}
                max={180}
                step={0.5}
                zero={0}
                onChange={(rotation) => props.onPiece(selected, { rotation }, `collage-turn-${piece.id}`)}
              />
              <div className="row collage-piece-tools">
                <button className={piece.flip ? 'on' : ''} aria-pressed={!!piece.flip} title="The image mirrored left to right" onClick={() => props.onPiece(selected, { flip: !piece.flip })}>
                  Flip
                </button>
                <button title="The image centred on its piece and straight, at its size" onClick={() => props.onFit(selected)}>
                  Recentre
                </button>
              </div>
              <Slider
                label="Opacity"
                value={piece.opacity}
                min={0}
                max={1}
                step={0.01}
                onChange={(opacity) => props.onPiece(selected, { opacity })}
              />
              <Disclosure id="collage-piece-light" title="Light and colour">
                {piece.tint && (
                  <div className="field valued">
                    <span title="Auto fill evened this image's colour with the others it laid in (Even colour)">Colours</span>
                    <div className="segmented">
                      <button
                        className={!piece.tintOff ? 'on' : ''}
                        title="Pulled toward the colour the filled images share, as Auto fill laid it in"
                        onClick={() => {
                          props.onPiece(selected, { tintOff: undefined })
                          props.onStatus(`Piece ${selected + 1}: colours evened with the others`)
                        }}
                      >
                        Evened
                      </button>
                      <button
                        className={piece.tintOff ? 'on' : ''}
                        title="The image's own colours, not evened with the others"
                        onClick={() => {
                          props.onPiece(selected, { tintOff: true })
                          props.onStatus(`Piece ${selected + 1}: the image's own colours`)
                        }}
                      >
                        Image's own
                      </button>
                    </div>
                  </div>
                )}
                <Slider
                  label="Brightness"
                  title="Brighter or darker than what it replaces, in stops"
                  value={piece.brightness}
                  min={-2}
                  max={2}
                  step={0.05}
                  format={stops}
                  onChange={(brightness) => props.onPiece(selected, { brightness })}
                />
                <div className="piece-colour-row">
                  <span className="piece-colour-label">Tint toward</span>
                  <PieceColour piece={piece} onChange={(patch) => props.onPiece(selected, patch)} />
                </div>
                <Slider
                  label="Match light"
                  title="How far the image's brightness is brought to what it replaces, so it sits in the photo's light. None keeps the image's own."
                  value={piece.match}
                  min={0}
                  max={1}
                  step={0.01}
                  format={share}
                  onChange={(match) => props.onPiece(selected, { match })}
                />
                <Slider
                  label="Recipe on it"
                  title="How much of the recipe's light, tone and colour goes on the image, as on the rest of the photo. None keeps the image's own colours; grain, dust and paper go on either way."
                  value={piece.takeLook}
                  min={0}
                  max={1}
                  step={0.01}
                  format={share}
                  onChange={(takeLook) => props.onPiece(selected, { takeLook })}
                />
                <Slider
                  label="Old sky texture"
                  title="How much of the photo's own fine texture (cloud edges, the old sky's mottle) stays on the image. None lays the image in as it is; next to wires the photo always shows a little, so the wires keep their edges."
                  value={piece.detail ?? 0}
                  min={0}
                  max={1}
                  step={0.01}
                  format={share}
                  onChange={(detail) => props.onPiece(selected, { detail })}
                />
              </Disclosure>
              <Disclosure id="collage-piece-edges" title="Edges">
                <Slider
                  label="Reach"
                  title="How far the piece spreads from where you clicked: low keeps to colours like the one clicked, high runs into different ones"
                  value={piece.tolerance}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(tolerance) => props.onPiece(selected, { tolerance })}
                />
                <Slider
                  label="Stop at thin lines"
                  title="How readily thin or broken lines (wires, far branches) stop the piece spreading. Raise it if the piece leaks into the next gap."
                  value={piece.seal}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(seal) => props.onPiece(selected, { seal })}
                />
                <Slider
                  label="Soften"
                  title="Softens the piece's edges where they are not a line: against buildings, hills"
                  value={piece.soften}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(soften) => props.onPiece(selected, { soften })}
                />
                <label
                  className="check-row"
                  title="Fill the patches the piece closes round but did not spread into (blue between clouds, a bright cloud top). A patch a line runs through, like a street lamp, stays in front."
                >
                  <input type="checkbox" checked={piece.fillHoles !== false} onChange={(e) => props.onPiece(selected, { fillHoles: e.target.checked })} />
                  Fill holes inside the piece
                </label>
              </Disclosure>
              <Disclosure id="collage-piece-sky" title="As sky" summary={piece.throughLeaves || (piece.keepLight ?? 0) > 0 ? 'Set up as sky' : ''}>
                <div className="collage-sky">
                  <div className="collage-sky-head">
                    <button
                      className="link"
                      title="Set this piece up to read as the photo's own sky: sky through the leaves filled, the old sky's light kept on it, the photo lit by it, its grain softened, no old cloud texture, and the look over it as over the rest"
                      onClick={() => {
                        props.onPiece(selected, { throughLeaves: true, keepLight: 0.7, relight: 0.5, smooth: 1, detail: 0, takeLook: 1, fillHoles: true })
                        props.onStatus(`Piece ${selected + 1} set up as sky: all of this sky filled, old sky's glow 70%, colour the photo 50%, recipe on it`)
                      }}
                    >
                      Use as sky
                    </button>
                  </div>
                  <label
                    className="check-row"
                    title="Also replace the bits of this sky no click reached: patches beside the piece and specks seen through leaves and branches."
                  >
                    <input type="checkbox" checked={!!piece.throughLeaves} onChange={(e) => props.onPiece(selected, { throughLeaves: e.target.checked })} />
                    Fill all of this sky
                  </label>
                  <Slider
                    label="Old sky's glow"
                    title="How much of the old sky's broad light the image takes on: brighter toward the sun and the horizon, as the photo's own sky was. The image's clouds stay."
                    value={piece.keepLight ?? 0}
                    min={0}
                    max={1}
                    step={0.01}
                    format={share}
                    onChange={(keepLight) => props.onPiece(selected, { keepLight }, `collage-keeplight-${piece.id}`)}
                  />
                  <Slider
                    label="Colour the photo"
                    title="Tints the rest of the photo with the image's colour, as the sky would light it: a warm sky warms the street. Brightness stays."
                    value={piece.relight ?? 0}
                    min={0}
                    max={1}
                    step={0.01}
                    format={share}
                    onChange={(relight) => props.onPiece(selected, { relight }, `collage-relight-${piece.id}`)}
                  />
                  <Slider
                    label="Smooth its grain"
                    title="Softens the image's own grain and noise, so it does not carry a second grain under the recipe's"
                    value={piece.smooth ?? 0}
                    min={0}
                    max={1}
                    step={0.01}
                    format={share}
                    onChange={(smooth) => props.onPiece(selected, { smooth }, `collage-smooth-${piece.id}`)}
                  />
                </div>
              </Disclosure>
            </>
          )}
        </ItemList>
      )}
    </div>
  )
}
