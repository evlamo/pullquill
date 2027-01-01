import { strFromU8 } from 'fflate'

/** fflate unpacks a ZIP without looking at the checksums in it. These two find a file that changed since it was packed. */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let n = 0; n < bytes.length; n++) c = TABLE[(c ^ bytes[n]!) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** The checksum of each file, from the list at the end of a ZIP. Nothing when there is no whole list, as in a file that was cut short. */
export function sumsOf(zip: Uint8Array): Map<string, number> | null {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = zip.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return null
  let count = v.getUint16(end + 10, true)
  let at = end - v.getUint32(end + 12, true)
  // Very large or unusual files say in a second record where the list is.
  if (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const far = Number(v.getBigUint64(end - 12, true))
    if (far + 56 > zip.length || v.getUint32(far, true) !== 0x06064b50) return null
    count = Number(v.getBigUint64(far + 32, true))
    at = Number(v.getBigUint64(far + 48, true))
  }
  const sums = new Map<string, number>()
  for (let n = 0; n < count; n++) {
    if (at < 0 || at + 46 > zip.length || v.getUint32(at, true) !== 0x02014b50) return null
    const [name, extra, note] = [v.getUint16(at + 28, true), v.getUint16(at + 30, true), v.getUint16(at + 32, true)]
    sums.set(strFromU8(zip.subarray(at + 46, at + 46 + name), !(v.getUint16(at + 8, true) & 2048)), v.getUint32(at + 16, true))
    at += 46 + name + extra + note
  }
  return sums
}
