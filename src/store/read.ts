import { strFromU8, unzipSync } from 'fflate'
import { LOOKS } from '../looks/index.ts'
import { crc32, sumsOf } from '../text/crc.ts'
import type { BookText } from '../text/types.ts'
import { tidyDoc } from './db.ts'
import { indexBook } from '../text/book.ts'
import { SCHEMA, titleOf, type BookRec, type Doc, type Line, type Piece, type Series, type Settings } from './model.ts'

/**
 * Reads a backup and changes nothing. Every field is either what it should be or the whole file is refused, with the
 * reason. Nothing is cut, filled in or left empty. Fields it does not know are left out, such as the unlock codes and
 * the free chapter in backups from before Pullquill was free. A manuscript or a cover that is not whole is left out, and the restore names it.
 */

export const APP = 'pullquill-backup'
export interface Backup {
  doc: Doc
  settings: Partial<Settings>
  /** By book. */
  texts: Map<string, BookText>
  /** By key. */
  covers: Map<string, Blob>
  made?: string
  missingCovers: Set<string>
  /** The manuscripts the backup was made with, when it says so. */
  listed: string[] | null
}

/** Why a file is refused, in words for the author. */
export class Bad extends Error {}
const DAMAGED = 'This backup is damaged, so it was not restored. Nothing was changed. Use another copy of it, or an older backup.'
const wrong = (what: string): never => { throw new Bad(`Part of this backup is damaged: ${what}. Nothing was changed.`) }

export async function readBackup(file: Blob): Promise<Backup> {
  if (file.size > 500 * 1024 * 1024) throw new Bad('This file is over 500 MB, so it was not opened.')
  const files = unzip(new Uint8Array(await file.arrayBuffer()))
  const main = files.get('backup.json')
  if (main === undefined) throw new Bad('This ZIP is not a Pullquill backup. The set you download has a different use.')
  let raw: Any
  try {
    raw = JSON.parse(strFromU8(main ?? new Uint8Array(0))) as Any
  } catch {
    throw new Bad(DAMAGED)
  }
  if (!isObj(raw) || raw.app !== APP) throw new Bad('This ZIP is not a Pullquill backup.')
  if (!int(raw.schema)) wrong('its version is not a number')
  if ((raw.schema as number) > SCHEMA) throw new Bad('This backup came from a newer version of Pullquill. Reload the page to update, then try again.')
  if (raw.texts !== undefined && !ids(raw.texts)) wrong('the list of manuscripts is not a list')
  const doc = readDoc(isObj(raw.doc) ? raw.doc : wrong('the shelf is missing'))
  const settings = raw.settings === undefined ? {} : read<Partial<Settings>>(isObj(raw.settings) ? raw.settings : wrong('the settings are not a list of settings'), SETTINGS, 'the settings')
  const texts = new Map<string, BookText>()
  const covers = new Map<string, Blob>()
  const books = Object.values(doc.books)
  const checkList = (value: unknown, expected: Set<string>, what: string) => {
    if (value === undefined) return
    if (!Array.isArray(value) || !ids(value) || new Set(value).size !== value.length || value.some((k) => !expected.has(k))) wrong(`the list of ${what} does not match the books`)
  }
  const textIds = new Set(books.filter((b) => b.hasText).map((b) => b.id))
  const coverIds = new Set(books.flatMap((b) => b.cover ? [b.cover] : []))
  checkList(raw.texts, textIds, 'manuscripts')
  checkList(raw.covers, coverIds, 'covers')
  const listed = raw.texts as string[] | undefined
  const checks = raw.checks === undefined ? undefined : isObj(raw.checks) ? raw.checks : wrong('the manuscript checks are missing')
  for (const name of files.keys()) {
    if (name.startsWith('texts/') && !(listed ?? [...textIds]).includes(name.slice(6, -5))) wrong('a manuscript has no matching book')
    if (name.startsWith('covers/') && !((raw.covers as string[] | undefined) ?? [...coverIds]).includes(name.slice(7))) wrong('a cover has no matching book')
  }
  const missingCovers = new Set([...coverIds].filter((key) => !files.has(`covers/${key}`)))
  for (const b of books) {
    const bytes = files.get(`texts/${b.id}.json`)
    const t = readText(bytes)
    if (t && bytes) {
      if (checks && checks[b.id] !== textCheck(b, bytes)) wrong(`the manuscript does not match this edition of “${titleOf(b)}”`)
      const { text } = indexBook(t)
      for (const l of Object.values(doc.lines)) {
        if (l.bookId === b.id && l.source === 'book' && !l.was && l.end > l.start && text.slice(l.start, l.end) !== l.words) wrong(`a mark does not match the manuscript of “${titleOf(b)}”`)
      }
      texts.set(b.id, t)
    }
    const c = b.cover && (await readCover(files.get(`covers/${b.cover}`)))
    if (b.cover && c) covers.set(b.cover, c)
  }
  const made = str(raw.made) && Number.isFinite(Date.parse(raw.made)) ? new Date(raw.made).toLocaleDateString() : undefined
  return { doc, settings, texts, covers, missingCovers, made, listed: listed ?? null }
}

/** Unlike the ZIP checksum, this stays with the book when entries are repacked. */
export const textCheck = (b: BookRec, bytes: Uint8Array): string => `${b.id}:${b.edition}:${crc32(bytes)}`

/** Every file of the backup. One that does not unpack to what was packed is null. */
function unzip(zip: Uint8Array): Map<string, Uint8Array | null> {
  const files = new Map<string, Uint8Array | null>()
  const sums = sumsOf(zip)
  let total = 0
  try {
    if (!sums) throw new Error('no list')
    unzipSync(zip, {
      filter: (f) => {
        total += f.originalSize
        if (total > 1024 * 1024 * 1024) throw new Bad('This backup unpacks to more than 1 GB, so it was not opened.')
        if (/^(?:backup\.json|texts\/[\w-]+\.json|covers\/[\w-]+)$/.test(f.name)) files.set(f.name, null)
        return false
      },
    })
  } catch (e) {
    throw e instanceof Bad ? e : new Bad('This is not a ZIP file, or it is damaged. Choose the file Pullquill saved.')
  }
  // One by one, so a damaged file takes only its own book along.
  for (const name of files.keys()) {
    try {
      const bytes = unzipSync(zip, { filter: (f) => f.name === name })[name]
      if (bytes && crc32(bytes) === sums.get(name)) files.set(name, bytes)
    } catch { /* It stays null. */ }
  }
  return files
}

/** Only a picture the browser can draw is a cover. */
async function readCover(f: Uint8Array | null | undefined): Promise<Blob | null> {
  const type = f && (f[0] === 0x89 && f[1] === 0x50 ? 'image/png' : f[0] === 0xff && f[1] === 0xd8 ? 'image/jpeg' : null)
  if (!f || !type) return null
  const blob = new Blob([f as Uint8Array<ArrayBuffer>], { type })
  try {
    if (typeof createImageBitmap === 'function') (await createImageBitmap(blob)).close()
    return blob
  } catch {
    return null
  }
}

// What each field has to be

type Any = Record<string, unknown>
const isObj = (v: unknown): v is Any => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === 'string'
const flag = (v: unknown): v is boolean => typeof v === 'boolean'
const int = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0
const from1 = (v: unknown) => int(v) && v > 0
const time = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isId = (v: unknown): v is string => str(v) && /^[\w-]{1,80}$/.test(v) && !['__proto__', 'constructor', 'prototype'].includes(v)
const all = (ok: (v: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(ok)
const ids = all(isId)
const color = (v: unknown) => str(v) && /^#[\da-f]{6}$/i.test(v)
const of = (...list: unknown[]) => (v: unknown) => list.includes(v)
const step = of(0, 1, 2)

/** For each field: what it must be, and how the refusal says it. A name that begins with "?" may be missing. */
type Spec = Record<string, [ok: (v: unknown) => boolean, says: string]>

const many = /^the (?:words|breaks|sides|hashtags|colors|quotation marks|stressed words|capitals|app buttons)/

function read<T>(o: Any, spec: Spec, what: string): T {
  const out: Any = {}
  for (const [name, [ok, says]] of Object.entries(spec)) {
    const key = name.replace('?', '')
    if (o[key] === undefined && name !== key) continue
    if (!ok(o[key])) wrong(`${says} in ${what} ${o[key] === undefined ? (many.test(says) ? 'are missing' : 'is missing') : many.test(says) ? 'are not what they should be' : 'is not what it should be'}`)
    out[key] = o[key]
  }
  return out as T
}

const LOOK: Spec = { lettering: [step, 'the lettering'], pace: [step, 'the pace'], place: [of('upper', 'middle', 'lower'), 'the place of the words'], ground: [step, 'the background'], '?varied': [flag, 'the variety'] }
const MIX: Spec = { ground: [step, 'the background'], place: [step, 'the place of the words'], '?placed': [flag, 'the place of the words'] }
const SERIES: Spec = {
  name: [str, 'the name'], look: [of(...Object.keys(LOOKS)), 'the look'], settings: [isObj, 'the look'], endCard: [flag, 'the end card'], '?same': [flag, 'the variety'], bookIds: [ids, 'the list of books'], '?sample': [flag, 'the sample'],
}
const BOOK: Spec = {
  seriesId: [isId, 'the series'], title: [str, 'the title'], pen: [str, 'the pen name'], accent: [(v) => v === null || color(v), 'the color'], '?cover': [isId, 'the cover'], '?coverColors': [all(color), 'the colors of the cover'],
  note: [str, 'the end card line'], where: [str, 'where to read it'], tags: [str, 'the hashtags'], scope: [of('chapter', 'whole'), 'whether it is the whole book'], words: [int, 'the number of words'], edition: [from1, 'the edition'], hasText: [flag, 'whether it has a manuscript'],
  pieceIds: [ids, 'the list of posts'], '?startDate': [(v) => str(v) && /^\d{4,6}-\d{2}-\d{2}$/.test(v), 'the first day'], everyDays: [from1, 'the rhythm'], '?sample': [of('jane', 'heights'), 'the sample'], '?named': [flag, 'the title'], '?whereAsked': [flag, 'where to read it'],
}
const LINE: Spec = {
  bookId: [isId, 'the book'], source: [of('book', 'own'), 'where it came from'], start: [int, 'the place'], end: [int, 'the place'], words: [str, 'the text'], '?was': [str, 'the old text'], quotes: [of('auto', 'printed', 'both', 'open', 'close'), 'the quotation marks'],
  '?capitals': [flag, 'the capitals'], '?mood': [of('swoon', 'banter', 'ache', 'danger', 'heat'), 'the mood'], '?lateCleared': [flag, 'the answer about the ending'], '?note': [of('yours', 'retyped'), 'where it came from'], '?near': [time, 'the place'], '?stress': [all(int), 'the stressed words'], '?aside': [flag, 'the mark'], createdAt: [time, 'the date'],
}
const PIECE: Spec = {
  bookId: [isId, 'the book'], kind: [of('line', 'scene', 'trope', 'seriesOrder', 'seriesLines'), 'the kind'], format: [of('video', 'carousel', 'graphic'), 'the format'], size: [of('story', 'feed', 'square', 'wide'), 'the size'], lineIds: [ids, 'the list of lines'],
  breaks: [(v) => isObj(v) && Object.entries(v).every(([k, at]) => isId(k) && all(int)(at)), 'the breaks'], '?swapped': [ids, 'the sides'], '?hook': [str, 'the first line'], '?tropes': [all(str), 'the list of tropes'], '?pace': [step, 'the pace'], '?mix': [isObj, 'the variety'],
  seed: [int, 'the drawing number'], '?caption': [str, 'the caption'], '?madeAt': [time, 'the date it was saved'], '?madeOf': [str, 'what was saved'], '?place': [int, 'the place in the set'],
}
const SETTINGS: Spec = { '?pen': [str, 'the pen name'], '?website': [str, 'the website'], '?note': [str, 'the end card line'], '?textSize': [step, 'the text size'], '?overlay': [flag, 'the app buttons'], '?credit': [flag, 'the credit'] }

function table<T>(v: unknown, what: string, spec: Spec): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [id, o] of Object.entries(isObj(v) ? v : wrong(`the list of ${what.replace(/^an? /, '').replace(/s?$/, 's')} is missing`))) {
    if (!isId(id) || !isObj(o) || (o.id !== undefined && o.id !== id)) return wrong(`${what} is not what it should be`)
    out[id] = { id, ...read<object>(o, spec, what) } as T
  }
  return out
}

function readDoc(d: Any): Doc {
  const series = table<Series>(d.series, 'a series', SERIES)
  for (const s of Object.values(series)) s.settings = read(s.settings as unknown as Any, LOOK, 'a series')
  const books = table<BookRec>(d.books, 'a book', BOOK)
  const lines = table<Line>(d.lines, 'a marked line', LINE)
  const pieces = table<Piece>(d.pieces, 'a post', PIECE)
  for (const p of Object.values(pieces)) if (p.mix) p.mix = read(p.mix as unknown as Any, MIX, 'a post')
  if (!ids(d.shelf)) wrong('the order of the shelf is missing')
  const shelf = d.shelf as string[]
  const twice = (list: string[]) => new Set(list).size !== list.length
  if (twice(shelf)) wrong('a series is there twice')
  if (shelf.some((id) => !series[id])) wrong('a series on the shelf is missing')
  for (const s of Object.values(series)) {
    if (twice(s.bookIds)) wrong('a book is there twice')
    if (s.bookIds.some((id) => books[id]?.seriesId !== s.id)) wrong('a series has lost a book')
  }
  for (const b of Object.values(books)) {
    if (!series[b.seriesId]) wrong('a book has lost its series')
    if (twice(b.pieceIds)) wrong('a post is there twice')
    if (b.pieceIds.some((id) => pieces[id]?.bookId !== b.id)) wrong('a book has lost a post')
  }
  for (const l of Object.values(lines)) {
    if (!books[l.bookId]) wrong('a marked line has lost its book')
    if (l.source === 'book' && !l.words) wrong('a mark has no words')
  }
  for (const p of Object.values(pieces)) {
    const b = books[p.bookId]
    if (!b) return wrong('a post has lost its book')
    const name = `a post in “${titleOf(b)}”`
    if (!b.pieceIds.includes(p.id) && !p.id.startsWith('draft-') && p.place === undefined) wrong(`${name} is not listed in its set`)
    if (p.kind === 'line' && p.lineIds.length !== 1) wrong(`${name} needs one line`)
    if (twice(p.lineIds)) wrong(`${name} lists a line twice`)
    for (const id of p.lineIds) {
      const l = lines[id]
      if (!l) return wrong(`${name} has lost a line`)
      if (l.bookId !== b.id && !(p.kind === 'seriesLines' && books[l.bookId]?.seriesId === b.seriesId)) wrong(`${name} uses a line from another book`)
    }
  }
  for (const s of Object.values(series)) if (!shelf.includes(s.id)) wrong('a series is missing from the shelf')
  for (const b of Object.values(books)) if (!series[b.seriesId]?.bookIds.includes(b.id)) wrong('a book is missing from its series')
  for (const s of Object.values(series)) if (!s.bookIds.length && !Object.values(books).some((b) => b.seriesId === s.id)) delete series[s.id]
  return tidyDoc({ series, books, lines, pieces, shelf })
}

/** A manuscript, or null when any part of it is not what it should be. */
function readText(f: Uint8Array | null | undefined): BookText | null {
  if (!f) return null
  try {
    const o = JSON.parse(strFromU8(f)) as unknown
    if (!isObj(o) || !Array.isArray(o.paras) || !Array.isArray(o.chapters) || !o.paras.length || !o.chapters.length) return null
    const { length } = o.paras
    const range = (r: unknown) => Array.isArray(r) && r.length === 2 && r.every(int)
    const para = (p: unknown) => isObj(p) && str(p.t) && !p.t.includes('\n') && (p.i === undefined || all(range)(p.i)) && (p.h === undefined || flag(p.h))
    const chapter = (c: unknown) => isObj(c) && str(c.id) && str(c.title) && int(c.start) && c.start < length && of('story', 'other')(c.kind)
    if (!o.paras.every(para) || !o.chapters.every(chapter)) return null
    const [paras, chapters] = [o.paras as BookText['paras'], o.chapters as BookText['chapters']]
    return { paras: paras.map(({ t, i, h }) => ({ t, ...(i?.length ? { i } : {}), ...(h ? { h } : {}) })), chapters: chapters.map(({ id, title, start, kind }) => ({ id, title, start, kind })) }
  } catch {
    return null
  }
}
