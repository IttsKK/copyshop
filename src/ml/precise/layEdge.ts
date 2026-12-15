import { boxMean } from '../refineEdge'

/**
 * How much BiRefNet's subject must agree with the selection (what both
 * cover over what either does) for its edge to be laid along it. BiRefNet
 * finds the one thing that stands out: asked about a cliff behind a
 * lighthouse, it sees the lighthouse, and its edge would cut the cliff away.
 */
export const EDGE_AGREES = 0.7

/**
 * BiRefNet's edge laid along a selection (`mask`, w × h; `fg`, BiRefNet's
 * logits brought up to that size, above 0 for its subject): within a band
 * of the selection's edge, BiRefNet decides; well inside, the selection
 * stays. Where BiRefNet's subject is another thing than the selection
 * (EDGE_AGREES), the selection is given back as it was.
 */
export function layEdge(mask: Uint8Array, fg: Float32Array, w: number, h: number): Uint8Array {
  let both = 0
  let either = 0
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i] ? 1 : 0
    const b = fg[i] > 0 ? 1 : 0
    both += a & b
    either += a | b
  }
  if (either && both / either < EDGE_AGREES) return mask.slice()
  const r = Math.max(4, Math.round(Math.min(w, h) * 0.03))
  const sum = new Float64Array((w + 1) * (h + 1))
  const near = boxMean(Float32Array.from(mask), w, h, r, new Float32Array(w * h), sum)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = near[i] > 0.999 ? 1 : near[i] > 0 && fg[i] > 0 ? 1 : 0
  return out
}
