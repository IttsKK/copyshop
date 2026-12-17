import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A computer and a phone linked through a stand-in for copyshop's server
 * (the /v1/links routes, in memory), each with its own storage.
 */

type Side = 'phone' | 'computer'
const stores: Record<Side, Map<string, Map<string, unknown>>> = { phone: new Map(), computer: new Map() }
let side: Side = 'computer'
const storeOf = (name: string) => {
  const all = stores[side]
  if (!all.has(name)) all.set(name, new Map())
  return all.get(name)!
}

vi.mock('../storage/db', () => ({
  EDIT_STORE: 'edits',
  COLLAGE_STORE: 'collage',
  META_STORE: 'meta',
  PART_STORE: 'parts',
  newId: (p: string) => `${p}-${Math.random().toString(36).slice(2)}`,
  getAll: async (store: string) => [...storeOf(store).values()].map((v) => structuredClone(v)),
  get: async (store: string, id: string) => structuredClone(storeOf(store).get(id)),
  put: async (store: string, rec: { id: string }) => void storeOf(store).set(rec.id, rec),
  remove: async (store: string, id: string) => void storeOf(store).delete(id),
}))
vi.mock('../storage/photoEdits', () => ({ onEditSaved: () => () => undefined, noteEditMark: () => undefined }))
const written: { path: string; size: number }[] = []
vi.mock('../platform/native', () => ({
  isNative: () => true,
  joinPath: (a: string, b: string) => `${a}/${b}`,
  listDir: async () => written.map((w) => ({ name: w.path.split('/').pop()!, isFile: true })),
  makeDir: async () => undefined,
  photoStats: async (paths: string[]) => paths.map((path) => ({ path, name: path.split('/').pop(), size: 1, modified: 1 })),
  writeFile: async (path: string, blob: Blob) => void written.push({ path, size: blob.size }),
}))
vi.mock('@tauri-apps/api/path', () => ({ pictureDir: async () => '/Users/me/Pictures', homeDir: async () => '/Users/me' }))
const library = { folders: [] as { path: string; name: string }[], current: ':recent' }
vi.mock('../storage/library', () => ({
  loadLibrary: async () => library,
  saveLibrary: async (lib: typeof library) => void Object.assign(library, lib),
  rememberSha: async () => undefined,
  // A photo's SHA-256 as its name, and its bytes as a few of them: enough to send it.
  shaOf: async (f: { name: string }) => `sha-${f.name}`,
  readPhoto: async (f: { name: string }) => new Blob([new TextEncoder().encode(f.name)]),
}))

// The server's link routes, in memory.
const server = new Map<string, Uint8Array<ArrayBuffer>>()
vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
  const path = new URL(url).pathname.split('/').filter(Boolean)
  if (path[1] !== 'links') return new Response(null, { status: 404 })
  const [, , link, box, msg] = path
  const method = init.method ?? 'GET'
  if (!box && method === 'DELETE') {
    for (const k of [...server.keys()]) if (k.startsWith(`${link}/`)) server.delete(k)
    return new Response(null, { status: 204 })
  }
  if (!msg) {
    const messages = [...server.keys()].filter((k) => k.startsWith(`${link}/${box}/`)).map((k) => k.split('/')[2]).sort()
    return Response.json({ messages })
  }
  const key = `${link}/${box}/${msg}`
  if (method === 'PUT') {
    server.set(key, init.body as Uint8Array<ArrayBuffer>)
    return new Response(null, { status: 201 })
  }
  if (method === 'DELETE') {
    server.delete(key)
    return new Response(null, { status: 204 })
  }
  const body = server.get(key)
  return body ? new Response(body) : new Response(null, { status: 404 })
})

const { sealMessage, openMessage, newLink, newPhoneId, isNewer, sendMessage, readBox, phoneBox, COMPUTER_BOX } = await import('./link')
const computer = await import('./linkComputer')

const asComputer = async <T>(fn: () => Promise<T>): Promise<T> => {
  side = 'computer'
  return fn()
}

describe('the computer and a linked phone', () => {
  beforeEach(() => {
    stores.phone.clear()
    stores.computer.clear()
    server.clear()
    written.length = 0
    library.folders = []
  })

  it('seals each message so only the link opens it', async () => {
    const link = newLink()
    const blob = new Blob([new Uint8Array([9, 8, 7])])
    const sealed = await sealMessage({ kind: 'photo', from: 'p', sha: 'abc', name: 'a.jpg', blob, edit: { updatedAt: 3 } }, link.key)
    const back = await openMessage(sealed, link.key)
    expect(back).toMatchObject({ kind: 'photo', sha: 'abc', name: 'a.jpg', edit: { updatedAt: 3 } })
    expect(new Uint8Array(await (back as { blob: Blob }).blob.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]))
    await expect(openMessage(sealed, newLink().key)).rejects.toThrow()
  })

  it('keeps the edit changed last', () => {
    expect(isNewer({ updatedAt: 2 }, { updatedAt: 1 })).toBe(true)
    expect(isNewer({ updatedAt: 1 }, { updatedAt: 2 })).toBe(false)
  })

  it('hears a phone, sends it photos, and saves what it sends in From phone', async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['s1'] })
    await asComputer(() => computer.checkPhones())
    const phones = await asComputer(() => computer.linkedPhones())
    expect(phones.map((p) => p.name)).toEqual(['iPhone'])

    await asComputer(async () => {
      const { put } = await import('../storage/db')
      await put('edits', { id: 'mac-1', doc: { blend: 1 }, thumb: 'data:big', updatedAt: 100 })
      await computer.sendToLinkedPhone(phoneId, [{ sha: 'mac-1', name: 'a.jpg', blob: new Blob([new Uint8Array(5)]) }], () => undefined)
    })
    const got: unknown[] = []
    await readBox(link, phoneBox(phoneId), async (m) => void got.push(m))
    expect(got).toMatchObject([{ kind: 'photo', sha: 'mac-1', edit: { doc: { blend: 1 }, updatedAt: 100 } }])
    expect((got[0] as { edit: object }).edit).not.toHaveProperty('thumb')

    await sendMessage(link, COMPUTER_BOX, { kind: 'photo', from: phoneId, sha: 'p1', name: 'IMG_1.jpg', blob: new Blob([new Uint8Array(7)]), edit: { doc: { blend: 2 }, updatedAt: 200 } })
    await asComputer(() => computer.checkPhones())
    expect(written).toEqual([{ path: '/Users/me/Pictures/copyshop/From phone/IMG_1.jpg', size: 7 }])
    expect(library.folders).toEqual([{ path: '/Users/me/Pictures/copyshop/From phone', name: 'From phone' }])
    expect(stores.computer.get('edits')?.get('p1')).toMatchObject({ doc: { blend: 2 }, updatedAt: 200 })

    // An older edit is left; a phone that said bye is not heard.
    await sendMessage(link, COMPUTER_BOX, { kind: 'edit', from: phoneId, sha: 'p1', edit: { doc: { blend: 'old' }, updatedAt: 150 } })
    await sendMessage(link, COMPUTER_BOX, { kind: 'bye', from: phoneId })
    await sendMessage(link, COMPUTER_BOX, { kind: 'edit', from: phoneId, sha: 'p1', edit: { doc: { blend: 'late' }, updatedAt: 900 } })
    await asComputer(() => computer.checkPhones())
    expect(stores.computer.get('edits')?.get('p1')).toMatchObject({ doc: { blend: 2 } })
    expect(await asComputer(() => computer.linkedPhones())).toEqual([])
    expect(server.size).toBe(0)
  })

  it("stops keeping a photo in step when the phone says it removed it", async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['a', 'b'] })
    await asComputer(() => computer.checkPhones())
    const sharedNow = () => [...((stores.computer.get('meta')?.get(`phone-shared:${phoneId}`) as { shas: string[] } | undefined)?.shas ?? [])].sort()
    expect(sharedNow()).toEqual(['a', 'b'])
    await sendMessage(link, COMPUTER_BOX, { kind: 'drop', from: phoneId, shas: ['a'] })
    await asComputer(() => computer.checkPhones())
    expect(sharedNow()).toEqual(['b'])
  })

  it("sends the open photo's edit once it closes, the last one only", async () => {
    const { photoOpen } = await import('./editOpen')
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['a'] })
    await asComputer(() => computer.checkPhones())
    const out = computer.editsOutForTest
    out.reset()
    const { put } = await import('../storage/db')
    const box = () => [...server.keys()].filter((k) => k.startsWith(`${link.id}/${phoneBox(phoneId)}/`))
    vi.useFakeTimers()
    try {
      photoOpen('a')
      for (const blend of [1, 2, 3]) {
        await asComputer(async () => {
          await put('edits', { id: 'a', doc: { blend }, updatedAt: blend })
          await out.editChanged('a')
        })
        await vi.advanceTimersByTimeAsync(10_000)
      }
      // A check while it's open leaves it: still being worked on.
      await asComputer(() => computer.checkPhones())
      expect(box()).toEqual([])
      photoOpen(null)
      await asComputer(async () => out.closed('a'))
      await vi.advanceTimersByTimeAsync(3000)
      await vi.waitFor(() => expect(box()).toHaveLength(1))
      // Opened again and changed, then the app put away: the newer takes the unread one's place.
      photoOpen('a')
      await asComputer(async () => {
        await put('edits', { id: 'a', doc: { blend: 4 }, updatedAt: 4 })
        await out.editChanged('a')
        await out.sendEditsOut(true)
      })
      // A thumbnail saved after is not a change.
      await asComputer(async () => {
        await put('edits', { id: 'a', doc: { blend: 4 }, thumb: 'x', updatedAt: 4 })
        await out.editChanged('a')
        await out.sendEditsOut(true)
      })
      const got: unknown[] = []
      await readBox(link, phoneBox(phoneId), async (m) => void got.push(m))
      expect(got).toMatchObject([{ kind: 'edit', sha: 'a', edit: { doc: { blend: 4 } } }])
    } finally {
      photoOpen(null)
      vi.useRealTimers()
    }
  })

  it('sends a post before the photos the phone has not got, so it shows coming there', async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['sha-a.jpg'] })
    await asComputer(() => computer.checkPhones())
    const file = (name: string) => ({ name, path: `/set 12/${name}`, size: 1, modified: 1 })
    await asComputer(() => computer.sendPostToPhone(phoneId, { id: 'post_2', name: 'Post' }, [file('b.jpg'), file('a.jpg')], () => undefined, new AbortController().signal))
    const got: { kind: string; sha?: string; shas?: string[] }[] = []
    await readBox(link, phoneBox(phoneId), async (m) => void got.push(m as never))
    expect(got.map((m) => m.kind)).toEqual(['post', 'photo'])
    expect(got[0]).toMatchObject({ shas: ['sha-b.jpg', 'sha-a.jpg'] })
    expect(got[1].sha).toBe('sha-b.jpg')
  })

  it('sends the Collage images an edit uses ahead of it, once, to a phone that has the photo already too', async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['sha-a.jpg'] })
    await asComputer(() => computer.checkPhones())
    const sky = 'img_0123456789abcdef01234567'
    const piece = (id: string) => ({ id, image: sky, seeds: [{ x: 0.5, y: 0.2 }] })
    const collage = (on: boolean) => ({ blend: { effects: { collage: { enabled: on, photo: 1, pieces: [piece('p1'), piece('p2')] } } } })
    await asComputer(async () => {
      const { put } = await import('../storage/db')
      await put('collage', { id: sky, name: 'sky.jpg', blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }), width: 1200, height: 900, createdAt: 1, keepOut: { w: 2, h: 1, at: 5, data: new Uint8Array([1, 0]) } })
      await put('edits', { id: 'sha-a.jpg', doc: collage(true), updatedAt: 10 })
      await put('edits', { id: 'sha-b.jpg', doc: collage(true), updatedAt: 10 })
      await put('edits', { id: 'sha-c.jpg', doc: collage(false), updatedAt: 10 })
    })
    const file = (name: string) => ({ name, path: `/set 13/${name}`, size: 1, modified: 1 })
    await asComputer(() => computer.sendPostToPhone(phoneId, { id: 'post_3', name: 'Post' }, [file('a.jpg'), file('b.jpg'), file('c.jpg')], () => undefined, new AbortController().signal))
    const got: { kind: string; sha?: string; image?: string; name?: string; blob?: Blob; keepOut?: unknown }[] = []
    await readBox(link, phoneBox(phoneId), async (m) => void got.push(m as never))
    // For the photo there already, before the post; the one image once; none for a collage turned off.
    expect(got.map((m) => m.kind)).toEqual(['collage', 'post', 'photo', 'photo'])
    expect(got[0]).toMatchObject({ image: sky, name: 'sky.jpg', keepOut: { w: 2, h: 1, at: 5, data: btoa(String.fromCharCode(1, 0)) } })
    expect(new Uint8Array(await got[0].blob!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('sends a post: the post in its order and the photos the phone has not got; sent again, it takes the unread one back', async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['sha-a.jpg'] })
    await asComputer(() => computer.checkPhones())
    const file = (name: string) => ({ name, path: `/set 11/${name}`, size: 1, modified: 1 })
    const post = { id: 'post_1', name: 'Post' }
    await asComputer(() => computer.sendPostToPhone(phoneId, post, [file('b.jpg'), file('a.jpg')], () => undefined, new AbortController().signal))
    await asComputer(() => computer.sendPostToPhone(phoneId, { ...post, name: 'Final' }, [file('a.jpg'), file('b.jpg')], () => undefined, new AbortController().signal))
    const got: { kind: string; sha?: string; name?: string; shas?: string[] }[] = []
    await readBox(link, phoneBox(phoneId), async (m) => void got.push(m as never))
    expect(got.map((m) => m.kind)).toEqual(['photo', 'post'])
    expect(got[0].sha).toBe('sha-b.jpg')
    expect(got[1]).toMatchObject({ kind: 'post', id: 'post_1', name: 'Final', shas: ['sha-a.jpg', 'sha-b.jpg'] })
  })

  it('reads a box that filled up in order, a few at a time, and empties it', async () => {
    const link = newLink()
    const box = phoneBox('p')
    for (let k = 0; k < 20; k++) await sendMessage(link, box, { kind: 'edit', from: 'c', sha: `s${k}`, edit: { updatedAt: k } })
    const order: string[] = []
    const left: number[] = []
    let inFlight = 0
    let most = 0
    const fetchWas = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      inFlight++
      most = Math.max(most, inFlight)
      await new Promise((r) => setTimeout(r, 2))
      try {
        return await fetchWas(url, init)
      } finally {
        inFlight--
      }
    })
    try {
      await readBox(link, box, async (m) => void order.push((m as { sha: string }).sha), undefined, (n) => left.push(n))
    } finally {
      vi.stubGlobal('fetch', fetchWas)
    }
    expect(order).toEqual(Array.from({ length: 20 }, (_, k) => `s${k}`))
    expect(left[0]).toBe(20)
    expect(left[left.length - 1]).toBe(0)
    expect(most).toBeGreaterThan(2)
    expect([...server.keys()].filter((k) => k.includes(`/${box}/`))).toEqual([])
  })

  it('tells the open photo once, the last edit, for many waiting from a phone', async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', shas: ['p1'] })
    await asComputer(() => computer.checkPhones())
    // Five changes made on the phone while this computer was off.
    for (let k = 1; k <= 5; k++) await sendMessage(link, COMPUTER_BOX, { kind: 'edit', from: phoneId, sha: 'p1', edit: { doc: { blend: k }, updatedAt: 100 + k } })
    const told: unknown[] = []
    const off = computer.onPhoneLink((e) => {
      if (e.kind === 'edit') told.push(structuredClone(stores.computer.get('edits')?.get(e.sha)))
    })
    await asComputer(() => computer.checkPhones())
    off()
    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({ doc: { blend: 5 }, updatedAt: 105 })
  })

  it('moves the single link kept before over, phones and all', async () => {
    const old = newLink()
    side = 'computer'
    storeOf('meta').set('phone-link', { id: 'phone-link', link: old, phones: [{ id: 'ph-1', name: 'iPhone', linkedAt: 1 }] })
    expect(await computer.phoneLink()).toEqual(old)
    expect((await computer.linkedPhones()).map((p) => p.name)).toEqual(['iPhone'])
    expect(storeOf('meta').has('phone-link')).toBe(false)
    expect(storeOf('meta').get('phone-links')).toMatchObject({ links: [{ link: old, own: true }] })
  })

  it('adopts a link a phone made, picks up its photos at once, and keeps its purchase', async () => {
    // The phone made the link (Open on computer) and left its hello and photos in the computer's box.
    const theirs = newLink()
    const phoneId = newPhoneId()
    await sendMessage(theirs, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone', phonePurchase: '2000001234' })
    for (const n of [1, 2, 3])
      await sendMessage(theirs, COMPUTER_BOX, { kind: 'photo', from: phoneId, sha: `ph-${n}`, name: `IMG_${n}.jpg`, blob: new Blob([new Uint8Array(n)]), edit: null })
    const own = await asComputer(() => computer.phoneLink())
    const events: { kind: string; count?: number; phone?: string }[] = []
    const off = computer.onPhoneLink((e) => events.push(e))
    expect(await asComputer(() => computer.adoptLink(theirs))).toEqual({ added: true, photos: 3 })
    off()
    expect(written.map((w) => w.path.split('/').pop())).toEqual(['IMG_1.jpg', 'IMG_2.jpg', 'IMG_3.jpg'])
    expect(events).toContainEqual({ kind: 'photos', count: 3, phone: 'iPhone', folder: '/Users/me/Pictures/copyshop/From phone' })
    expect(await asComputer(() => computer.phonePurchase())).toBe('2000001234')
    // Adopted again (the address opened twice): nothing new.
    expect(await asComputer(() => computer.adoptLink(theirs))).toEqual({ added: false, photos: 0 })

    // Its own link still works beside it: phones from both are listed, and each is sent to on its own link.
    const other = newPhoneId()
    await sendMessage(own, COMPUTER_BOX, { kind: 'hello', from: other, name: 'iPad' })
    await asComputer(() => computer.checkPhones())
    expect((await asComputer(() => computer.linkedPhones())).map((p) => p.name).sort()).toEqual(['iPad', 'iPhone'])
    await asComputer(() => computer.sendToLinkedPhone(phoneId, [{ sha: 'mac-9', name: 'a.jpg', blob: new Blob([new Uint8Array(2)]) }], () => undefined))
    const got: unknown[] = []
    await readBox(theirs, phoneBox(phoneId), async (m) => void got.push(m))
    expect(got).toMatchObject([{ kind: 'photo', sha: 'mac-9' }])

    // Unlinking lets go of every link: each phone is left a goodbye in its own box (all that's left); the purchase is still known.
    await asComputer(() => computer.unlinkPhones())
    expect(await asComputer(() => computer.linkedPhones())).toEqual([])
    expect([...server.keys()].length).toBe(2)
    expect([...server.keys()].every((k) => k.includes('/p-'))).toBe(true)
    expect(await asComputer(() => computer.phonePurchase())).toBe('2000001234')
    expect(await asComputer(() => computer.phoneLink())).not.toEqual(own)
  })

  it('unlinks one phone and leaves the others linked', async () => {
    // One phone on a link it made, one on this computer's own.
    const theirs = newLink()
    const iphone = newPhoneId()
    await sendMessage(theirs, COMPUTER_BOX, { kind: 'hello', from: iphone, name: 'iPhone' })
    await asComputer(() => computer.adoptLink(theirs))
    const own = await asComputer(() => computer.phoneLink())
    const ipad = newPhoneId()
    await sendMessage(own, COMPUTER_BOX, { kind: 'hello', from: ipad, name: 'iPad' })
    await asComputer(() => computer.checkPhones())
    expect((await asComputer(() => computer.linkedPhones())).map((p) => p.name).sort()).toEqual(['iPad', 'iPhone'])

    await asComputer(() => computer.unlinkPhone(ipad))
    expect((await asComputer(() => computer.linkedPhones())).map((p) => p.name)).toEqual(['iPhone'])
    const told: unknown[] = []
    await readBox(own, phoneBox(ipad), async (m) => void told.push(m))
    expect(told).toMatchObject([{ kind: 'bye' }])
    // The other is still sent to, and this computer's own link (its code) stays.
    expect(await asComputer(() => computer.phoneLink())).toEqual(own)
    await asComputer(() => computer.sendToLinkedPhone(iphone, [{ sha: 'mac-1', name: 'a.jpg', blob: new Blob([new Uint8Array(2)]) }], () => undefined))
    const got: unknown[] = []
    await readBox(theirs, phoneBox(iphone), async (m) => void got.push(m))
    expect(got).toMatchObject([{ kind: 'photo', sha: 'mac-1' }])

    // The last one unlinked: the link it made goes too.
    await asComputer(() => computer.unlinkPhone(iphone))
    expect(await asComputer(() => computer.linkedPhones())).toEqual([])
    expect((storeOf('meta').get('phone-links') as { links: { own?: boolean }[] }).links).toMatchObject([{ own: true }])
  })

  it("takes photos on a phone's own link before its hello, and lets the link go when the phone leaves", async () => {
    const theirs = newLink()
    const phoneId = newPhoneId()
    await sendMessage(theirs, COMPUTER_BOX, { kind: 'photo', from: phoneId, sha: 'early', name: 'IMG_9.jpg', blob: new Blob([new Uint8Array(4)]), edit: null })
    await asComputer(() => computer.adoptLink(theirs))
    expect(written).toHaveLength(1)
    expect((await asComputer(() => computer.linkedPhones())).map((p) => p.name)).toEqual(['phone'])
    await sendMessage(theirs, COMPUTER_BOX, { kind: 'bye', from: phoneId })
    await asComputer(() => computer.checkPhones())
    expect(await asComputer(() => computer.linkedPhones())).toEqual([])
    expect(storeOf('meta').get('phone-links')).toMatchObject({ links: [] })
  })

  it('moves a phone to the link it says hello on', async () => {
    const theirs = newLink()
    const phoneId = newPhoneId()
    await sendMessage(theirs, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone' })
    await asComputer(() => computer.adoptLink(theirs))
    // Later it scans this computer's code: one phone, on the computer's own link.
    const own = await asComputer(() => computer.phoneLink())
    await sendMessage(own, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone' })
    await asComputer(() => computer.checkPhones())
    expect(await asComputer(() => computer.linkedPhones())).toHaveLength(1)
    const rec = storeOf('meta').get('phone-links') as { links: { own?: boolean }[] }
    expect(rec.links).toHaveLength(1)
    expect(rec.links[0].own).toBe(true)
  })

  it("keeps a phone's saved presets, sends its own, and tells the phone of one removed", async () => {
    const link = await asComputer(() => computer.phoneLink())
    const phoneId = newPhoneId()
    await sendMessage(link, COMPUTER_BOX, { kind: 'hello', from: phoneId, name: 'iPhone' })
    const border = { blend: { border: { width: 0.08 } as never, modules: { border: true } as never } }
    await sendMessage(link, COMPUTER_BOX, {
      kind: 'presets',
      from: phoneId,
      presets: [
        { id: 'mp-1', kind: 'border', name: 'White wide', data: border, updatedAt: 50 },
        // Not a desktop module's: left.
        { id: 'mp-2', kind: 'exposure' as never, name: 'x', data: border, updatedAt: 50 },
      ],
    })
    await asComputer(() => computer.checkPhones())
    expect([...storeOf('parts').values()]).toMatchObject([{ id: 'mp-1', kind: 'border', name: 'White wide', updatedAt: 50 }])

    // One saved here goes to the phone with the phone's own.
    await asComputer(async () => {
      const { savePart } = await import('../storage/parts')
      await savePart('grain', 'Fine', { blend: { amount: 0.3 } })
      await computer.presetsOutForTest.sendPresets()
    })
    const sent = async () => {
      const got: { kind: string; presets?: { id: string; name: string; gone?: true }[] }[] = []
      for (const id of (await (await fetch(`https://x/v1/links/${link.id}/${phoneBox(phoneId)}`)).json()).messages as string[]) {
        const raw = new Uint8Array(await (await fetch(`https://x/v1/links/${link.id}/${phoneBox(phoneId)}/${id}`)).arrayBuffer())
        got.push((await openMessage(raw, link.key)) as never)
      }
      return got.filter((m) => m.kind === 'presets')
    }
    let out = await sent()
    expect(out).toHaveLength(1)
    expect(out[0].presets!.map((p) => p.name).sort()).toEqual(['Fine', 'White wide'])

    // Nothing changed: nothing more goes.
    await asComputer(() => computer.presetsOutForTest.sendPresets())
    expect(await sent()).toHaveLength(1)

    // Removed here: the list goes again, in place of the one unread, saying so.
    await asComputer(async () => {
      const { deletePart } = await import('../storage/parts')
      await deletePart('mp-1')
      await computer.presetsOutForTest.sendPresets()
    })
    out = await sent()
    expect(out).toHaveLength(1)
    expect(out[0].presets!.find((p) => p.id === 'mp-1')).toMatchObject({ gone: true })

    // An older copy from the phone doesn't bring it back.
    await sendMessage(link, COMPUTER_BOX, { kind: 'presets', from: phoneId, presets: [{ id: 'mp-1', kind: 'border', name: 'White wide', data: border, updatedAt: 50 }] })
    await asComputer(() => computer.checkPhones())
    expect(storeOf('parts').has('mp-1')).toBe(false)
  })
})
