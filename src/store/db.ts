import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { BookText } from '../text/types.ts'
import { EMPTY, SCHEMA, type BookRec, type Doc, type Line, type Piece, type Series, type Settings } from './model.ts'

export const DB_NAME = 'pullquill'

interface Shape extends DBSchema {
  meta: { key: string; value: unknown }
  series: { key: string; value: Series }
  books: { key: string; value: BookRec }
  lines: { key: string; value: Line }
  pieces: { key: string; value: Piece }
  texts: { key: string; value: BookText }
  covers: { key: string; value: Blob }
}
export type Db = IDBPDatabase<Shape>

let opening: Promise<Db> | null = null

export function db(): Promise<Db> {
  // A browser that blocks storage can throw at once. Inside the promise, that is one more failed opening.
  opening ??= Promise.resolve().then(() => openDB<Shape>(DB_NAME, SCHEMA, {
    upgrade(d) {
      for (const s of ['meta', 'series', 'books', 'lines', 'pieces', 'texts', 'covers'] as const) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s)
    },
    blocking: () => { void closeDb() },
    terminated: () => { opening = null },
  }))
  opening.catch(() => { opening = null })
  return opening
}

export async function closeDb(): Promise<void> {
  const d = opening
  opening = null
  ;(await d?.catch(() => null))?.close()
}

export async function wipe(): Promise<void> {
  await closeDb()
  await deleteDB(DB_NAME)
}

const TABLES = ['series', 'books', 'lines', 'pieces'] as const
const OPEN = [...TABLES, 'meta'] as const
export type Table = (typeof TABLES)[number]
export interface Change { table: Table; id: string; value?: unknown }

/** What changed between two states. Unchanged records keep their identity, so this is quick. */
export function changes(a: Doc, b: Doc): { records: Change[]; shelf: boolean } {
  const records: Change[] = []
  for (const table of TABLES) {
    const x = a[table] as Record<string, unknown>
    const y = b[table] as Record<string, unknown>
    if (x === y) continue
    for (const id in y) if (x[id] !== y[id]) records.push({ table, id, value: y[id] })
    for (const id in x) if (!(id in y)) records.push({ table, id })
  }
  return { records, shelf: a.shelf !== b.shelf }
}

/** Manuscripts and covers by their key in storage. */
export interface Files { texts: Map<string, BookText>; covers: Map<string, Blob> }
/** Another manuscript is stored under this number already, by another tab. It is never written over. */
export class Taken extends Error {
  key: string
  constructor(key: string) { super('Another tab stored another manuscript under this number.'); this.key = key }
}
/** Another tab saved something in the meantime. `ids` are the books whose manuscript it changed. */
export class Moved extends Error {
  ids: string[]
  constructor(ids: string[] = []) { super('Another tab saved something else at the same moment. Try again.'); this.ids = ids }
}

/** A manuscript, with or without the index made from it. */
export type AnyText = { readonly [K in keyof BookText]: Readonly<BookText[K]> }
export const sameText = (a: AnyText, b: AnyText): boolean => {
  const plain = (t: AnyText) => JSON.stringify([t.paras.map((p) => [p.t, p.i?.length ? p.i : 0, !!p.h]), t.chapters.map((c) => [c.id, c.title, c.start, c.kind])])
  return a === b || plain(a) === plain(b)
}

/**
 * Writes what changed between two states, with the files and settings that belong to it, in one transaction: all of it is
 * stored or nothing is. Gives back the settings as they are stored now. `sure` are the books that must still be there as they are.
 * `alone` says that no other tab can have changed anything. Then nothing is looked up first, so the write is handed over
 * before the tab can close.
 */
export async function save(a: Doc, b: Doc, o: { files?: Files; settings?: { base: Settings; change: Partial<Settings> }; sure?: Doc['books']; alone?: boolean } = {}): Promise<Settings | undefined> {
  const c = changes(a, b)
  if (!c.records.length && !c.shelf && !o.files && !o.settings) return undefined
  const tx = (await db()).transaction([...OPEN, 'texts', 'covers'] as const, 'readwrite')
  const done = tx.done
  done.catch(() => undefined)
  /** One refused write ends the whole transaction, and that is reported once, below. */
  const quiet = (p: Promise<unknown>): void => { p.catch(() => undefined) }
  let all: Settings | undefined
  try {
    if (o.sure) {
      const plain = (x: BookRec[]) => JSON.stringify(x.sort((p, q) => (p.id < q.id ? -1 : 1)))
      if (plain(await tx.objectStore('books').getAll()) !== plain(Object.values(o.sure))) throw new Moved()
    }
    for (const [key, text] of o.files?.texts ?? []) {
      const there = await tx.objectStore('texts').get(key)
      if (!there) quiet(tx.objectStore('texts').put(text, key))
      else if (!sameText(there, text)) throw new Taken(key)
    }
    for (const [key, blob] of o.files?.covers ?? []) if (!(await tx.objectStore('covers').getKey(key))) quiet(tx.objectStore('covers').put(blob, key))
    if (o.settings) {
      all = { ...o.settings.base, ...(o.alone ? undefined : ((await tx.objectStore('meta').get('settings')) as Partial<Settings> | undefined)), ...o.settings.change }
      quiet(tx.objectStore('meta').put(all, 'settings'))
    }
    // A tab that has not heard of a new manuscript yet never puts the old one back in its place.
    const moved: string[] = []
    for (const { table, id, value } of c.records) {
      const was = table === 'books' && value && !o.alone ? a.books[id] : undefined
      const there = was && (await tx.objectStore('books').get(id))
      if (there && (there.edition !== was.edition || there.hasText !== was.hasText)) moved.push(id)
    }
    if (moved.length) throw new Moved(moved)
    for (const r of c.records) quiet(r.value === undefined ? tx.objectStore(r.table).delete(r.id) : tx.objectStore(r.table).put(r.value as never, r.id))
    if (c.shelf) quiet(tx.objectStore('meta').put(b.shelf, 'shelf'))
    // Said outright, so the browser finishes it even when the tab is closed right now.
    tx.commit()
  } catch (e) {
    try { tx.abort() } catch { /* It ended by itself. */ }
    throw e
  }
  await done
  return all
}

export async function loadDoc(): Promise<Doc> {
  const d = await db()
  const tx = d.transaction(OPEN)
  const table = async <T>(name: Table) => {
    const all = (await tx.objectStore(name).getAll()) as unknown as (T & { id: string })[]
    return Object.fromEntries(all.map((r) => [r.id, r])) as Record<string, T>
  }
  const [series, books, lines, pieces, shelf] = await Promise.all([table<Series>('series'), table<BookRec>('books'), table<Line>('lines'), table<Piece>('pieces'), tx.objectStore('meta').get('shelf')])
  return tidyDoc({ series, books, lines, pieces, shelf: (shelf as string[] | undefined) ?? EMPTY.shelf })
}

/** Mends links left by an interrupted save, so one lost record can never hide a book. */
export function tidyDoc(d: Doc): Doc {
  const series = { ...d.series }
  const books = { ...d.books }
  for (const s of Object.values(series)) {
    const ids = [...new Set(s.bookIds)].filter((id) => books[id]?.seriesId === s.id)
    if (ids.length !== s.bookIds.length) series[s.id] = { ...s, bookIds: ids }
  }
  for (const b of Object.values(books)) {
    const s = series[b.seriesId]
    if (s && !s.bookIds.includes(b.id)) series[s.id] = { ...s, bookIds: [...s.bookIds, b.id] }
    const pieceIds = [...new Set(b.pieceIds)].filter((id) => d.pieces[id])
    if (pieceIds.length !== b.pieceIds.length) books[b.id] = { ...b, pieceIds }
  }
  const shelf = [...new Set([...d.shelf.filter((id) => series[id]), ...Object.keys(series)])]
  return { ...d, series, books, shelf }
}

export const getMeta = async <T>(key: string): Promise<T | undefined> => (await (await db()).get('meta', key)) as T | undefined
export const setMeta = async (key: string, value: unknown): Promise<void> => { await (await db()).put('meta', value, key) }
