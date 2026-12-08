import { beforeEach, describe, expect, it, vi } from 'vitest'

// Bytes appended to each file, counted (the files are hundreds of MB).
const written = new Map<string, number>()
const ranges: (string | null)[] = []

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, body?: Uint8Array, opts?: { headers: Record<string, string> }) => {
    if (cmd === 'ml_info') return { native: true, gpu: null }
    if (cmd === 'ml_append') {
      const path = decodeURIComponent(opts!.headers['x-path'])
      written.set(path, (written.get(path) ?? 0) + body!.length)
    }
  }),
}))
vi.mock('../../platform/native', () => ({
  isNative: () => true,
  dataDir: async () => '/data',
  readFile: async () => null,
  writeFile: async () => {},
  removeFile: async (path: string) => void written.delete(path),
  // Whole when every byte came: the file's own hash.
  fileSha: async (path: string) => {
    const { PRECISE_FILES } = await import('./models')
    const f = PRECISE_FILES.find((x) => path.endsWith(x.path.split('/').pop()!))!
    return written.get(path) === f.size ? f.sha256 : 'partial'
  },
}))
vi.mock('../../platform/telemetry', () => ({ reportIssue: vi.fn() }))
vi.mock('../../platform/usage', () => ({ track: vi.fn() }))

const CHUNK = new Uint8Array(1 << 20)

/** A body of `size` bytes, from `from`; dropping the connection after `dropAt` bytes, if given. */
function body(size: number, from: number, dropAt?: number): ReadableStream<Uint8Array> {
  let at = from
  return new ReadableStream({
    pull(c) {
      if (dropAt !== undefined && at - from >= dropAt) return c.error(new TypeError('network error'))
      if (at >= size) return c.close()
      const n = Math.min(CHUNK.length, size - at)
      at += n
      c.enqueue(n === CHUNK.length ? CHUNK : CHUNK.subarray(0, n))
    },
  })
}

describe('downloadPrecise', () => {
  beforeEach(() => {
    written.clear()
    ranges.length = 0
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
  })

  it('picks a dropped file up from the last byte written, with a range', async () => {
    const { downloadPrecise, PRECISE_FILES, preciseStore } = await import('./models')
    const big = PRECISE_FILES.find((f) => f.path === 'onnx/model_fp16.onnx')!
    let dropped = false
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const f = PRECISE_FILES.find((x) => url.endsWith(x.path))!
      const range = (init.headers as Record<string, string> | undefined)?.Range ?? null
      if (f === big) ranges.push(range)
      const from = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0
      // The big file drops a third of the way in, once.
      const drop = f === big && !dropped ? ((dropped = true), 160 << 20) : undefined
      return new Response(body(f.size, from, drop), { status: range ? 206 : 200 })
    })
    expect(await downloadPrecise()).toBe(true)
    expect(preciseStore.get()).toEqual({ kind: 'installed', parts: ['find', 'edge'] })
    // Asked again from where it stopped (whole 8 MB pieces written before the drop).
    expect(ranges).toEqual([null, `bytes=${160 << 20}-`])
    expect([...written.values()].reduce((a, b) => a + b, 0)).toBe(PRECISE_FILES.reduce((a, f) => a + f.size, 0))
  })

  it('starts the file again when the server sends it whole', async () => {
    const { downloadPrecise, PRECISE_FILES } = await import('./models')
    const big = PRECISE_FILES.find((f) => f.path === 'onnx/model_fp16.onnx')!
    let dropped = false
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const f = PRECISE_FILES.find((x) => url.endsWith(x.path))!
      if (f === big) ranges.push((init.headers as Record<string, string> | undefined)?.Range ?? null)
      const drop = f === big && !dropped ? ((dropped = true), 64 << 20) : undefined
      // Ranges not honoured: always the whole file, 200.
      return new Response(body(f.size, 0, drop), { status: 200 })
    })
    expect(await downloadPrecise()).toBe(true)
    expect(ranges).toEqual([null, `bytes=${64 << 20}-`])
    expect([...written.entries()].find(([p]) => p.endsWith('model_fp16.onnx'))![1]).toBe(big.size)
  })

  it('does not try again when the server says no', async () => {
    const { downloadPrecise, preciseStore } = await import('./models')
    let asked = 0
    vi.stubGlobal('fetch', async () => {
      asked++
      return new Response(null, { status: 404 })
    })
    expect(await downloadPrecise()).toBe(false)
    expect(asked).toBe(1)
    expect(preciseStore.get()).toEqual({ kind: 'failed', message: 'The download stopped (404).' })
  })
})
