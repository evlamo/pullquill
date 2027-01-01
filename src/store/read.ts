import { strFromU8, unzipSync } from 'fflate'
import { LOOKS } from '../looks/index.ts'
import { crc32, sumsOf } from '../text/crc.ts'
import type { BookText } from '../text/types.ts'
import { brief, checkLegacy, tidyDoc, title, type Repair } from './mend.ts'
import { SCHEMA, type BookRec, type Doc, type Line, type Piece, type Series, type Settings } from './model.ts'

/** Check each record separately. A bad field must not cost the author another book. */
export const APP = 'pullquill-backup'
export interface Backup {
  issues: Repair[]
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
  const d = isObj(raw.doc) ? raw.doc : wrong('the shelf is missing')
  if (!isObj(d.books)) wrong('the list of books is missing')
  if (!Array.isArray(d.shelf)) wrong('the order of the shelf is missing')
  const issues: Repair[] = []
  const owners = isObj(raw.owners) ? raw.owners : {}
  const records = readShelf(d, owners, issues)
  const settings: Partial<Settings> = {}
  if (raw.settings !== undefined) {
    try {
      if (!isObj(raw.settings)) throw new Bad('settings')
      Object.assign(settings, read(raw.settings, SETTINGS))
    } catch { issues.push('the settings (left out)') }
  }
  const texts = new Map<string, BookText>(), covers = new Map<string, Blob>(), missingCovers = new Set<string>()
  const checks = isObj(raw.checks) ? raw.checks : {}
  for (const b of Object.values(records.books)) {
    const bytes = files.get(`texts/${b.id}.json`)
    if (b.hasText && bytes && (raw.checks === undefined || checks[b.id] === textCheck(b, bytes))) {
      const t = readText(bytes)
      if (t) texts.set(b.id, t)
    }
    if (!b.cover) continue
    const image = files.get(`covers/${b.cover}`)
    if (image === undefined) missingCovers.add(b.cover)
    const check = owners[`cover:${b.id}`]
    if (str(check) && !check.startsWith(`${b.cover}:`)) {
      b.cover = check.split(':')[0] || b.cover
      continue
    }
    if (image && str(check)) {
      const sum = `:${crc32(image)}`
      if (!check.endsWith(sum) && Object.entries(owners).some(([k, v]) => k.startsWith('cover:') && str(v) && v.endsWith(sum))) continue
    }
    const c = await readCover(image)
    if (c) covers.set(b.cover, c)
  }
  if (raw.checks === undefined) checkLegacy(records, texts, issues)
  const doc = tidyDoc(records, issues, texts)
  for (const s of Object.values(doc.series)) if (!s.bookIds.length) delete doc.series[s.id]
  doc.shelf = doc.shelf.filter((id) => doc.series[id])
  const listed = Array.isArray(raw.texts) ? raw.texts.filter(isId) : null
  const made = str(raw.made) && Number.isFinite(Date.parse(raw.made)) ? new Date(raw.made).toLocaleDateString() : undefined
  return { doc, issues, settings, texts, covers, missingCovers, made, listed }
}

function readShelf(d: Any, owners: Any, issues: Repair[]): Doc {
  const rejected = new Set<string>()
  const labels = new Map<string, BookRec>()
  const table = <T,>(v: unknown, what: string, spec: Spec, nested?: [string, Spec]): Record<string, T> => {
    const out: Record<string, T> = {}
    if (!isObj(v)) { issues.push(`the list of ${what === 'series' ? what : `${what}s`} (left out)`); return out }
    for (const [id, o] of Object.entries(v)) {
      const row = isObj(o) ? o : {}
      const owner = owners[`${what}:${id}`]
      const key = owner ?? row.bookId
      const b = str(key) && labels.get(key)
      const original = owners[`title:${id}`]
      const label = b ? title(b) : str(original) ? `“${brief(original)}”` : str(row.title) ? `“${brief(row.title)}”` : ''
      try {
        if (!isId(id) || !isObj(o) || (row.id !== undefined && id !== row.id) || (owner !== undefined && owner !== row.bookId)) throw new Bad(what)
        if (what === 'book' && original !== undefined && original !== row.title) throw new Bad('the title')
        const rec = read(row, spec)
        if (nested && rec[nested[0]]) rec[nested[0]] = read(rec[nested[0]] as Any, nested[1])
        out[id] = { id, ...rec } as T
      } catch (e) {
        if (!(e instanceof Bad)) throw e
        if (what === 'post') rejected.add(id)
        const action = e.message === what ? 'left out' : `left out (${e.message})`
        issues.push(label ? { kind: what, name: label, action } : `a ${what} ${action}`)
      }
    }
    return out
  }
  const books = table<BookRec>(d.books, 'book', BOOK)
  for (const b of Object.values(books)) labels.set(b.id, b)
  const series = table<Series>(d.series, 'series', SERIES, ['settings', LOOK])
  const lines = table<Line>(d.lines, 'mark', LINE)
  // In an older ZIP, file order breaks ties between pasted lines. Keep that choice after a reload.
  const last = new Map<string, Line>()
  for (const l of Object.values(lines).filter((l) => l.source === 'own').sort((a, b) => a.createdAt - b.createdAt)) {
    const prev = last.get(l.bookId)
    if (prev && (l.createdAt < prev.createdAt || (l.createdAt === prev.createdAt && l.id < prev.id))) l.createdAt = prev.createdAt + 1
    last.set(l.bookId, l)
  }
  const pieces = table<Piece>(d.pieces, 'post', PIECE, ['mix', MIX])
  // Do not count a rejected post twice, once for the row and once for its place.
  if (rejected.size) for (const b of Object.values(books)) b.pieceIds = b.pieceIds.filter((id) => !rejected.has(id))
  // A missing row has no fields to check. The index still tells us whose work it was.
  for (const [key, owner] of Object.entries(owners)) {
    const [kind, id] = key.split(':')
    if (!id || !isId(id) || !str(owner)) continue
    if (kind === 'title' && isObj(d.books) && !Object.hasOwn(d.books, id)) issues.push({ kind: 'book', name: `“${brief(owner)}”`, action: 'left out' })
    const b = labels.get(owner)
    if (kind === 'mark' && b && isObj(d.lines) && !Object.hasOwn(d.lines, id)) issues.push({ kind: 'mark', name: title(b), action: 'left out' })
  }
  const shelf = (d.shelf as unknown[]).filter(isId)
  return { series, books, lines, pieces, shelf }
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
const isId = (v: unknown): v is string => str(v) && /^[\w-]{1,80}$/.test(v) && !(v in Object.prototype) && v !== 'prototype'
const all = (ok: (v: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(ok)
const ids = all(isId)
const color = (v: unknown) => str(v) && /^#[\da-f]{6}$/i.test(v)
const of = (...list: unknown[]) => (v: unknown) => list.includes(v)
const step = of(0, 1, 2)

/** For each field: what it must be, and how the refusal says it. A name that begins with "?" may be missing. */
type Spec = Record<string, [ok: (v: unknown) => boolean, says: string]>

function read(o: Any, spec: Spec): Any {
  const out: Any = {}
  for (const [name, [ok, says]] of Object.entries(spec)) {
    const key = name.replace('?', '')
    if (o[key] === undefined && name !== key) continue
    if (!ok(o[key])) throw new Bad(says)
    out[key] = o[key]
  }
  return out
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
