import { zipSync } from 'fflate'
import { create } from 'zustand'
import type { Made } from '../render/make.ts'
import type { Picture } from '../looks/kit.ts'
import { bookOf, coverPicture, loadText, useStore } from '../store/store.ts'
import { markMade } from '../store/actions.ts'
import type { Doc, Line, Piece } from '../store/model.ts'
import { showLine } from '../text/shown.ts'
import { compose, coversIn } from '../scene/compose.ts'
import { inMarks, kindName, pieceLabel } from './caption.ts'
import { baseName, named, postDate, safeName, saveFile, zipSet } from './export.ts'
import { stopOf } from './ready.ts'

/** Files are made one after another, so memory stays flat and the page stays quick. */

export interface Item { piece: Piece; label: string; /** "left" was known before the start: it can't be made as it is. */ state: 'waiting' | 'making' | 'done' | 'failed' | 'left'; part: number; says?: string; files?: Made[] }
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
}

/** A second press this soon after the first is the same press. */
const SAME_PRESS_MS = 1000

const BOOK_GONE = 'The book was deleted, so its files were not made. Nothing was saved.'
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
  const { doc, video } = useStore.getState()
  // The same files are never made twice at once, and two quick presses are one.
  const same = (j: Job) => j.kind === kind && j.bookId === bookId && (kind === 'set' || j.items[0]?.piece.id === pieces[0]?.id)
  if (getState().jobs.some((j) => same(j) && (j.state === 'running' || j.state === 'packing' || Date.now() - j.at < SAME_PRESS_MS))) return
  const label = (p: Piece) => (p.kind === 'line' ? inMarks(pieceLabel(p, doc, bookOf, 48)) : `${kindName(p)}: ${pieceLabel(p, doc, bookOf, 48)}`)
  const items = pieces.map((piece): Item => {
    const says = stopOf(piece, doc, bookOf, video)?.says
    return { piece, label: label(piece), state: says ? 'left' : 'waiting', part: 0, says }
  })
  const job: Job = { id: nextId++, kind, bookId, label: kind === 'set' ? 'Your set' : items[0]!.label, items, state: 'running', at: Date.now() }
  setState((s) => ({ jobs: [...s.jobs.filter((j) => j.state === 'running' || j.state === 'packing'), job] }))
  stops.set(job.id, new AbortController())
  void run()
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
    const { files, piece } = await makeFiles(given, (part) => patchItem(id, n, { part }), signal)
    patchItem(id, n, { state: 'done', part: 1, files })
    markMade([piece.id])
  } catch (e) {
    if (signal.aborted) return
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
  for (const b of new Set([piece.bookId, ...piece.lineIds.map((l) => s.doc.lines[l]?.bookId).filter((x) => x !== undefined)])) await loadText(b)
  const stop = stopOf(piece, s.doc, bookOf, s.video)
  if (stop) throw new Error(stop.says)
  const { makePiece } = await import('../render/make.ts')
  const scene = compose(piece, { doc: s.doc, book: bookOf, credit: s.settings.credit })
  const covers: Record<string, Picture> = {}
  for (const key of coversIn(scene)) {
    const pic = await coverPicture(key)
    if (pic) covers[key] = pic
  }
  const files = await makePiece(scene, { covers, expect: expected(piece, s.doc), video: s.video === 'checking' ? 'none' : s.video, progress, signal })
  return { files, piece }
}

function expected(piece: Piece, doc: Doc): { lineId?: string; text: string }[] {
  const lines = piece.lineIds.map((id) => doc.lines[id]).filter((l): l is Line => !!l)
  const say = (l: Line) => showLine(l, bookOf(l.bookId)).text
  if (piece.kind === 'trope' || piece.kind === 'seriesOrder') return []
  if (piece.kind === 'scene' && piece.format === 'graphic') return [{ text: lines.map(say).join(' ') }]
  const shown = piece.kind === 'seriesLines' ? lines.filter((l, n) => lines.findIndex((x) => x.bookId === l.bookId) === n && doc.series[doc.books[piece.bookId]!.seriesId]!.bookIds.includes(l.bookId)) : piece.kind === 'line' ? lines.slice(0, 1) : lines
  return shown.map((l) => ({ lineId: l.id, text: say(l) }))
}

async function finish(job: Job): Promise<void> {
  const { doc } = useStore.getState()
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
  if (!canShare(out)) await saveOut(out)
  patch(job.id, () => ({ state: 'done', out }))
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
