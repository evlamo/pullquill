import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Made } from '../render/make.ts'
import type { BookRec, Doc, Piece } from '../store/model.ts'
import type { Book } from '../text/book.ts'
import { showLine } from '../text/shown.ts'
import { captionFor, kindName, pieceLabel, typeName } from './caption.ts'

/** File names every system accepts. Accents become plain letters. */
export function safeName(t: string, limit = 40): string {
  const s = t.normalize('NFKD').replace(/[̀-ͯ’'‘]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase()
  const cut = s.length > limit ? s.slice(0, limit).replace(/-[^-]*$/, '') : s
  // Windows refuses these names whatever follows them.
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(cut) ? `${cut}-book` : cut || 'untitled'
}

/** Today on the author's own clock. */
export const today = (d = new Date()): string => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')

export function postDate(start: string | undefined, everyDays: number, n: number): string | null {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null
  const d = new Date(`${start}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  d.setUTCDate(d.getUTCDate() + n * Math.max(1, everyDays))
  return d.toISOString().slice(0, 10)
}

export function niceDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))
}

export function baseName(piece: Piece, doc: Doc, book: (id: string) => Book | null, order?: { n: number; date: string | null }): string {
  const rec = doc.books[piece.bookId]!
  const first = piece.lineIds[0] ? doc.lines[piece.lineIds[0]] : undefined
  const words = piece.kind === 'scene' && first ? showLine(first, book(first.bookId)).text : piece.kind.startsWith('series') ? '' : pieceLabel(piece, doc, book, 60)
  const parts = [safeName(rec.title || 'book', 30), ...(piece.kind === 'line' ? [] : [safeName(kindName(piece), 30)]), piece.format, ...(words ? [safeName(words, 30)] : [])]
  if (order) parts.unshift(String(order.n).padStart(2, '0'), ...(order.date ? [order.date] : []))
  return parts.join('_')
}

/** Names for one piece: a single file, or numbered slides. */
export function named(files: Made[], base: string): Made[] {
  return files.map((f) => {
    const ext = f.name.split('.').pop()!
    return { blob: f.blob, name: files.length > 1 ? `${base}_${f.name}` : `${base}.${ext}` }
  })
}

/** A spreadsheet must never run a cell that begins like a formula. */
export function cell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return `"${safe.replaceAll('"', '""')}"`
}

/** Without files, says tells why. */
export interface SetItem { piece: Piece; files: Made[] | null; says?: string }

export async function zipSet(rec: BookRec, items: SetItem[], doc: Doc, book: (id: string) => Book | null): Promise<Blob> {
  const zip: Zippable = {}
  const rows = [['Post', 'Date', 'Type', 'Files', 'Words', 'Caption'].map(cell).join(',')]
  const captions: string[] = []
  const plan: string[] = [rec.title ? `${rec.title}: what to post, in order` : 'What to post, in order', '']
  let n = 0
  for (const it of items) {
    n++
    const date = postDate(rec.startDate, rec.everyDays, n - 1)
    const base = baseName(it.piece, doc, book, { n, date })
    const files = it.files ? named(it.files, base) : []
    const many = files.length > 1
    for (const f of files) {
      const path = many ? `${base}/${f.name}` : f.name
      // Pictures and video are already packed tight, so they are only stored.
      zip[path] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }]
    }
    const caption = captionFor(it.piece, doc, book)
    const where = files.length ? (many ? `${base}/ (${files.length} slides)` : files[0]!.name) : `Not made. ${it.says ?? 'Try this one again in the app.'}`
    rows.push([String(n), date ?? '', typeName(it.piece), where, pieceLabel(it.piece, doc, book, 90), caption].map(cell).join(','))
    captions.push(`${n}. ${where}${date ? `\n${niceDate(date)}` : ''}\n\n${caption}\n`)
    plan.push(`${n}. ${date ? `${niceDate(date)}: ` : ''}${typeName(it.piece)}. ${pieceLabel(it.piece, doc, book, 90)}\n   ${where}`)
  }
  plan.push('', 'The videos are silent on purpose. Add a sound in the app where you post,', 'and check that app’s music rules for promotion.')
  zip['captions.txt'] = strToU8(captions.join('\n----------\n\n'))
  zip['what-to-post.txt'] = strToU8(plan.join('\n') + '\n')
  zip['what-to-post.csv'] = strToU8('﻿' + rows.join('\r\n') + '\r\n')
  return new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
