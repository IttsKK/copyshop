/**
 * The look's and the streaks' programs built in a worker of their own,
 * waiting for each, so the browser keeps them (see shaderWarmup). One program
 * each time the page asks ('next'), the look first, then the streaks' most
 * used: the page asks only while the person is away from the app, since a
 * build waited for holds the window too. Next launch, the render worker's
 * come back at once.
 */
import { GrainEngine } from './GrainEngine'
import type { LeanKind, LeanVariant } from './streakLean'

const LEAN: [LeanKind, LeanVariant][] = [
  ['table', {}],
  ['trail', {}],
  ['fill', {}],
  ['colour', {}],
  ['lines', {}],
  ['light', {}],
  ['trail', { skip: true }],
  ['fill', { skip: true }],
  ['table', { path: true }],
  ['trail', { path: true }],
  ['fill', { path: true }],
  ['colour', { path: true }],
  ['lines', { path: true }],
  ['light', { path: true }],
  ['trail', { path: true, skip: true }],
  ['fill', { path: true, skip: true }],
]

type Warm = { lookReady: () => boolean; leanState: (kind: LeanKind, v: LeanVariant) => string; dispose: () => void }
let engine: Warm | null = null
let at = -1

self.onmessage = () => {
  let done = false
  try {
    // Not in the background: each build waited for, as only those were kept.
    engine ??= new GrainEngine(new OffscreenCanvas(1, 1)) as unknown as Warm
    if (at < 0) engine.lookReady()
    else engine.leanState(...LEAN[at])
    at++
    done = at >= LEAN.length
  } catch {
    /* nothing kept this time: the render worker builds its own as ever */
    done = true
  }
  if (done) engine?.dispose()
  ;(self as unknown as Worker).postMessage({ done })
}
