import { create } from 'zustand'
import { stamped } from '../kit/ready.ts'
import { indexBook, type Book } from '../text/book.ts'
import type { BookText } from '../text/types.ts'
import type { VideoKind } from '../render/encode.ts'
import { db, getMeta, loadDoc, saveChanges, wipe } from './db.ts'
import { EMPTY, titleOf, type Doc, type Settings } from './model.ts'

/** All state. Changes to the document go through commit(), which saves and can be undone. */

interface State {
  ready: boolean
  /** Set when the browser refuses to store anything. */
  storage: 'ok' | 'blocked' | 'full'
  doc: Doc
  past: { doc: Doc; label: string }[]
  future: { doc: Doc; label: string }[]
  settings: Settings
  video: VideoKind | 'checking'
  coverUrls: Record<string, string>
  toast: { id: number; text: string; undo?: boolean; bad?: boolean } | null
}

const DEFAULTS: Settings = { id: 'settings', pen: '', website: '', note: '', textSize: 1, overlay: false, credit: false }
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
  timer = setTimeout(() => void flush(), Date.now() - wrote > 1000 ? 0 : 250)
}

/** Files and settings the browser refused. Each is tried again with the next save, and the warning stays until all of them are stored. */
const owed = new Map<string, () => Promise<unknown>>()

async function store(name: string, put: () => Promise<unknown>): Promise<void> {
  try {
    await put()
    owed.delete(name)
  } catch (e) {
    owed.set(name, put)
    failed(e)
  }
}

/** Writes everything still waiting. Safe to call at any time. */
export function flush(): Promise<void> {
  clearTimeout(timer)
  wrote = Date.now()
  writing = writing.then(async () => {
    const from = saved
    const to = get().doc
    if (from === to && !owed.size) return
    try {
      if (from !== to) {
        await saveChanges(from, to)
        saved = to
        channel?.postMessage('changed')
      }
      await keepFiles(from, to)
      if (!owed.size && get().storage !== 'ok') set({ storage: 'ok' })
    } catch (e) {
      failed(e)
    }
  })
  return writing
}

/**
 * Every manuscript and cover the books point to is stored too. A book that comes back with Undo may have lost its
 * files in the meantime, and a file that did not fit is tried again. A file no book points to is let go.
 */
async function keepFiles(from: Doc, to: Doc): Promise<void> {
  const wanted = new Set<string>()
  for (const b of Object.values(to.books)) {
    const was = from.books[b.id]
    const key = textKey(b.id, b.edition)
    const text = b.hasText && books.get(key)
    const cover = b.cover && blobs.get(b.cover)
    if (b.hasText) wanted.add(`texts ${key}`)
    if (b.cover) wanted.add(`covers ${b.cover}`)
    if (text && !(was?.hasText && was.edition === b.edition) && !(await (await db()).getKey('texts', key))) await storeText(key, { paras: [...text.paras], chapters: [...text.chapters] })
    if (b.cover && cover && was?.cover !== b.cover && !(await (await db()).getKey('covers', b.cover))) await storeCover(b.cover, cover)
  }
  for (const [name, put] of [...owed]) {
    if (name === 'settings' || wanted.has(name)) await store(name, put)
    else owed.delete(name)
  }
}

const storeText = (key: string, text: BookText) => store(`texts ${key}`, async () => (await db()).put('texts', text, key))
const storeCover = (key: string, blob: Blob) => store(`covers ${key}`, async () => (await db()).put('covers', blob, key))

function failed(e: unknown): void {
  const full = e instanceof DOMException && e.name === 'QuotaExceededError'
  set({ storage: full ? 'full' : 'blocked' })
}

if (typeof window !== 'undefined') {
  addEventListener('pagehide', () => void flush())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush() })
}

let lastKey = ''
let lastAt = 0

/** Undo on a toast belongs to the change it names. After any other change it would undo that one, so the toast goes. */
const staleToast = (t: State['toast']): State['toast'] => (t?.undo ? null : t)

/** Changes the document. Quick changes of the same kind, such as typing, count as one step. Says whether anything changed. */
export function commit(label: string, change: (d: Doc) => Doc, group = ''): boolean {
  const before = stamped(get().doc)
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

export function undo(): void {
  const { past, doc, future } = get()
  const last = past.at(-1)
  if (!last) return
  lastKey = ''
  set({ doc: last.doc, past: past.slice(0, -1), future: [...future, { doc, label: last.label }] })
  toast(`Undone${named(last.label, doc, last.doc)}`)
  scheduleSave()
}

export function redo(): void {
  const { past, doc, future } = get()
  const next = future.at(-1)
  if (!next) return
  lastKey = ''
  set({ doc: next.doc, future: future.slice(0, -1), past: [...past, { doc, label: next.label }] })
  toast(`Redone${named(next.label, doc, next.doc)}`)
  scheduleSave()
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

export async function putText(bookId: string, edition: number, text: BookText): Promise<Book> {
  const b = indexBook(text)
  books.set(textKey(bookId, edition), b)
  await storeText(textKey(bookId, edition), text)
  useTexts.setState((s) => ({ n: s.n + 1 }))
  return b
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

export async function putCover(key: string, blob: Blob): Promise<void> {
  blobs.set(key, blob)
  pictures.delete(key)
  set((s) => ({ coverUrls: { ...s.coverUrls, [key]: URL.createObjectURL(blob) } }))
  await storeCover(key, blob)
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

/** Removes manuscripts and covers no record points to any more. Run at start, when nothing can be undone. */
async function sweep(doc: Doc): Promise<void> {
  const d = await db()
  const texts = new Set(Object.values(doc.books).map((b) => textKey(b.id, b.edition)))
  for (const k of await d.getAllKeys('texts')) if (!texts.has(k)) await d.delete('texts', k)
  const covers = new Set(Object.values(doc.books).map((b) => b.cover))
  for (const k of await d.getAllKeys('covers')) if (!covers.has(k)) await d.delete('covers', k)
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

/** Fields changed here and not stored yet. Only these are written, so a second tab keeps the ones it changed. */
let mine: Partial<Settings> = {}

export async function saveSettings(change: Partial<Settings>): Promise<void> {
  mine = { ...mine, ...change }
  set({ settings: { ...get().settings, ...change } })
  await store('settings', async () => {
    const now = mine
    const tx = (await db()).transaction('meta', 'readwrite')
    const all = { ...get().settings, ...((await tx.store.get('settings')) as Partial<Settings> | undefined), ...now }
    await tx.store.put(all, 'settings')
    await tx.done
    if (mine === now) mine = {}
    set({ settings: { ...all, ...mine } })
  })
}

// Starting

export async function reload(): Promise<void> {
  const doc = await loadDoc()
  const settings = { ...DEFAULTS, ...(await getMeta<Settings>('settings')), ...mine }
  saved = doc
  set((s) => ({ doc, settings, past: [], future: [], toast: staleToast(s.toast) }))
  await loadCoverUrls()
}

export async function start(): Promise<void> {
  try {
    await reload()
    await whenAlone(async () => {
      await sweep(get().doc)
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
  channel?.addEventListener('message', () => {
    // Another tab saved. Take its version unless this tab has something of its own waiting.
    if (get().doc === saved) void reload().catch(failed)
  })
}

export async function deleteEverything(): Promise<void> {
  clearTimeout(timer)
  await writing
  saved = EMPTY
  owed.clear()
  mine = {}
  books.clear()
  pictures.clear()
  blobs.clear()
  for (const u of Object.values(get().coverUrls)) URL.revokeObjectURL(u)
  set((s) => ({ doc: EMPTY, past: [], future: [], settings: DEFAULTS, coverUrls: {}, toast: staleToast(s.toast) }))
  await wipe()
  channel?.postMessage('changed')
}
