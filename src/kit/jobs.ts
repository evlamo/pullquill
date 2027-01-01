import { zipSync } from 'fflate'
import { create } from 'zustand'
import type { Made } from '../render/make.ts'
import type { Picture } from '../looks/kit.ts'
import { bookOf, coverPicture, loadText, useStore } from '../store/store.ts'
import { markMade } from '../store/actions.ts'
import { titleOf, type Doc, type Line, type Piece } from '../store/model.ts'
import { showLine } from '../text/shown.ts'
import { compose, coversIn, linesIn } from '../scene/compose.ts'
import { inMarks, kindName, pieceLabel } from './caption.ts'
import { baseName, named, postDate, safeName, saveFile, zipSet } from './export.ts'
import { stampOf, stopOf } from './ready.ts'

/** Files are made one after another, so memory stays flat and the page stays quick. */

export interface Item { piece: Piece; label: string; /** "left" was known before the start: it can't be made as it is. */ state: 'waiting' | 'making' | 'done' | 'failed' | 'left'; part: number; says?: string; files?: Made[]; of?: string; key?: string }
export interface Job {
  id: number
  kind: 'one' | 'set'
  bookId: string
  label: string
  items: Item[]
  state: 'running' | 'packing' | 'done' | 'stopped'
  /** What was saved, kept until the note is closed so it can be shared or saved again. */
  out?: Made[]
  /** Why it ended without a file, when the author did not cancel it. */
  says?: string
  /** When it was asked for. */
  at: number
  redraws?: number
}

class MissingFile extends Error {}

/** A second press this soon after the first is the same press. */
const SAME_PRESS_MS = 1000

const BOOK_GONE = 'The book was deleted, so its files were not made. Nothing was saved.'
const ALL_REMOVED = 'Its posts were taken out of the set. Nothing was saved.'
const NOT_SAVED = 'The files were made, but saving them went wrong. Nothing is lost.'

export const useJobs = create<{ jobs: Job[]; asked: boolean }>(() => ({ jobs: [], asked: false }))
const { getState, setState } = useJobs
const stops = new Map<number, AbortController>()
let nextId = 1
let running = false

export const busy = (): boolean => getState().jobs.some((j) => j.state === 'running' || j.state === 'packing')

const patch = (id: number, change: (j: Job) => Partial<Job>) => setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...change(j) } : j)) }))
const patchItem = (id: number, n: number, change: Partial<Item>) => patch(id, (j) => ({ items: j.items.map((it, k) => (k === n ? { ...it, ...change } : it)) }))

export function makeOne(piece: Piece): void {
  add('one', piece.bookId, [piece])
}

/** The whole set in one ZIP. */
export function makeSet(bookId: string): void {
  const { doc } = useStore.getState()
  add('set', bookId, doc.books[bookId]!.pieceIds.map((id) => doc.pieces[id]).filter((p): p is Piece => !!p))
}

function add(kind: Job['kind'], bookId: string, pieces: Piece[]): void {
  // The same files are never made twice at once, and two quick presses are one.
  const same = (j: Job) => j.kind === kind && j.bookId === bookId && (kind === 'set' || j.items[0]?.piece.id === pieces[0]?.id)
  if (getState().jobs.some((j) => same(j) && (j.state === 'running' || j.state === 'packing' || Date.now() - j.at < SAME_PRESS_MS))) return
  const items = pieces.map(asItem)
  const job: Job = { id: nextId++, kind, bookId, label: kind === 'set' ? 'Your set' : items[0]!.label, items, state: 'running', at: Date.now() }
  setState((s) => ({ jobs: [...s.jobs.filter((j) => j.state === 'running' || j.state === 'packing'), job] }))
  stops.set(job.id, new AbortController())
  void run()
}

function asItem(piece: Piece): Item {
  const { doc, video } = useStore.getState()
  const label = pieceLabel(piece, doc, bookOf, 48)
  const says = stopOf(piece, doc, bookOf, video)?.says
  return { piece, label: piece.kind === 'line' ? inMarks(label) : `${kindName(piece)}: ${label}`, state: says ? 'left' : 'waiting', part: 0, says }
}

const signOf = (piece: Piece, s = useStore.getState()): string => stampOf(piece, { doc: s.doc, book: bookOf, credit: s.settings.credit, coverUrls: s.coverUrls })

/** The set as it is on the screen now. A file is kept only while its post still shows the same. */
function asOnScreen(job: Job): Item[] {
  const { doc } = useStore.getState()
  const had = new Map(job.items.map((it) => [it.piece.id, it]))
  return (doc.books[job.bookId]?.pieceIds ?? []).flatMap((id) => {
    const piece = doc.pieces[id]
    if (!piece) return []
    const now = asItem(piece)
    const it = had.get(id)
    const { state, part, says, files, of } = it ?? now
    return [now.state !== 'left' && it && (state === 'failed' || (state === 'done' && !!of && of === signOf(piece))) ? { ...now, state, part, says, files, of } : now]
  })
}

/** Stops a job for good. Without a reason, the author asked for it. */
export function cancel(id: number, says?: string): void {
  stops.get(id)?.abort()
  patch(id, () => ({ state: 'stopped', says }))
}

// A job never outlives its book. Whatever takes the book away, a delete or an undo, the job stops and says why.
useStore.subscribe((s) => {
  for (const j of getState().jobs) if ((j.state === 'running' || j.state === 'packing') && !s.doc.books[j.bookId]) cancel(j.id, BOOK_GONE)
})

export function closeJob(id: number): void {
  stops.get(id)?.abort()
  stops.delete(id)
  setState((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }))
}

/** Tries again only what failed. Everything that worked is kept. */
export function retry(id: number): void {
  stops.set(id, new AbortController())
  patch(id, (j) => ({ state: 'running', out: undefined, says: undefined, items: j.items.map((it) => (it.state === 'failed' ? { ...it, state: 'waiting', part: 0, says: undefined } : it)) }))
  void run()
}

async function run(): Promise<void> {
  if (running) return
  running = true
  try {
    for (;;) {
      const job = getState().jobs.find((j) => j.state === 'running')
      if (!job) break
      const n = job.items.findIndex((it) => it.state === 'waiting')
      if (n >= 0) await makeItem(job.id, n, job.items[n]!.piece)
      // Whatever goes wrong at the end, the job ends too, with a way to try again.
      else await finish(job).catch(() => patch(job.id, (j) => (j.state === 'stopped' ? {} : { state: 'done', out: undefined, says: NOT_SAVED })))
    }
  } finally {
    running = false
  }
}

async function makeItem(id: number, n: number, given: Piece): Promise<void> {
  const signal = stops.get(id)!.signal
  patchItem(id, n, { state: 'making' })
  try {
    const { files, piece, of } = await makeFiles(given, (part) => patchItem(id, n, { part }), signal)
    patchItem(id, n, { state: 'done', part: 1, files, piece, of })
  } catch (e) {
    if (signal.aborted) return
    if (e instanceof MissingFile) return cancel(id, e.message)
    patchItem(id, n, { state: 'failed', says: e instanceof Error && e.message ? e.message : 'Something went wrong while making this one.' })
  }
}

/** The only road from a piece to a file. The words and the finished file are both checked on the way. */
export async function makeFiles(given: Piece, progress: (part: number) => void, signal: AbortSignal) {
  const s = useStore.getState()
  // The piece may have been changed while it waited, and its line may be gone.
  const piece = s.doc.pieces[given.id] ?? given
  if (!s.doc.books[piece.bookId]) throw new Error(BOOK_GONE)
  if (piece.lineIds.some((id) => !s.doc.lines[id])) throw new Error('A line of this post was removed, so it was not made.')
  for (const id of new Set(linesIn(piece, s.doc).filter((l) => l.source === 'book').map((l) => l.bookId))) {
    if (!await loadText(id).catch(() => null)) throw new MissingFile(`The manuscript of “${titleOf(s.doc.books[id]!)}” can’t be read. Open the book and add the file again.`)
  }
  const stop = stopOf(piece, s.doc, bookOf, s.video)
  if (stop) throw new Error(stop.says)
  const { makePiece } = await import('../render/make.ts')
  const scene = compose(piece, { doc: s.doc, book: bookOf, credit: s.settings.credit })
  // Taken now, with the scene: what changes while the file is made is not in it.
  const of = signOf(piece, s)
  const covers: Record<string, Picture> = {}
  for (const key of coversIn(scene)) {
    const pic = await coverPicture(key).catch(() => null)
    if (!pic) {
      const b = Object.values(s.doc.books).find((b) => b.cover === key)!
      throw new MissingFile(`The cover of “${titleOf(b)}” can’t be read. Add it again in Details.`)
    }
    covers[key] = pic
  }
  if (!of) throw new MissingFile(`Check the text and cover of “${titleOf(s.doc.books[piece.bookId]!)}”, then try again.`)
  const files = await makePiece(scene, { covers, expect: expected(piece, s.doc), video: s.video === 'checking' ? 'none' : s.video, progress, signal })
  return { files, piece, of }
}

/** The files are with the author now: saved, or shared from a phone. Only then a post is called saved. */
export function delivered(id: number): void {
  const items = getState().jobs.find((j) => j.id === id)?.items ?? []
  markMade(items.flatMap((it) => (it.files ? [{ id: it.piece.id, of: it.of }] : [])))
}

/** The words each card must show, read from the book. */
export function expected(piece: Piece, doc: Doc, book: typeof bookOf = bookOf): { lineId?: string; text: string }[] {
  const lines = linesIn(piece, doc)
  const say = (l: Line) => showLine(l, book(l.bookId)).text
  if (piece.kind === 'trope' || piece.kind === 'seriesOrder') return []
  if (piece.kind === 'scene' && piece.format === 'graphic') return [{ text: lines.map(say).join(' ') }]
  const shown = piece.kind === 'line' ? lines.slice(0, 1) : lines
  return shown.map((l) => ({ lineId: l.id, text: say(l) }))
}

async function finish(asked: Job): Promise<void> {
  const { doc } = useStore.getState()
  let job = asked
  if (job.kind === 'set' && doc.books[job.bookId]) {
    // The author can go on working while the files are made. What was changed meanwhile is made again before it is packed.
    job = { ...job, items: asOnScreen(job) }
    if (!job.items.length) return cancel(job.id, ALL_REMOVED)
    const redraws = job.redraws ?? 0
    if (job.items.some((it) => it.state === 'waiting')) {
      if (redraws >= 3) return cancel(job.id, `The set for “${titleOf(doc.books[job.bookId]!)}” keeps changing. Finish your edits, then download it again.`)
      return patch(job.id, () => ({ items: job.items, redraws: redraws + 1 }))
    }
    patch(job.id, () => ({ items: job.items }))
  }
  const good = job.items.filter((it) => it.files)
  if (!good.length) return patch(job.id, () => ({ state: 'done' }))
  patch(job.id, () => ({ state: 'packing' }))
  const rec = doc.books[job.bookId]
  if (!rec) return cancel(job.id, BOOK_GONE)
  let out: Made[]
  if (job.kind === 'set') {
    const name = `${safeName(rec.title || 'book')}_set${postDate(rec.startDate, 1, 0) ? `_from-${rec.startDate}` : ''}.zip`
    out = [{ name, blob: await zipSet(rec, job.items.map((it) => ({ piece: it.piece, files: it.files ?? null, says: it.state === 'left' ? it.says : undefined })), doc, bookOf) }]
  } else {
    const it = good[0]!
    out = named(it.files!, baseName(it.piece, doc, bookOf))
  }
  // Cancelled while packing: nothing is saved.
  if (!getState().jobs.some((j) => j.id === job.id && j.state === 'packing')) return
  // On a phone the author presses Save or share, because a page may only open the share sheet on a press.
  const sheet = canShare(out)
  if (!sheet) await saveOut(out)
  patch(job.id, () => ({ state: 'done', out }))
  if (!sheet) delivered(job.id)
  setState({ asked: true })
}

/** The plain way to a file, on every device. One file is saved as it is. Slides are saved together in a ZIP, numbered in order. */
export async function saveOut(out: Made[]): Promise<void> {
  if (out.length === 1) return saveFile(out[0]!.blob, out[0]!.name)
  const zip: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (const f of out) zip[f.name] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }]
  saveFile(new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), out[0]!.name.replace(/_\d+\.png$/, '_slides.zip'))
}

/** On a phone the author's own share sheet is the best way to save to Photos or post. */
export function canShare(out: Made[]): boolean {
  if (!matchMedia('(pointer: coarse)').matches || typeof navigator.canShare !== 'function') return false
  return navigator.canShare({ files: asFiles(out) })
}

const asFiles = (out: Made[]) => out.map((f) => new File([f.blob], f.name, { type: f.blob.type }))

export async function share(out: Made[]): Promise<'shared' | 'closed' | 'failed'> {
  try {
    await navigator.share({ files: asFiles(out) })
    return 'shared'
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? 'closed' : 'failed'
  }
}

if (typeof window !== 'undefined') {
  addEventListener('beforeunload', (e) => { if (busy()) e.preventDefault() })
}
