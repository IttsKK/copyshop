import { describe, expect, it } from 'vitest'
import { newPhonePairing, openManifest, openPhoto, pairingText, parsePairing, sealManifest, sealPhoto } from './phone'

describe('sending to the phone', () => {
  it('reads its own code back, from a link or pasted text', () => {
    const p = newPhonePairing()
    expect(parsePairing(pairingText(p))).toEqual(p)
    expect(parsePairing(`  ${p.id}.${p.key}\n`)).toEqual(p)
    expect(parsePairing('https://example.com/nothing')).toBeNull()
  })
  it('seals the manifest and a photo so only the key opens them', async () => {
    const p = newPhonePairing()
    const manifest = { version: 1 as const, sentAt: 1, license: 'KEY', photos: [{ sha: 'abc', name: 'a.jpg', size: 3 }] }
    expect(await openManifest(await sealManifest(manifest, p.key), p.key)).toMatchObject(manifest)
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })
    const sealed = await sealPhoto({ sha: 'abc', name: 'a.jpg', blob, edit: { name: 'a.jpg', updatedAt: 5 } }, p.key)
    const back = await openPhoto(sealed, p.key)
    expect(back.sha).toBe('abc')
    expect(new Uint8Array(await back.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect(back.edit).toMatchObject({ id: 'abc', updatedAt: 5 })
    await expect(openPhoto(sealed, newPhonePairing().key)).rejects.toThrow()
  })
})
