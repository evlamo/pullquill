import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { BookText } from '../text/types.ts'
import { EMPTY, SCHEMA, type BookRec, type Doc, type Line, type Piece, type Series } from './model.ts'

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
const OPEN: (Table | 'meta')[] = [...TABLES, 'meta']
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

export async function saveChanges(a: Doc, b: Doc): Promise<void> {
  const c = changes(a, b)
  if (!c.records.length && !c.shelf) return
  const tx = (await db()).transaction(OPEN, 'readwrite')
  for (const r of c.records) {
    if (r.value === undefined) void tx.objectStore(r.table).delete(r.id)
    else void tx.objectStore(r.table).put(r.value as never, r.id)
  }
  if (c.shelf) void tx.objectStore('meta').put(b.shelf, 'shelf')
  await tx.done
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
    const ids = s.bookIds.filter((id) => books[id]?.seriesId === s.id)
    if (ids.length !== s.bookIds.length) series[s.id] = { ...s, bookIds: ids }
  }
  for (const b of Object.values(books)) {
    const s = series[b.seriesId]
    if (s && !s.bookIds.includes(b.id)) series[s.id] = { ...s, bookIds: [...s.bookIds, b.id] }
    const pieceIds = b.pieceIds.filter((id) => d.pieces[id])
    if (pieceIds.length !== b.pieceIds.length) books[b.id] = { ...b, pieceIds }
  }
  const shelf = [...d.shelf.filter((id) => series[id]), ...Object.keys(series).filter((id) => !d.shelf.includes(id))]
  return { ...d, series, books, shelf }
}

export const getMeta = async <T>(key: string): Promise<T | undefined> => (await (await db()).get('meta', key)) as T | undefined
export const setMeta = async (key: string, value: unknown): Promise<void> => { await (await db()).put('meta', value, key) }
