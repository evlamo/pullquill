import { tidyDoc, type Repair } from './mend.ts'
import { deleteDB, openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb'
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

function mergeOrder(was: string[], next: string[], there: string[]): string[] {
  return [...next.filter((k) => !was.includes(k) || there.includes(k)), ...there.filter((k) => !was.includes(k) && !next.includes(k))]
}

/** Only fields actually edited by this tab replace the stored ones. */
function mergeFields(before: object, after: unknown, stored: object) {
  const was = before as Record<string, unknown>, next = after as Record<string, unknown>
  const out: Record<string, unknown> = { ...stored }
  for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (JSON.stringify(was[k]) === JSON.stringify(next[k])) continue
    if (k === 'pieceIds' || k === 'bookIds') out[k] = mergeOrder(was[k] as string[], next[k] as string[], out[k] as string[])
    else if (k in next) out[k] = next[k]
    else delete out[k]
  }
  return out
}

/** When a write failed, include those edits in the safety copy, not an older copy of the other records. */
export function withEdits(was: Doc, here: Doc, there: Doc): Doc {
  const c = changes(was, here)
  for (const { table, id, value } of c.records) {
    const old = was[table][id], stored = there[table][id]
    if (!value) delete there[table][id]
    else there[table][id] = (old && stored ? mergeFields(old, value, stored) : value) as never
  }
  if (c.shelf) there.shelf = mergeOrder(was.shelf, here.shelf, there.shelf)
  return tidyDoc(there)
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
 * stored or nothing is. `sure` is the shelf the author agreed to replace. A solo Undo goes straight to commit before close.
 */
export async function save(a: Doc, b: Doc, o: { files?: Files; settings?: Partial<Settings>; sure?: Shelf; immediate?: boolean; onMerge?: () => void } = {}): Promise<Settings | undefined> {
  const c = changes(a, b)
  if (!c.records.length && !c.shelf && !o.files && !o.settings) return undefined
  const tx = (await db()).transaction([...OPEN, 'texts', 'covers'] as const, 'readwrite')
  const done = tx.done
  done.catch(() => undefined)
  /** One refused write ends the whole transaction, and that is reported once, below. */
  const quiet = (p: Promise<unknown>): void => { p.catch(() => undefined) }
  let all: Settings | undefined
  try {
    if (o.sure && !sameShelf(await records(tx), o.sure)) throw new Moved()
    for (const [key, text] of o.files?.texts ?? []) {
      const there = await tx.objectStore('texts').get(key)
      if (!there) quiet(tx.objectStore('texts').put(text, key))
      else if (!sameText(there, text)) throw new Taken(key)
    }
    for (const [key, blob] of o.files?.covers ?? []) if (!(await tx.objectStore('covers').getKey(key))) quiet(tx.objectStore('covers').put(blob, key))
    // Undo must commit before the tab can close, even before a read can finish.
    // Store only its fields. Fold them into the current settings here or on reopening.
    if (o.settings && o.immediate) quiet(tx.objectStore('meta').put(o.settings, 'undo-settings'))
    else if (o.settings) all = await settingsOf(tx, o.settings)
    if (!o.immediate && !o.sure) {
      for (const r of c.records) {
        const was = a[r.table][r.id]
        if (!was) continue
        const there = await tx.objectStore(r.table).get(r.id)
        if (!there) {
          if (r.value) throw new Error('This record was removed in another tab.')
          continue
        }
        if ('edition' in was && 'edition' in there && (there.edition !== was.edition || there.hasText !== was.hasText)) throw new Moved([r.id])
        if (JSON.stringify(was) === JSON.stringify(there)) continue
        if (!r.value) throw new Error('This record was changed in another tab.')
        r.value = mergeFields(was, r.value, there)
        o.onMerge?.()
      }
      if (c.shelf) {
        const shelf = await tx.objectStore('meta').get('shelf') as string[] | undefined
        if (shelf && JSON.stringify(a.shelf) !== JSON.stringify(shelf)) {
          b = { ...b, shelf: mergeOrder(a.shelf, b.shelf, shelf) }
          o.onMerge?.()
        }
      }
    }
    for (const r of c.records) quiet(r.value === undefined ? tx.objectStore(r.table).delete(r.id) : tx.objectStore(r.table).put(r.value as never, r.id))
    if (c.shelf) quiet(tx.objectStore('meta').put(b.shelf, 'shelf'))
    // Said outright, so the browser finishes it even when the tab is closed right now.
    tx.commit()
  } catch (e) {
    try { tx.abort() } catch { /* It ended by itself. */ }
    throw e
  }
  await done
  if (o.settings && o.immediate) return (await snapshot(false, true)).settings
  return all
}

const ALL = [...OPEN, 'texts', 'covers'] as const
export const DEFAULTS: Settings = { id: 'settings', pen: '', website: '', note: '', textSize: 1, overlay: false, credit: false }
export interface Shelf { doc: Doc; settings: Settings }

type ShelfTransaction = IDBPTransaction<Shape, typeof ALL, 'readonly' | 'readwrite'>

async function settingsOf(tx: ShelfTransaction, change?: Partial<Settings>): Promise<Settings> {
  const meta = tx.objectStore('meta')
  const [stored, undo] = await Promise.all([meta.get('settings'), meta.get('undo-settings')]) as (Partial<Settings> | undefined)[]
  const settings = { ...DEFAULTS, ...stored, ...undo, ...change }
  if (tx.mode === 'readwrite' && meta.put && meta.delete) {
    if (change || undo) await meta.put(settings, 'settings')
    if (undo) await meta.delete('undo-settings')
  }
  return settings
}

/** Read all the records together, both for a backup and for the last check before replacing them. */
async function records(tx: ShelfTransaction, opening?: Repair[], forBackup = false): Promise<Shelf> {
  const table = async <T>(name: Table) => {
    const all = (await tx.objectStore(name).getAll()) as unknown as (T & { id: string })[]
    return Object.fromEntries(all.map((r) => [r.id, r])) as Record<string, T>
  }
  const meta = async (key: string) => tx.objectStore('meta').get(key)
  const [series, books, lines, pieces, shelf, settings] = await Promise.all([table<Series>('series'), table<BookRec>('books'), table<Line>('lines'), table<Piece>('pieces'), meta('shelf'), settingsOf(tx)])
  const raw = { series, books, lines, pieces, shelf: (shelf as string[] | undefined) ?? EMPTY.shelf }
  // Let the ZIP reader check even a record the open shelf cannot display.
  if (forBackup) return { doc: raw, settings }
  // On opening, check only books with active marks. Save the repairs in this same transaction.
  const texts = new Map<string, BookText>()
  if (opening) {
    const marked = new Set(Object.values(lines).filter((l) => l.source === 'book' && l.end > l.start && !l.was).map((l) => l.bookId))
    await Promise.all([...marked].map(async (id) => {
      const b = books[id]
      try {
        const t = b?.hasText && await tx.objectStore('texts').get(`${id}:${b.edition}`)
        if (t) texts.set(id, t)
      } catch { /* Leave the mark alone until the manuscript can be read. */ }
    }))
  }
  const spent = new Set<string>()
  const doc = tidyDoc(raw, opening, texts, spent)
  if (opening && tx.mode === 'readwrite') {
    for (const { table, id, value } of changes(raw, doc).records) {
      const store = tx.objectStore(table)
      if (value) await store.put!(value as never, id)
    }
    // Keep unattached writing. Only retire posts whose words are now in Lines.
    for (const id of spent) await tx.objectStore('pieces').delete!(id)
    if (JSON.stringify(doc.shelf) !== JSON.stringify(raw.shelf)) await tx.objectStore('meta').put!(doc.shelf, 'shelf')
  }
  return { doc, settings }
}

export function sameShelf(a: Shelf, b: Shelf): boolean {
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
  return same(a.doc.shelf, b.doc.shelf) && same(a.settings, b.settings) && TABLES.every((t) => {
    const ids = Object.keys(a.doc[t])
    return ids.length === Object.keys(b.doc[t]).length && ids.every((id) => same(a.doc[t][id], b.doc[t][id]))
  })
}

export async function snapshot(withFiles = false, finishUndo = false, opening?: Repair[]): Promise<Shelf & Files> {
  const tx = (await db()).transaction(ALL, finishUndo ? 'readwrite' : 'readonly')
  tx.done.catch(() => undefined)
  let shelf: Shelf
  try {
    shelf = await records(tx, opening, withFiles)
  } catch (e) {
    // A synchronous refusal does not abort earlier writes by itself.
    try { tx.abort() } catch { /* Already aborted. */ }
    throw e
  }
  const files: Files = { texts: new Map(), covers: new Map() }
  if (withFiles) await Promise.all(Object.values(shelf.doc.books).map(async (b) => {
    const key = `${b.id}:${b.edition}`
    try {
      const text = b.hasText && await tx.objectStore('texts').get(key)
      if (text) files.texts.set(key, text)
    } catch { /* Named in the backup if no copy is in memory. */ }
    try {
      const cover = b.cover && await tx.objectStore('covers').get(b.cover)
      if (b.cover && cover) files.covers.set(b.cover, cover)
    } catch { /* Likewise. */ }
  }))
  await tx.done
  return { ...shelf, ...files }
}

export async function checkStorage(): Promise<void> {
  const tx = (await db()).transaction('meta', 'readwrite')
  tx.done.catch(() => undefined)
  try {
    await tx.store.put(true, 'write-check')
    await tx.store.delete('write-check')
    await tx.done
  } catch (e) {
    try { tx.abort() } catch { /* Already aborted. */ }
    throw e
  }
}

export const loadDoc = async (): Promise<Doc> => (await snapshot()).doc

export const getMeta = async <T>(key: string): Promise<T | undefined> => (await (await db()).get('meta', key)) as T | undefined
export const setMeta = async (key: string, value: unknown): Promise<void> => { await (await db()).put('meta', value, key) }
