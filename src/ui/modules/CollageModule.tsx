import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { coverPlacement, pieceMaps } from '../../engine/collage'
import { type CollageArrange, type CollageParams, type CollagePiece, DEFAULT_COLLAGE, MAX_COLLAGE_PIECES } from '../../engine/types'
import { collageImageNow } from '../../storage/collageImages'
import { CollagePanel } from '../CollagePanel'
import { Module } from '../controls'
import type { LoadedImage } from '../loadedImage'
import type { CollageHover } from '../CollageOverlay'

interface Props {
  /** Auto fill, while it is set up: in place of the pieces. */
  fillBox: ReactNode
  collage: CollageParams
  image: LoadedImage | null
  collageHere: boolean
  selectedPiece: number | null
  armedImage: string | null
  setArmedImage: Dispatch<SetStateAction<string | null>>
  setDraggingImage: (id: string | null) => void
  setSelectedPiece: Dispatch<SetStateAction<number | null>>
  markMoving: () => void
  setPiece: (i: number, patch: Partial<CollagePiece>, step?: string | null) => void
  matchSizes: (i: number) => void
  setCollage: (next: CollageParams, step?: string | null) => void
  editCollage: (on: boolean) => void
  setStatus: Dispatch<SetStateAction<string | null>>
  setError: Dispatch<SetStateAction<string | null>>
  arranging: boolean
  startArranging: (on: boolean) => void
  arrangeNow: CollageArrange
  arranged: boolean
  setArrange: (a: CollageArrange, run: boolean, step?: string | null) => void
  onSplit: (i: number) => void
  hover: CollageHover | null
  onHover: (hover: CollageHover | null) => void
}

/** Collage: pieces from other photos placed into this one. */
export function CollageModule({ fillBox, collage, image, collageHere, selectedPiece, armedImage, setArmedImage, setDraggingImage, setSelectedPiece, markMoving, setPiece, matchSizes, setCollage, editCollage, setStatus, setError, arranging, startArranging, arrangeNow, arranged, setArrange, onSplit, hover, onHover }: Props) {
  return (
    <Module
      id="collage"
      title="Collage"
    >
      <CollagePanel
        fillBox={fillBox}
        collage={collage}
        hasImage={!!image}
        photo={image?.seed ?? null}
        otherPhoto={!!image && collage.pieces.length > 0 && !collageHere}
        selected={selectedPiece}
        armed={armedImage}
        onArm={setArmedImage}
        onDragImage={setDraggingImage}
        onSelect={setSelectedPiece}
        onPiece={(i, patch, step) => {
          if ('scale' in patch || 'rotation' in patch) markMoving()
          setPiece(i, patch, step ?? null)
        }}
        onMatchSizes={matchSizes}
        onFit={(i) => {
          const p = collage.pieces[i]
          const maps = p && image ? pieceMaps(image.seed, p) : null
          const img = p ? collageImageNow(p.image) : null
          if (!p || !maps || !img || !image) return
          const fit = coverPlacement(maps, img.bitmap, image.size)
          setPiece(i, { x: fit.x, y: fit.y, rotation: 0 })
        }}
        onDuplicate={(i) => {
          if (collage.pieces.length >= MAX_COLLAGE_PIECES) return
          setCollage({ ...collage, pieces: [...collage.pieces.slice(0, i + 1), structuredClone(collage.pieces[i]), ...collage.pieces.slice(i + 1)] })
          setSelectedPiece(i + 1)
        }}
        onRemove={(i) => {
          setCollage({ ...collage, pieces: collage.pieces.filter((_, j) => j !== i) })
          setSelectedPiece(null)
        }}
        onClear={() => {
          setCollage(DEFAULT_COLLAGE)
          setSelectedPiece(null)
        }}
        onEditing={editCollage}
        onStatus={setStatus}
        onError={setError}
        arranging={arranging}
        onArranging={startArranging}
        arrange={arrangeNow}
        arranged={arranged}
        onArrange={setArrange}
        onSplit={onSplit}
        hover={hover}
        onHover={onHover}
      />
    </Module>
  )
}
