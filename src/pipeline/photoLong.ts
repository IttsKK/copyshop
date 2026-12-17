import { decodePhoto } from './decode'

/**
 * A photo's long side in pixels, read from its header where it can be (JPEG's
 * frame header, PNG's IHDR) and otherwise by decoding it. The long side,
 * not the width: a turned photo (EXIF orientation) has the same long side
 * either way. Null when it cannot be read.
 */
export async function photoLongSide(file: Blob, name = ''): Promise<number | null> {
  const head = await headerLongSide(file).catch(() => null)
  if (head) return head
  try {
    const bitmap = await decodePhoto(file, name)
    const long = Math.max(bitmap.width, bitmap.height)
    bitmap.close()
    return long > 0 ? long : null
  } catch {
    return null
  }
}

const HEAD = 512 * 1024

/** The long side from the file's first bytes (JPEG, PNG), or null. */
export async function headerLongSide(file: Blob): Promise<number | null> {
  const buf = new DataView(await file.slice(0, HEAD).arrayBuffer())
  if (buf.byteLength < 24) return null
  if (buf.getUint16(0) === 0xffd8) {
    // JPEG: walk the segments (an EXIF thumbnail inside APP1 is skipped whole) to the frame header.
    let p = 2
    while (p + 9 < buf.byteLength) {
      if (buf.getUint8(p) !== 0xff) return null
      const marker = buf.getUint8(p + 1)
      // Fill bytes and markers with no length.
      if (marker === 0xff) {
        p++
        continue
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        p += 2
        continue
      }
      // SOF0–SOF15, not DHT (C4), JPG (C8) or DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = buf.getUint16(p + 5)
        const w = buf.getUint16(p + 7)
        return w > 0 && h > 0 ? Math.max(w, h) : null
      }
      if (marker === 0xda || marker === 0xd9) return null
      p += 2 + buf.getUint16(p + 2)
    }
    return null
  }
  if (buf.getUint32(0) === 0x89504e47 && buf.getUint32(12) === 0x49484452) {
    const w = buf.getUint32(16)
    const h = buf.getUint32(20)
    return w > 0 && h > 0 ? Math.max(w, h) : null
  }
  return null
}
