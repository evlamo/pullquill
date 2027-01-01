import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate'
import { crc32, sumsOf } from './crc.ts'
import { OpenError } from './types.ts'

export const MAX_FILE = 50 * 1024 * 1024
const MAX_UNPACKED = 200 * 1024 * 1024
const MAX_ENTRIES = 5000
const CHUNK = 256 * 1024

/** Unpacks the entries we want, and stops as soon as a limit is passed. */
export function unpack(bytes: Uint8Array, want: (name: string) => boolean): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>()
  let total = 0
  let entries = 0
  let failure: unknown = null
  let tooBig = false
  const unzip = new Unzip((file) => {
    if (++entries > MAX_ENTRIES) throw new OpenError('This file holds far too many parts to be a book. Your book has not changed.')
    files.set(file.name, new Uint8Array(0))
    if (!want(file.name)) return
    const parts: Uint8Array[] = []
    file.ondata = (err, data, final) => {
      if (err) {
        failure = err
        return
      }
      total += data.length
      if (total > MAX_UNPACKED) {
        tooBig = true
        throw new Error('too big')
      }
      parts.push(data)
      if (final) files.set(file.name, join(parts))
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  unzip.register(UnzipPassThrough)
  try {
    for (let at = 0; at < bytes.length && !tooBig; at += CHUNK) unzip.push(bytes.subarray(at, at + CHUNK), at + CHUNK >= bytes.length)
  } catch (e) {
    if (e instanceof OpenError) throw e
    failure = e
  }
  if (tooBig) throw new OpenError('This file unpacks to more than 200 MB, so it was not opened. Try a version without pictures.')
  // A list at the end that is missing, or a part that changed since it was packed, means other words than the author wrote.
  const sums = sumsOf(bytes)
  if (!sums) failure ??= new Error('no list')
  for (const [name, sum] of sums ?? []) {
    if (!want(name) || name.endsWith('/')) continue
    const data = files.get(name)
    if (data && crc32(data) === sum) continue
    // A picture that is not whole is left out. The words do not need it.
    if (/\.(?:jpe?g|png)$/i.test(name)) files.delete(name)
    else failure ??= new Error(name)
  }
  if (failure || !entries) throw new OpenError('This file is damaged and could not be read. Try saving or exporting it again.')
  return files
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export const utf8 = (b: Uint8Array | undefined): string => (b ? new TextDecoder().decode(b) : '')
