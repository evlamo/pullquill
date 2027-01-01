import { create } from 'zustand'
import { indexBook, type Book } from '../text/book.ts'
import type { BookText } from '../text/types.ts'
import type { VideoKind } from '../render/encode.ts'
import { checkStorage, db, DEFAULTS, loadDoc, Moved, sameShelf, sameText, save, snapshot, Taken, wipe, withEdits, type AnyText, type Files, type Shelf } from './db.ts'
import { repairs, type Repair } from './mend.ts'
import { EMPTY, newId, titleOf, type Doc, type Settings } from './model.ts'

/** All state. Changes to the document go through commit(), which saves and can be undone. */

/** One step that Undo takes back. A restored backup may have changed settings too, and they go back with it. */
interface Step { doc: Doc; label: string; settings?: { was: Partial<Settings>; now: Partial<Settings> } }

interface State {
  ready: boolean
  /** Set when the browser refuses to store anything. */
  storage: 'ok' | 'blocked' | 'full'
  opening?: 'unreadable' | 'unsaved'
  repairNote?: string
  doc: Doc
  past: Step[]
  future: Step[]
  settings: Settings
  video: VideoKind | 'checking'
  coverUrls: Record<string, string>
  toast: { id: number; text: string; undo?: boolean; bad?: boolean } | null
}

export { DEFAULTS }
const KEEP = 100

export const useStore = create<State>(() => ({
  ready: false, storage: 'ok', doc: EMPTY, past: [], future: [], settings: DEFAULTS, video: 'checking', coverUrls: {}, toast: null,
}))

const { getState: get, setState: set } = useStore

let toastId = 0
export function toast(text: string, o: { undo?: boolean; bad?: boolean } = {}): void {
  set({ toast: { id: ++toastId, text, ...o } })
}
export const clearToast = (): void => set({ toast: null })

// Saving

let saved: Doc = EMPTY
let timer: ReturnType<typeof setTimeout> | undefined
let writing: Promise<void> = Promise.resolve()
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pullquill')

let wrote = 0
/** The first change is saved at once. Quick ones after it are gathered up. */
function scheduleSave(): void {
  clearTimeout(timer)
  if (Date.now() - wrote > 1000) void flush()
  else timer = setTimeout(() => void flush(), 250)
}

/** Manuscripts and covers that are not stored yet. Each goes in together with the record that points to it. */
const waiting: Files = { texts: new Map(), covers: new Map() }
/** Settings changed here and not stored yet. Only these are written, so a second tab keeps the ones it changed. */
let mine: Partial<Settings> = {}
/** No other tab was open when this one started, and none was heard since. */
let alone = false
let heard = false
/** What the last write handed over, and whether the browser is still busy with it. */
let sent: Doc | null = null
let busy = false
/** Set while a restored backup is only in this tab. It is stored as a whole or not at all. */
let whole = false
let refresh = false
let immediate: Doc | undefined
const changedElsewhere = () => { refresh = true }


/** What is waiting and belongs to a book in this state. A file no book points to is not stored. */
function filesFor(d: Doc): Files | undefined {
  const files: Files = { texts: new Map(), covers: new Map() }
  for (const b of Object.values(d.books)) {
    const key = textKey(b.id, b.edition)
    const text = b.hasText && waiting.texts.get(key)
    const cover = b.cover && waiting.covers.get(b.cover)
    if (text) files.texts.set(key, text)
    if (b.cover && cover) files.covers.set(b.cover, cover)
  }
  return files.texts.size || files.covers.size ? files : undefined
}

/** Writes everything still waiting. Safe to call at any time. */
export function flush(): Promise<void> {
  clearTimeout(timer)
  wrote = Date.now()
  writing = writing.then(write).then(async () => {
    if (!refresh || get().storage !== 'ok') return
    refresh = false
    try { await refreshShelf() } catch (e) { refresh = true; throw e }
  }).catch(failed)
  return writing
}

async function write(): Promise<void> {
  // Never save part of a repair with a later edit. Retry against what is there now.
  if (get().opening === 'unsaved') {
    try { await snapshot(false, true, []) } catch (e) { return failed(e) }
    set({ opening: undefined })
  }
  for (let n = 0; n < 9; n++) {
    const from = saved
    const to = get().doc
    const files = filesFor(to)
    const change = Object.keys(mine).length ? mine : undefined

    if (from === to && !files && !change && get().storage === 'ok') return
    try {
      const direct = (alone || !get().ready) && immediate === to && !files
      immediate = undefined
      const saving = save(from, to, { files, settings: change, immediate: direct, onMerge: changedElsewhere })
      sent = direct ? to : null
      busy = true
      const all = await saving.finally(() => { busy = false })
      stored(from, to, files, change, all)
      whole = false
      // A book that came back with Undo may have lost its files in the meantime.
      if (await missing(from, to)) continue
      if (get().storage !== 'ok') {
        await refreshShelf()
        await checkStorage()
        set({ storage: 'ok', opening: undefined })
      }
      return
    } catch (e) {
      if (e instanceof Taken) await renumber(e.key)
      else if (e instanceof Moved) await takeTheirs(e.ids)
      else {
        // No room for a file of a new book. Its marks are stored all the same. Nothing that is stored is given up for it.
        if (saved === from && files && !whole && adds(from, to, files)) {
          try {
            const all = await save(from, to, { settings: change, onMerge: changedElsewhere })
            stored(from, to, undefined, change, all)
          } catch { /* Then there is no room for anything. */ }
        }
        return failed(e)
      }
    }
  }
  failed(new Error('The shelf keeps changing.'))
}

/** Notes what is in storage now, and tells the other tabs. */
function stored(from: Doc, to: Doc, files: Files | undefined, change: Partial<Settings> | undefined, all: Settings | undefined): void {
  saved = to
  for (const [key, text] of files?.texts ?? []) if (waiting.texts.get(key) === text) waiting.texts.delete(key)
  for (const [key, blob] of files?.covers ?? []) if (waiting.covers.get(key) === blob) waiting.covers.delete(key)
  if (change && all) {
    mine = Object.fromEntries(Object.entries(mine).filter(([k, v]) => change[k as keyof Settings] !== v))
    set({ settings: { ...all, ...mine } })
    channel?.postMessage('settings')
  }
  if (from !== to) channel?.postMessage('changed')
}

/** Whether these files only add to what is stored, so that a record saved without them takes nothing away. */
const adds = (from: Doc, to: Doc, files: Files): boolean => Object.values(to.books).every((b) => {
  const was = from.books[b.id]
  return !(files.texts.has(textKey(b.id, b.edition)) && was?.hasText && was.edition !== b.edition) && !(b.cover && files.covers.has(b.cover) && was?.cover && was.cover !== b.cover)
})

/** Files that books point to since this step and that are in memory only. They wait for the next write. */
async function missing(from: Doc, to: Doc): Promise<boolean> {
  let some = false
  for (const b of Object.values(to.books)) {
    const was = from.books[b.id]
    if (was === b) continue
    const key = textKey(b.id, b.edition)
    const text = b.hasText && !(was?.hasText && was.edition === b.edition) && books.get(key)
    const cover = b.cover && was?.cover !== b.cover && blobs.get(b.cover)
    if (text && !(await (await db()).getKey('texts', key))) { waiting.texts.set(key, plainText(text)); some = true }
    if (b.cover && cover && !(await (await db()).getKey('covers', b.cover))) { waiting.covers.set(b.cover, cover); some = true }
  }
  return some
}

/**
 * The one place that gives out numbers for manuscripts. A number that this book ever had, in storage, in memory or in a
 * step of Undo or Redo, is never given to another manuscript.
 */
export async function nextEdition(bookId: string): Promise<number> {
  const s = get()
  const keys = [...books.keys(), ...waiting.texts.keys()]
  try { keys.push(...(await (await db()).getAllKeys('texts'))) } catch { /* Then only this tab has any. */ }
  const used = keys.filter((k) => k.startsWith(`${bookId}:`)).map((k) => Number(k.slice(bookId.length + 1)) || 0)
  for (const d of [s.doc, saved, ...[...s.past, ...s.future].map((h) => h.doc)]) used.push(d.books[bookId]?.edition ?? 0)
  return Math.max(0, ...used) + 1
}

/** The number a manuscript gets: the one it asks for, unless another manuscript has it or may have had it. */
export async function editionFor(bookId: string, wanted: number, text: BookText): Promise<number> {
  const there = await textAt(textKey(bookId, wanted)).catch(() => undefined)
  if (there) return sameText(there, text) ? wanted : nextEdition(bookId)
  const s = get()
  return [s.doc, ...[...s.past, ...s.future].map((h) => h.doc)].some((d) => d.books[bookId]?.hasText && d.books[bookId].edition === wanted) ? nextEdition(bookId) : wanted
}

/** Another tab stored another manuscript under this number. The one in this tab gets a new number in every step. */
async function renumber(key: string): Promise<void> {
  const at = key.lastIndexOf(':')
  const [id, old] = [key.slice(0, at), Number(key.slice(at + 1))]
  const edition = await nextEdition(id)
  const [book, text] = [books.get(key), waiting.texts.get(key)]
  if (book) books.set(textKey(id, edition), book)
  if (text) waiting.texts.set(textKey(id, edition), text)
  books.delete(key)
  waiting.texts.delete(key)
  note((d) => (d.books[id]?.edition === old ? { ...d, books: { ...d.books, [id]: { ...d.books[id], edition } } } : d))
}

/** Another tab gave these books another manuscript while this tab had changes waiting. That one stays, and the page says so. */
async function takeTheirs(moved: string[]): Promise<void> {
  const theirs = await loadDoc()
  // One that is gone by now has nothing to take.
  const ids = moved.filter((id) => theirs.books[id])
  if (!ids.length) return
  const take = (d: Doc): Doc => ids.reduce((x, id) => withBook(x, theirs, id), d)
  saved = take(saved)
  set((s) => ({ doc: take(s.doc) }))
  toast(`Another tab changed the manuscript of ${ids.map((id) => `“${titleOf(get().doc.books[id])}”`).join(' and ')}. This tab shows that one now, with its marks. Changes you made to it here in the last moment are not in it.`, { bad: true })
}

/** One book with its marks and posts as they are in another state. Its series stays as it is here. */
const withBook = (d: Doc, from: Doc, id: string): Doc => {
  const own = <T extends { bookId: string }>(here: Record<string, T>, there: Record<string, T>) => Object.fromEntries([...Object.entries(here).filter(([, x]) => x.bookId !== id), ...Object.entries(there).filter(([, x]) => x.bookId === id)])
  return { ...d, books: { ...d.books, [id]: { ...from.books[id]!, seriesId: d.books[id]!.seriesId } }, lines: own(d.lines, from.lines), pieces: own(d.pieces, from.pieces) }
}

/** What a change brings along that is not in the records. */
export interface Brought { files: Files; settings?: Partial<Settings>; sure?: Shelf }

/**
 * A change that puts manuscripts, covers or settings in place. All of it is stored first, in one transaction, and only
 * then shown. If the browser refuses, this throws and nothing is changed. Only when the browser already saved nothing
 * before does it work in this tab alone, and then the answer is false.
 */
export function commitWhole(label: string, next: (d: Doc) => Doc, o: Brought): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    await write()
    const keep = get().storage === 'ok'
    const before = get().doc
    const to = next(before)
    const change = o.settings && Object.keys(o.settings).length ? o.settings : undefined
    const now = get().settings
    const was = change && Object.fromEntries(Object.keys(change).map((k) => [k, now[k as keyof Settings]]))
    let all: Settings | undefined
    if (keep) {
      const from = saved
      if (o.sure && !sameShelf(get(), o.sure)) throw new Moved()
      all = await save(from, to, { files: o.files, settings: change, sure: o.sure, onMerge: changedElsewhere })
      stored(from, to, o.files, change, all)
    } else {
      for (const [key, text] of o.files.texts) waiting.texts.set(key, text)
      for (const [key, blob] of o.files.covers) waiting.covers.set(key, blob)
      mine = { ...mine, ...change }
      whole = true
    }
    for (const [key, text] of o.files.texts) books.set(key, indexBook(text))
    for (const [key, blob] of o.files.covers) remember(key, blob)
    lastKey = ''
    // Something typed while this was written is not lost: the change is made once more on top of it.
    set((s) => ({ doc: s.doc === before ? to : next(s.doc), settings: { ...s.settings, ...change }, past: [...s.past, { doc: s.doc, label, settings: change && { was: was!, now: change } }].slice(-KEEP), future: [], toast: staleToast(s.toast) }))
    useTexts.setState((s) => ({ n: s.n + 1 }))
    if (get().doc !== saved) scheduleSave()
    return keep
  }
  const done = writing.then(run)
  writing = done.then(() => undefined, () => undefined)
  return done
}

/** Why the browser did not store something, in words for the author. */
export const whyNot = (e: unknown): string => (isFull(e) ? 'This browser’s storage is full' : 'This browser won’t let Pullquill save')
const isFull = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

function failed(e: unknown): void {
  set({ storage: isFull(e) ? 'full' : 'blocked' })
}

if (typeof window !== 'undefined') {
  addEventListener('pagehide', () => void flush())
  // Where a change is not handed over the moment it is made, the browser asks before the tab closes.
  addEventListener('beforeunload', (e) => {
    const { doc, storage } = get()
    const open = storage === 'ok' && (doc !== saved || Object.keys(mine).length > 0)
    const handed = alone && !waiting.texts.size && !waiting.covers.size && (!busy || sent === doc)
    void flush()
    if (open && !handed) e.preventDefault()
  })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush() })
}

let lastKey = ''
let lastAt = 0

/** Undo on a toast belongs to the change it names. After any other change it would undo that one, so the toast goes. */
const staleToast = (t: State['toast']): State['toast'] => (t?.undo ? null : t)

/** Changes the document. Quick changes of the same kind, such as typing, count as one step. Says whether anything changed. */
export function commit(label: string, change: (d: Doc) => Doc, group = ''): boolean {
  const before = get().doc
  const next = change(before)
  if (next === before) return false
  const now = Date.now()
  const join = group && group === lastKey && now - lastAt < 1500 && get().past.length > 0
  lastKey = group
  lastAt = now
  set((s) => ({ doc: next, past: join ? s.past : [...s.past, { doc: before, label }].slice(-KEEP), future: [], toast: staleToast(s.toast) }))
  scheduleSave()
  return true
}

/** Notes something that is no step to undo, such as a download or a book that was opened. It holds in every step kept, so undo does not take it back. */
export function note(change: (d: Doc) => Doc): void {
  const each = <T extends { doc: Doc }>(h: T): T => ({ ...h, doc: change(h.doc) })
  set((s) => ({ doc: change(s.doc), past: s.past.map(each), future: s.future.map(each) }))
  scheduleSave()
}

/** The step, and its book when a shelf of several leaves that open: "in Tide: mark a line". The screen may show another one. */
function named(label: string, a: Doc, b: Doc): string {
  const ids = Object.keys({ ...a.books, ...b.books })
  const all = (d: Doc, id: string) => JSON.stringify([d.books[id], [d.lines, d.pieces].map((x) => Object.values(x).filter((y) => y.bookId === id))])
  const changed = ids.length > 1 ? ids.filter((id) => all(a, id) !== all(b, id)) : []
  const rec = changed.length === 1 && (a.books[changed[0]!] ?? b.books[changed[0]!])
  return `${rec ? ` in ${titleOf(rec)}` : ''}: ${label.toLowerCase()}`
}

export const undo = (): void => step('past', 'future', 'Undone')
export const redo = (): void => step('future', 'past', 'Redone')

function step(from: 'past' | 'future', to: 'past' | 'future', says: string): void {
  const s = get()
  const last = s[from].at(-1)
  if (!last) return
  lastKey = ''
  const back: Partial<Settings> = {}
  if (last.settings) {
    const [here, there] = from === 'past' ? [last.settings.now, last.settings.was] : [last.settings.was, last.settings.now]
    // A setting the author changed since then is no part of this step, and stays.
    for (const k of Object.keys(there) as (keyof Settings)[]) if (s.settings[k] === here[k]) Object.assign(back, { [k]: there[k] })
    mine = { ...mine, ...back }
  }
  set({ doc: last.doc, settings: { ...s.settings, ...back }, [from]: s[from].slice(0, -1), [to]: [...s[to], { ...last, doc: s.doc }] })
  const message = `${says}${named(last.label, s.doc, last.doc)}`
  const returning = Object.values(last.doc.books).filter((b) => {
    const was = s.doc.books[b.id]
    return (b.hasText && (!was?.hasText || was.edition !== b.edition)) || (b.cover && b.cover !== was?.cover)
  })
  // A solo Undo hands over the records immediately. The old page can still have cleared the files.
  immediate = last.doc
  if (!returning.length && !last.settings) { toast(message); void flush(); return }
  clearToast()
  writing = flush().then(async () => {
    if (get().doc !== last.doc) return
    const lost: string[] = []
    for (const b of returning) {
      const d = await db()
      if (b.hasText && !await d.getKey('texts', textKey(b.id, b.edition))) lost.push(`the manuscript of “${titleOf(b)}”`)
      if (b.cover && !await d.getKey('covers', b.cover)) lost.push(`the cover of “${titleOf(b)}”`)
    }
    if (get().doc !== last.doc) return
    if (lost.length) toast(`Missing from this browser: ${lost.join(' and ')}. Add the file again in Details.`, { bad: true })
    else if (get().storage === 'ok') toast(message)
  }).catch(failed)
}

// Manuscripts and covers

const books = new Map<string, Book>()
const reading = new Map<string, Promise<Book | null>>()
/** Goes up when a manuscript arrives, so screens waiting for one draw again. */
export const useTexts = create<{ n: number }>(() => ({ n: 0 }))

/** Key for one edition. An old edition stays until nothing can undo back to it. */
export const textKey = (bookId: string, edition: number) => `${bookId}:${edition}`

export function bookOf(bookId: string): Book | null {
  const rec = get().doc.books[bookId]
  if (!rec?.hasText) return null
  return books.get(textKey(bookId, rec.edition)) ?? null
}

export async function loadText(bookId: string): Promise<Book | null> {
  const rec = get().doc.books[bookId]
  if (!rec?.hasText) return null
  const key = textKey(bookId, rec.edition)
  const have = books.get(key)
  if (have) return have
  let p = reading.get(key)
  if (!p) {
    p = (async () => {
      const text = await (await db()).get('texts', key)
      if (!text) return null
      const b = indexBook(text)
      books.set(key, b)
      useTexts.setState((s) => ({ n: s.n + 1 }))
      return b
    })().finally(() => reading.delete(key))
    reading.set(key, p)
  }
  return p
}

/** A manuscript as it is stored, without the index that is made from it. */
export const plainText = (b: AnyText): BookText => ({ paras: [...b.paras], chapters: [...b.chapters] })

/** The manuscript under this number, from memory or storage. */
export async function textAt(key: string): Promise<BookText | undefined> {
  const have = books.get(key) ?? waiting.texts.get(key)
  return have ? plainText(have) : (await db()).get('texts', key)
}

/** Takes a manuscript in. It is stored with the book that points to it. A number that another one has is never used again, so the answer says which it got. */
export async function putText(bookId: string, edition: number, text: BookText): Promise<{ book: Book; edition: number }> {
  const n = await editionFor(bookId, edition, text)
  const book = indexBook(text)
  books.set(textKey(bookId, n), book)
  waiting.texts.set(textKey(bookId, n), text)
  useTexts.setState((s) => ({ n: s.n + 1 }))
  return { book, edition: n }
}

const pictures = new Map<string, Promise<ImageBitmap | null>>()

export function coverPicture(key: string): Promise<ImageBitmap | null> {
  let p = pictures.get(key)
  if (!p) {
    p = (async () => {
      const blob = await coverBlob(key)
      return blob ? createImageBitmap(blob) : null
    })()
    pictures.set(key, p)
  }
  return p
}

/** Covers kept in memory too, so work goes on when storage is blocked. */
const blobs = new Map<string, Blob>()
export async function coverBlob(key: string): Promise<Blob | undefined> {
  const have = blobs.get(key)
  if (have) return have
  try {
    const b = await (await db()).get('covers', key)
    if (b) blobs.set(key, b)
    return b
  } catch {
    return undefined
  }
}

export const sameBytes = async (a: Blob, b: Blob): Promise<boolean> => {
  if (a === b) return true
  if (a.size !== b.size) return false
  const [x, y] = [new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer())]
  return x.every((v, n) => v === y[n])
}

function remember(key: string, blob: Blob): void {
  const old = get().coverUrls[key]
  blobs.set(key, blob)
  pictures.delete(key)
  set((s) => ({ coverUrls: { ...s.coverUrls, [key]: URL.createObjectURL(blob) } }))
  if (old) URL.revokeObjectURL(old)
}

/** Takes a cover in. It is stored with the book that points to it, and never over another one: the answer is the key it got. */
export async function putCover(key: string, blob: Blob): Promise<string> {
  const there = await coverBlob(key)
  const at = there && !(await sameBytes(there, blob)) ? `cover-${newId()}` : key
  remember(at, blob)
  waiting.covers.set(at, blob)
  return at
}

export async function loadCoverUrls(): Promise<void> {
  const urls: Record<string, string> = {}
  for (const b of Object.values(get().doc.books)) {
    if (!b.cover || get().coverUrls[b.cover]) continue
    const blob = await coverBlob(b.cover)
    if (blob) urls[b.cover] = URL.createObjectURL(blob)
  }
  if (Object.keys(urls).length) set((s) => ({ coverUrls: { ...s.coverUrls, ...urls } }))
}

const TAB = 'pullquill-tab'
/** Held for as long as this tab is open. */
const holdTab = () => void navigator.locks?.request(TAB, { mode: 'shared' }, () => new Promise(() => {}))
/** Runs only while no other tab is open. Another tab may still undo a delete, and needs the files for it. */
const whenAlone = async (run: () => Promise<void>): Promise<void> => { await navigator.locks?.request(TAB, { ifAvailable: true }, (lock) => (lock ? run() : undefined)) }

/** Removes manuscripts and covers no record points to any more. Run at start, when nothing can be undone. The books are read in the same transaction, so a file another tab adds right now is never taken for an old one. */
async function sweep(): Promise<void> {
  const tx = (await db()).transaction(['books', 'texts', 'covers'], 'readwrite')
  const all = await tx.objectStore('books').getAll()
  const texts = new Set(all.map((b) => textKey(b.id, b.edition)))
  const covers = new Set(all.map((b) => b.cover))
  for (const k of await tx.objectStore('texts').getAllKeys()) if (!texts.has(k)) await tx.objectStore('texts').delete(k)
  for (const k of await tx.objectStore('covers').getAllKeys()) if (!covers.has(k)) await tx.objectStore('covers').delete(k)
  await tx.done
}

/** A manuscript that never fit is gone after a restart. The book says so, and asks for the file again. */
async function tellLost(): Promise<void> {
  const have = new Set(await (await db()).getAllKeys('texts'))
  const lost = Object.values(get().doc.books).filter((b) => b.hasText && !have.has(textKey(b.id, b.edition)))
  if (!lost.length) return
  note((d) => ({ ...d, books: { ...d.books, ...Object.fromEntries(lost.map((b) => [b.id, { ...b, hasText: false }])) } }))
  toast(`This browser did not keep the manuscript of ${lost.map((b) => `“${titleOf(b)}”`).join(' and ')}. The marks and captions are here. Open the book and add the file again.`, { bad: true })
}

// Settings

export async function saveSettings(change: Partial<Settings>): Promise<void> {
  mine = { ...mine, ...change }
  set({ settings: { ...get().settings, ...change } })
  await flush()
}

/** One read for the whole ZIP. Only unavailable files may come from this tab. */
export async function backupShelf(missing: (what: string) => void): Promise<Shelf & Files> {
  await flush()
  const before = saved
  const here = get()
  const edits = mine
  let copy: Shelf & Files
  try {
    copy = await snapshot(true)
  } catch (e) {
    failed(e)
    // A blocked browser may have new writing that exists only here. Never offer an empty copy.
    if (here.doc === before || !Object.keys(here.doc.books).length) throw e
    missing('work outside this tab')
    copy = { doc: before, settings: here.settings, texts: new Map(), covers: new Map() }
  }
  if (here.doc !== before) copy.doc = copy.doc === before ? here.doc : withEdits(before, here.doc, copy.doc)
  copy.settings = { ...copy.settings, ...edits }
  for (const b of Object.values(copy.doc.books)) {
    const key = textKey(b.id, b.edition)
    const text = waiting.texts.get(key) ?? books.get(key)
    if (text && !copy.texts.has(key)) copy.texts.set(key, plainText(text))
    const cover = b.cover && blobs.get(b.cover)
    if (b.cover && cover && !copy.covers.has(b.cover)) copy.covers.set(b.cover, cover)
  }
  return copy
}

/** A tab update must not land over typing that happened during the read. */
export async function refreshShelf(): Promise<void> {
  const before = get()
  const latest = await snapshot()
  if (get().doc !== before.doc || before.doc !== saved || Object.keys(mine).length || filesFor(before.doc)) {
    refresh = true
    return
  }
  if (!sameShelf(before, latest)) {
    saved = latest.doc
    set((s) => ({ ...latest, past: [], future: [], toast: staleToast(s.toast) }))
    await loadCoverUrls()
  }
}

// Starting

export async function reload(): Promise<void> {
  const before = get().doc
  const changes: Repair[] = []
  const { doc, settings } = await snapshot(false, true, changes).catch(async (e) => {
    changes.length = 0
    const copy = await snapshot(false, false, changes)
    failed(e)
    set({ opening: 'unsaved' })
    return copy
  })
  if (changes.length) {
    const text = `On opening your shelf: ${repairs(changes)}.`
    set({ repairNote: text })
    toast(text.length <= 150 ? text : `${changes.length === 1 ? '1 repair' : `${changes.length} repairs`}. See the list on your Shelf under Backup.`)
  }
  // Another tab, or an older version of this page, may have put another manuscript under a number this tab has in memory.
  for (const b of Object.values(doc.books)) {
    const key = textKey(b.id, b.edition)
    const have = books.get(key)
    const there = have && !waiting.texts.has(key) && (await (await db()).get('texts', key))
    if (there && !sameText(there, have)) { books.set(key, indexBook(there)); useTexts.setState((s) => ({ n: s.n + 1 })) }
  }
  if (get().doc !== before) { refresh = true; return }
  saved = doc
  set((s) => ({ doc, settings: { ...settings, ...mine }, past: [], future: [], toast: staleToast(s.toast) }))
  await loadCoverUrls()
}

export async function start(): Promise<void> {
  channel?.addEventListener('message', (e) => {
    heard = true
    alone = false
    if (e.data === 'here') return
    refresh = true
    if (get().ready) void flush()
  })
  channel?.postMessage('here')
  try {
    await reload().catch((e) => {
      set({ opening: 'unreadable' })
      throw e
    })
    if (get().opening !== 'unsaved') await whenAlone(async () => {
      alone = !!channel && !heard
      await sweep()
      await tellLost()
    })
  } catch (e) {
    failed(e)
  }
  holdTab()
  set({ ready: true })
  // The video code is large, so it loads after the first screen is up.
  const { checkVideo } = await import('../render/encode.ts')
  set({ video: await checkVideo() })
  if (refresh) await flush()
}

export async function deleteEverything(): Promise<void> {
  clearTimeout(timer)
  await writing
  saved = EMPTY
  waiting.texts.clear()
  waiting.covers.clear()
  mine = {}
  whole = false
  books.clear()
  pictures.clear()
  blobs.clear()
  for (const u of Object.values(get().coverUrls)) URL.revokeObjectURL(u)
  set((s) => ({ doc: EMPTY, opening: undefined, repairNote: undefined, past: [], future: [], settings: DEFAULTS, coverUrls: {}, toast: staleToast(s.toast) }))
  await wipe()
  channel?.postMessage('changed')
}
