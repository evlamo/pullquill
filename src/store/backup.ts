import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { stamped, stampOf } from '../kit/ready.ts'
import { LOOKS } from '../looks/index.ts'
import type { BookText, Chapter, Para } from '../text/types.ts'
import { db, tidyDoc } from './db.ts'
import { DEFAULT_LOOK, lostText, newId, SCHEMA, titleOf, type BookRec, type Doc, type Line, type Mix, type Piece, type Series } from './model.ts'
import { commit, coverBlob, flush, loadCoverUrls, loadText, putCover, putText, saveSettings, textKey, useStore } from './store.ts'

/**
 * One ZIP with everything in it. Restoring checks every field. A book that is here too goes back to how it was in the
 * backup, so the author is asked first when the two are not the same, and one Undo takes it back. A book whose manuscript
 * the backup does not have stays as it is when it is here, with its series.
 * Fields it does not know are left out, such as the unlock codes and the free chapter in backups from before Pullquill was free.
 */

const APP = 'pullquill-backup'

/** Names each manuscript and cover that could not be put in, such as "the manuscript of “Tide”". The marks and captions are always in it. */
export async function makeBackup(missing: (what: string) => void = () => {}): Promise<Blob> {
  await flush()
  const { doc, settings } = useStore.getState()
  const zip: Zippable = {}
  const texts: string[] = []
  const covers: string[] = []
  const not: string[] = []
  const d = await db().catch(() => null)
  for (const b of Object.values(doc.books)) {
    if (lostText(b)) not.push(`the manuscript of “${titleOf(b)}”`)
    else if (b.hasText) {
      const t = (await d?.get('texts', textKey(b.id, b.edition)).catch(() => undefined)) ?? (await loadText(b.id).catch(() => null))
      if (t) {
        const text: BookText = { paras: [...t.paras], chapters: [...t.chapters] } as BookText
        zip[`texts/${b.id}.json`] = strToU8(JSON.stringify(text))
        texts.push(b.id)
      } else not.push(`the manuscript of “${titleOf(b)}”`)
    }
    if (b.cover) {
      const blob = await coverBlob(b.cover)
      if (blob) {
        zip[`covers/${b.cover}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
        covers.push(b.cover)
      } else not.push(`the cover of “${titleOf(b)}”`)
    }
  }
  zip['backup.json'] = strToU8(JSON.stringify({ app: APP, schema: SCHEMA, made: new Date().toISOString(), doc, settings, texts, covers }))
  not.forEach(missing)
  const left = not.map((what) => `Not in this backup: ${what}.\n`).join('')
  zip['READ-ME.txt'] = strToU8(`This is a Pullquill backup. To use it, open Pullquill, go to Shelf, and choose Restore a backup.\nIt holds your manuscripts, so keep it somewhere private.\n${left}`)
  return new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

/** How many whole books came back, and a sentence for each thing the backup did not have. */
export type Restored = { ok: true; books: number; notes?: string[] } | { ok: false; says: string }

class Bad extends Error {}

/** `ask` is given the titles of the books here that would change, and a sentence for each thing that goes another way than usual. Without a yes nothing changes. */
export async function restoreBackup(file: Blob, ask: (titles: string[], more: string[]) => Promise<boolean> = async () => true): Promise<Restored> {
  if (file.size > 500 * 1024 * 1024) return { ok: false, says: 'This file is over 500 MB, so it is not a Pullquill backup.' }
  const files: Record<string, Uint8Array> = {}
  try {
    const zip = new Uint8Array(await file.arrayBuffer())
    const names: string[] = []
    let total = 0
    unzipSync(zip, {
      filter: (f) => {
        total += f.originalSize
        if (total > 1024 * 1024 * 1024) throw new Bad('This backup unpacks to more than 1 GB, so it was not opened.')
        if (/^(?:backup\.json|texts\/[\w-]+\.json|covers\/[\w-]+)$/.test(f.name)) names.push(f.name)
        return false
      },
    })
    // One by one, so a damaged file takes only its own book along. That book is named below.
    for (const name of names) try { Object.assign(files, unzipSync(zip, { filter: (f) => f.name === name })) } catch { continue }
  } catch (e) {
    return { ok: false, says: e instanceof Bad ? e.message : 'This is not a ZIP file, or it is damaged. Choose the file Pullquill saved.' }
  }
  const main = files['backup.json']
  if (!main) return { ok: false, says: 'This ZIP is not a Pullquill backup. The set you download has a different use.' }
  try {
    const raw = obj(JSON.parse(strFromU8(main)), 'the backup')
    if (raw.app !== APP) throw new Bad('This ZIP is not a Pullquill backup.')
    if (typeof raw.schema !== 'number' || raw.schema > SCHEMA) throw new Bad('This backup came from a newer version of Pullquill. Reload the page to update, then try again.')
    const read = tidyDoc(readDoc(obj(raw.doc, 'the shelf')))
    const doc = stamped(read)
    const older = Object.values(read.pieces).filter((p) => doc.pieces[p.id] !== p).map((p) => p.id)
    const here = useStore.getState().doc
    const notes: string[] = []
    /** For the question, before anything is done. */
    const more: string[] = []
    const kept = new Set<string>()
    let whole = Object.keys(doc.books).length
    const texts = new Map<string, BookText>()
    for (const b of Object.values(doc.books)) {
      const f = files[`texts/${b.id}.json`]
      const t = f ? tryText(f, b.title) : null
      if (t) {
        texts.set(b.id, t)
        b.hasText = true
        continue
      }
      const mine = here.books[b.id]
      // Made without it, or a book of only pasted lines. Otherwise the file should be in the ZIP.
      const without = !f && (!b.hasText || (Array.isArray(raw.texts) && !raw.texts.includes(b.id)))
      if (without && !b.hasText && !lostText(b) && !mine?.hasText) continue
      whole--
      const not = without ? 'is not in this backup' : 'is not whole in this backup'
      if (mine && (mine.hasText || !without)) {
        // The copy here may be whole, so it stays.
        kept.add(b.id)
        more.push(`“${titleOf(mine)}” stays as it is here, because its manuscript ${not}.`)
        notes.push(`The manuscript of “${titleOf(b)}” ${not}, so your copy here was not changed.`)
      } else {
        b.hasText = false
        if (mine) more.push(`The manuscript of “${titleOf(b)}” ${not}.`)
        notes.push(`The manuscript of “${titleOf(b)}” ${not}. Its marks and captions are back. Open the book and add the file again.`)
      }
    }
    for (const id of kept) leaveOut(doc, id)
    if (kept.size && !Object.keys(doc.books).length) return { ok: false, says: notes.join(' ') }
    const places = kept.size ? keepSeries(doc, here, kept) : []
    const covers = new Map<string, Blob>()
    for (const b of Object.values(doc.books)) {
      const f = b.cover ? files[`covers/${b.cover}`] : undefined
      if (!b.cover) continue
      const type = f && (f[0] === 0x89 && f[1] === 0x50 ? 'image/png' : f[0] === 0xff && f[1] === 0xd8 ? 'image/jpeg' : null)
      if (f && type) covers.set(b.cover, new Blob([f as Uint8Array<ArrayBuffer>], { type }))
      else if (!(await coverBlob(b.cover))) {
        delete b.cover
        delete b.coverColors
        notes.push(`The cover of “${titleOf(b)}” is not whole in this backup. Add it again.`)
      }
    }

    const now = stamped(useStore.getState().doc)
    const other = Object.keys(doc.books).filter((k) => now.books[k] && !sameBook(k, doc, now))
    for (const s of places) {
      const shown = s.shows?.filter((id) => other.includes(id)).map((id) => titleOf(doc.books[id]!)) ?? []
      const posts = shown.length ? ` Posts about the whole series show ${names(shown)} as in the backup.` : ''
      more.push(s.ask + posts)
      notes.push(s.note + posts)
    }
    const along = alongWith(doc, now)
    if ((other.length || along.length) && !(await ask(other.map((k) => titleOf(now.books[k]!)), [...more, ...along]))) return { ok: false, says: 'Nothing was changed.' }
    // Everything checked. Only now does anything change.
    for (const [id, t] of texts) {
      // Another manuscript may be stored under the same number. Undo needs it, so this one takes the next free number.
      doc.books[id]!.edition = await freeEdition(id, doc.books[id]!.edition, t)
      await putText(id, doc.books[id]!.edition, t)
    }
    for (const [key, blob] of covers) await putCover(key, blob)
    commit('Restore a backup', (now) => {
      const [first, then] = kept.size ? [now.shelf, doc.shelf] : [doc.shelf, now.shelf]
      const next = tidyDoc({
        series: { ...now.series, ...Object.fromEntries(Object.values(doc.series).map((s) => [s.id, { ...s, bookIds: orderOf(s, now) }])) },
        books: { ...now.books, ...doc.books }, lines: { ...now.lines, ...doc.lines }, pieces: { ...now.pieces, ...doc.pieces },
        shelf: [...first, ...then.filter((s) => !first.includes(s))],
      })
      // A post from 1.1.1 that shows what it did in the backup comes back as it was written there.
      for (const id of older) {
        const p = doc.pieces[id]
        if (p && p.madeOf === stampOf(p, next)) next.pieces[id] = { ...p, madeOf: undefined }
      }
      // A series goes when its last book went back to another one.
      const gone = new Set(Object.values(next.series).filter((s) => !s.bookIds.length && now.series[s.id]?.bookIds.length).map((s) => s.id))
      return gone.size ? { ...next, series: Object.fromEntries(Object.entries(next.series).filter(([k]) => !gone.has(k))), shelf: next.shelf.filter((k) => !gone.has(k)) } : next
    })
    const s = raw.settings && typeof raw.settings === 'object' ? (raw.settings as Record<string, unknown>) : {}
    // The credit is drawn on every post, so the settings stay along with a book that stays.
    if (!kept.size) await saveSettings({
      ...(typeof s.pen === 'string' ? { pen: s.pen.slice(0, 200) } : {}), ...(typeof s.website === 'string' ? { website: s.website.slice(0, 300) } : {}),
      ...(typeof s.note === 'string' ? { note: s.note.slice(0, 200) } : {}), ...([0, 1, 2].includes(s.textSize as number) ? { textSize: s.textSize as 0 | 1 | 2 } : {}), overlay: s.overlay === true, credit: s.credit === true,
    })
    await flush()
    await loadCoverUrls()
    return { ok: true, books: whole, ...(notes.length ? { notes } : {}) }
  } catch (e) {
    return { ok: false, says: `${e instanceof Bad ? e.message : 'Part of this backup is damaged and could not be read.'} Nothing was changed.` }
  }
}

function tryText(f: Uint8Array, title: string): BookText | null {
  try {
    return readText(JSON.parse(strFromU8(f)), title)
  } catch {
    return null
  }
}

/** Whether a book here is as it is in the backup, with its marks, posts and look. Both are read by the same rules first. */
function sameBook(id: string, backup: Doc, here: Doc): boolean {
  // A series that stays as it is here is not in the backup any more by now.
  const series = backup.series[backup.books[id]!.seriesId]
  const [a, b] = [backup, readDoc(JSON.parse(JSON.stringify(here)) as Any)].map((d) => {
    const own = (t: Record<string, Line | Piece>) => Object.values(t).filter((x) => x.bookId === id).sort((x, y) => (x.id < y.id ? -1 : 1))
    return JSON.stringify([d.books[id], series && { ...d.series[d.books[id]!.seriesId], bookIds: [] }, own(d.lines), own(d.pieces)])
  })
  return a === b
}

/** “A”, “B” and “C”. */
const names = (titles: string[]): string => titles.map((t) => `“${t}”`).join(', ').replace(/, (?=“[^“]*$)/, ' and ')

/** The books of a series as they are in the backup, and then the ones that are only here, in their order here. */
const orderOf = (s: Series, here: Doc): string[] => [...new Set([...s.bookIds, ...(here.series[s.id]?.bookIds ?? [])])]

/** A book that is only here goes along when its series goes back to another look, name or order. The author is asked about that too. */
function alongWith(backup: Doc, here: Doc): string[] {
  const read = readDoc(JSON.parse(JSON.stringify(here)) as Any)
  return Object.values(backup.series).flatMap((s) => {
    const was = read.series[s.id]
    const only = was?.bookIds.filter((id) => here.books[id] && !backup.books[id]) ?? []
    if (!was || !only.length) return []
    const order = orderOf(s, here).filter((id) => was.bookIds.includes(id))
    if (JSON.stringify({ ...s, bookIds: order }) === JSON.stringify(was)) return []
    return [`${names(only.map((id) => titleOf(here.books[id]!)))} ${only.length === 1 ? 'is' : 'are'} in the same series as a book in this backup, so the look, name and order of ${only.length === 1 ? 'its' : 'their'} series go back too.`]
  })
}

/**
 * A book that stays as it is here keeps its series as well. So a book that shares it here goes back without the series, and one
 * that is not here comes back in a series of its own. Gives a sentence for each, and the books that posts of the kept ones show.
 */
function keepSeries(backup: Doc, here: Doc, kept: Set<string>): { ask: string; note: string; shows?: string[] }[] {
  const held = new Map<string, BookRec[]>()
  for (const id of kept) { const b = here.books[id]!; held.set(b.seriesId, [...(held.get(b.seriesId) ?? []), b]) }
  const shared = new Map<string, BookRec[]>()
  const apart = new Map<string, BookRec[]>()
  const said: { ask: string; note: string; shows?: string[] }[] = []
  const add = (m: Map<string, BookRec[]>, key: string, b: BookRec) => m.set(key, [...(m.get(key) ?? []), b])
  for (const b of Object.values(backup.books)) {
    const at = here.books[b.id]?.seriesId
    if (at && held.has(at)) add(shared, at, b)
    else if (held.has(b.seriesId)) {
      if (at) {
        const says = `“${titleOf(b)}” stays in the series it is in here${backup.series[at] ? '' : ', with its look'}.`
        said.push({ ask: says, note: says })
      } else add(apart, b.seriesId, b)
    }
    if (at && (held.has(at) || held.has(b.seriesId))) b.seriesId = at
  }
  const title = (bs: BookRec[]) => names(bs.map(titleOf))
  for (const [at, bs] of shared) {
    const stay = held.get(at)!
    const says = `${title(bs)} ${bs.length === 1 ? 'shares' : 'share'} a series with ${title(stay)}, so the series stays as it is here, with its look and order.`
    const showsAll = stay.some((b) => b.pieceIds.some((p) => here.pieces[p]?.kind === 'seriesLines' || here.pieces[p]?.kind === 'seriesOrder'))
    said.push({ ask: says, note: says, ...(showsAll ? { shows: bs.map((b) => b.id) } : {}) })
  }
  for (const [from, bs] of apart) {
    const old = backup.series[from]!
    const home: Series = { ...old, id: newId(), name: bs.length === 1 ? '' : old.name, bookIds: old.bookIds.filter((id) => bs.some((b) => b.id === id)) }
    delete home.sample
    backup.series[home.id] = home
    backup.shelf = [...backup.shelf, home.id]
    for (const b of bs) b.seriesId = home.id
    const stay = held.get(from)!
    const so = `so that ${title(stay)} ${stay.length === 1 ? 'stays as it is' : 'stay as they are'} here.`
    const one = bs.length === 1
    const was = `${title(bs)} ${one ? 'was' : 'were'} in a series with ${title(stay)}.`
    said.push({ ask: `${was} ${one ? 'It comes back by itself' : 'They come back in a series of their own'}, ${so}`, note: `${was} ${one ? 'It stands by itself' : 'They have a series of their own'} now, ${so}` })
  }
  const used = new Set(Object.values(backup.books).map((b) => b.seriesId))
  for (const id of Object.keys(backup.series)) if (held.has(id) || !used.has(id)) delete backup.series[id]
  return said
}

/** Takes a book out of what is restored, with its marks and posts. */
function leaveOut(d: Doc, id: string): void {
  delete d.books[id]
  for (const l of Object.values(d.lines)) if (l.bookId === id) delete d.lines[l.id]
  for (const p of Object.values(d.pieces)) if (p.bookId === id) delete d.pieces[p.id]
}

async function freeEdition(id: string, edition: number, t: BookText): Promise<number> {
  const d = await db().catch(() => null)
  const there = await d?.get('texts', textKey(id, edition)).catch(() => undefined)
  if (!d || !there || JSON.stringify(readText(there, '')) === JSON.stringify(t)) return edition
  const used = (await d.getAllKeys('texts')).filter((k) => k.startsWith(`${id}:`)).map((k) => Number(k.slice(id.length + 1)))
  return Math.max(edition, ...used) + 1
}

// Field checks

type Any = Record<string, unknown>
function obj(v: unknown, what: string): Any {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(`Part of this backup is damaged: ${what}.`)
  return v as Any
}
const ID = /^[\w-]{1,80}$/
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v) && v !== '__proto__' && v !== 'constructor' && v !== 'prototype'
const id = (v: unknown, what: string): string => {
  if (!isId(v)) throw new Bad(`Part of this backup is damaged: ${what}.`)
  return v
}
const text = (v: unknown, most = 2000): string => (typeof v === 'string' ? v.slice(0, most) : '')
const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or)
const whole = (v: unknown, lo: number, hi: number, or: number): number => Math.round(num(v, lo, hi, or))
const one = <T,>(v: unknown, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or)
const color = (v: unknown): string | null => (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 5000) : [])
const places = (v: unknown): number[] => list(v).filter((n): n is number => Number.isInteger(n) && (n as number) >= 0)
const ids = (v: unknown, what: string) => list(v).map((x) => id(x, what))

function table<T>(v: unknown, what: string, read: (o: Any, key: string) => T): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [k, o] of Object.entries(obj(v, what)).slice(0, 50_000)) out[id(k, what)] = read(obj(o, what), k)
  return out
}

/** Where new cards begin, for each line. An empty list is a choice: no breaks at all. What makes no sense is left out, and its line goes back to natural breaks. */
function readBreaks(v: unknown): Piece['breaks'] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Piece['breaks'] = {}
  for (const [k, o] of Object.entries(v).slice(0, 5000)) {
    if (!isId(k) || !Array.isArray(o)) continue
    const at = places(o).filter((n) => n > 0).slice(0, 100)
    if (at.length || !o.length) out[k] = at
  }
  return out
}

const readMix = (o: Any): Mix => ({ ground: one(o.ground, [0, 1, 2] as const, 0), place: one(o.place, [0, 1, 2] as const, 0), ...(o.placed === true ? { placed: true } : {}) })

function readDoc(d: Any): Doc {
  const series = table<Series>(d.series, 'a series', (o, key) => {
    const s = (o.settings ?? {}) as Any
    return {
      id: key, name: text(o.name, 200), look: one(o.look, Object.keys(LOOKS) as Series['look'][], 'marked'),
      settings: { lettering: one(s.lettering, [0, 1, 2] as const, DEFAULT_LOOK.lettering), pace: one(s.pace, [0, 1, 2] as const, DEFAULT_LOOK.pace), place: one(s.place, ['upper', 'middle', 'lower'] as const, 'middle'), ground: one(s.ground, [0, 1, 2], 0), ...(s.varied === true ? { varied: true } : {}) },
      endCard: o.endCard !== false, bookIds: ids(o.bookIds, 'a series'), ...(o.sample === true ? { sample: true } : {}), ...(o.same === true ? { same: true } : {}),
    }
  })
  const books = table<BookRec>(d.books, 'a book', (o, key) => {
    const seriesId = id(o.seriesId, 'a book')
    if (!series[seriesId]) throw new Bad('Part of this backup is damaged: a book has lost its series.')
    return {
      id: key, seriesId, title: text(o.title, 300), pen: text(o.pen, 200), accent: color(o.accent), note: text(o.note, 200), where: text(o.where, 300), tags: text(o.tags),
      scope: one(o.scope, ['chapter', 'whole'] as const, 'chapter'), words: whole(o.words, 0, 1e8, 0), edition: whole(o.edition, 1, 1e6, 1), hasText: o.hasText === true,
      pieceIds: ids(o.pieceIds, 'a set'), everyDays: whole(o.everyDays, 1, 60, 2), named: o.named === true, ...(o.whereAsked === true ? { whereAsked: true } : {}),
      ...(typeof o.cover === 'string' ? { cover: id(o.cover, 'a cover') } : {}),
      ...(Array.isArray(o.coverColors) ? { coverColors: list(o.coverColors).map(color).filter((c) => c !== null).slice(0, 8) } : {}),
      ...(typeof o.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.startDate) ? { startDate: o.startDate } : {}),
      ...(o.sample === 'jane' || o.sample === 'heights' ? { sample: o.sample } : {}),
    }
  })
  const lines = table<Line>(d.lines, 'a line', (o, key) => ({
    id: key, bookId: id(o.bookId, 'a line'), source: one(o.source, ['book', 'own'] as const, 'own'), start: whole(o.start, 0, 1e9, 0), end: whole(o.end, 0, 1e9, 0), words: text(o.words, 50_000),
    quotes: one(o.quotes, ['auto', 'printed', 'both', 'open', 'close'] as const, 'auto'), createdAt: num(o.createdAt, 0, 1e15, 0),
    ...(typeof o.was === 'string' ? { was: o.was.slice(0, 50_000) } : {}),
    ...(o.capitals === true ? { capitals: true } : {}), ...(o.lateCleared === true ? { lateCleared: true } : {}), ...(o.aside === true ? { aside: true } : {}),
    ...(Array.isArray(o.stress) ? { stress: places(o.stress) } : {}),
    ...(['swoon', 'banter', 'ache', 'danger', 'heat'].includes(o.mood as string) ? { mood: o.mood as Line['mood'] } : {}),
    ...(o.note === 'yours' || o.note === 'retyped' ? { note: o.note } : {}), ...(typeof o.near === 'number' ? { near: whole(o.near, 0, 1e9, 0) } : {}),
  }))
  for (const l of Object.values(lines)) if (!books[l.bookId]) delete lines[l.id]
  const pieces = table<Piece>(d.pieces, 'a piece', (o, key) => ({
    id: key, bookId: id(o.bookId, 'a piece'), kind: one(o.kind, ['line', 'scene', 'trope', 'seriesOrder', 'seriesLines'] as const, 'line'), format: one(o.format, ['video', 'carousel', 'graphic'] as const, 'video'),
    size: one(o.size, ['story', 'feed', 'square', 'wide'] as const, 'story'), lineIds: ids(o.lineIds, 'a piece'),
    breaks: readBreaks(o.breaks), seed: whole(o.seed, 0, 2 ** 31, 1),
    ...(typeof o.hook === 'string' ? { hook: text(o.hook, 300) } : {}), ...(Array.isArray(o.tropes) ? { tropes: list(o.tropes).slice(0, 5).map((t) => text(t, 120)) } : {}),
    ...(o.pace === 0 || o.pace === 1 || o.pace === 2 ? { pace: o.pace } : {}), ...(o.mix ? { mix: readMix(o.mix as Any) } : {}), ...(Array.isArray(o.swapped) ? { swapped: ids(o.swapped, 'a piece') } : {}),
    ...(typeof o.caption === 'string' ? { caption: text(o.caption, 50_000) } : {}), ...(typeof o.madeAt === 'number' ? { madeAt: num(o.madeAt, 0, 1e15, 0) } : {}), ...(typeof o.madeOf === 'string' ? { madeOf: text(o.madeOf, 40) } : {}), ...(typeof o.place === 'number' ? { place: whole(o.place, 0, 5000, 0) } : {}),
  }))
  for (const p of Object.values(pieces)) {
    if (!books[p.bookId]) { delete pieces[p.id]; continue }
    p.lineIds = p.lineIds.filter((l) => lines[l])
    if (!p.lineIds.length && (p.kind === 'line' || p.kind === 'scene')) delete pieces[p.id]
  }
  return { series, books, lines, pieces, shelf: ids(d.shelf, 'the shelf') }
}

function readText(v: unknown, title: string): BookText {
  const o = obj(v, `the manuscript of “${title || 'Untitled book'}”`)
  if (!Array.isArray(o.paras) || !Array.isArray(o.chapters) || !o.paras.length || !o.chapters.length) throw new Bad(`The manuscript of “${title || 'Untitled book'}” is damaged.`)
  const paras = o.paras.map((x): Para => {
    const p = obj(x, 'a paragraph')
    if (typeof p.t !== 'string' || p.t.includes('\n')) throw new Bad('Part of this backup is damaged: a paragraph.')
    const i = list(p.i).filter((r): r is [number, number] => Array.isArray(r) && r.length === 2 && r.every(Number.isInteger))
    return { t: p.t, ...(i.length ? { i } : {}), ...(p.h === true ? { h: true } : {}) }
  })
  const chapters = o.chapters.map((x): Chapter => {
    const c = obj(x, 'a chapter')
    if (typeof c.start !== 'number' || c.start < 0 || c.start >= paras.length) throw new Bad('Part of this backup is damaged: a chapter.')
    return { id: text(c.id, 200), title: text(c.title, 500), start: Math.round(c.start), kind: c.kind === 'other' ? 'other' : 'story' }
  })
  return { paras, chapters }
}
