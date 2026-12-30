import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { lateLines } from '../kit/fill.ts'
import { linesIn } from '../scene/compose.ts'
import { makeOne } from '../kit/jobs.ts'
import { stopOf } from '../kit/ready.ts'
import { LOOKS } from '../looks/index.ts'
import type { Prepared } from '../looks/kit.ts'
import { borrowed } from '../render/draw.ts'
import { inMarks } from '../kit/caption.ts'
import { LONG_MS } from '../scene/words.ts'
import { addBook, addEmptyBook, addSample, clearLate, editLine, keepPiece, moveToPlace, notRead, pasteLines, readFile, seriesHasMade, setCover, whereElse } from '../store/actions.ts'
import { everyBook, linesShown, type BookRec, type Line, type Piece, type Series } from '../store/model.ts'
import { bookOf, loadText, toast, useStore, useTexts } from '../store/store.ts'
import { chapterAt, type Book } from '../text/book.ts'
import { openPasted } from '../text/open.ts'
import { showLine, standing } from '../text/shown.ts'
import { OpenError, type Opened } from '../text/types.ts'
import { Button, Dialog, once, useDevice } from './bits.tsx'
import { go } from './router.tsx'
import { pickLine, pickPiece, setUi, useUi } from './state.ts'

// One book

export interface Work { rec: BookRec; series: Series; book: Book | null; lines: Line[]; loading: boolean }

export function useWork(bookId: string): Work | null {
  const doc = useStore((s) => s.doc)
  const n = useTexts((s) => s.n)
  const [missing, setMissing] = useState(false)
  const rec = doc.books[bookId]
  useEffect(() => {
    setMissing(false)
    if (rec?.hasText) void loadText(bookId).then((b) => { if (!b) setMissing(true) }, () => setMissing(true))
  }, [bookId, rec?.edition, rec?.hasText])
  const lines = useMemo(() => linesShown(doc, bookId), [doc.lines, doc.pieces, rec?.pieceIds, bookId])
  const book = useMemo(() => bookOf(bookId), [n, bookId, rec?.edition, rec?.hasText])
  if (!rec) return null
  return { rec, series: doc.series[rec.seriesId]!, book, lines, loading: rec.hasText && !book && !missing }
}

// The stamp

export function useStanding(line: Line | undefined) {
  const book = line ? bookOf(line.bookId) : null
  if (!line) return null
  const shown = showLine(line, book)
  const s = standing(line, book, (pos) => (book ? chapterAt(book, pos) : 0))
  return { ...shown, s, book, chapter: s.kind === 'exact' && book ? book.chapters[s.chapter]!.title : '' }
}

/** "Exact. Chapter 9." Choosing it goes to the spot in the book. */
export function Stamp({ line, onFind }: { line: Line; onFind?: () => void }) {
  const st = useStanding(line)!
  const notes = st.notes.map((n) => <span key={n} className="soft"> {n}.</span>)
  const checked = useStore((s) => !!s.doc.books[line.bookId]?.hasText)
  if (st.s.kind === 'exact') {
    const words = <><b>Exact.</b> {chapterName(st.chapter)}</>
    return (
      <span className="stamp">
        {onFind ? <button type="button" className="link" onClick={onFind}>{words}<span className="hide">Show this place in the book</span></button> : words}
        {notes}
      </span>
    )
  }
  if (st.s.kind === 'changed') return <span className="stamp bad"><b>Changed in the new edition.</b> Mark it again to use it.{notes}</span>
  return <span className="stamp">{line.note === 'retyped' ? 'Your wording.' : checked ? 'Not in your book.' : 'Your words, not checked.'}{notes}</span>
}

/** Pasted words can stand in several places. The place decides the chapter, so the author can move on to the next one. */
export function Places({ line, lines, onMoved }: { line: Line; lines: Line[]; onMoved?: () => void }) {
  const book = bookOf(line.bookId)
  const more = whereElse(line, book, lines)
  if (!more) return null
  const next = more.next
  return (
    <span className="places">Place {more.at} of {more.count} in the book.{next !== null && <> <button type="button" className="link" onClick={() => { moveToPlace(line, book!, next); onMoved?.() }}>Next place</button></>}</span>
  )
}

export const chapterName = (t: string) => { const s = t.trim() || 'Untitled chapter'; return /[.!?]$/.test(s) ? s : `${s}.` }

/** Names the words that are not in the look's own lettering, wherever a piece is shown. */
export function Borrowed({ p }: { p: Prepared | null }) {
  const words = useMemo(() => (p ? borrowed(p.scene) : []), [p])
  if (!p || !words.length) return null
  const some = words.slice(0, 3).map(inMarks)
  return <p className="small-note">{LOOKS[p.scene.look].name} lacks a letter in {some.join(', ')}{words.length > 3 ? ` and ${words.length - 3} more` : ''}, so {words.length === 1 ? 'that word is' : 'those words are'} set in Literata.</p>
}

// Downloading

interface ToDownload { piece: Piece; p: Prepared | null; main?: boolean; onStart?: () => void; /** The form for the title and the pen name is on this screen. */ asking?: boolean }

/** The way to a file, on every screen that has one. What the author should know first stands above it, so no screen can leave it out. */
export const DownloadPiece = (o: ToDownload) => <><Asks piece={o.piece} /><Get {...o} /></>

/** Questions about the words of a piece that only the author can answer. */
function Asks({ piece }: { piece: Piece }) {
  const doc = useStore((s) => s.doc)
  useTexts((s) => s.n)
  const late = lateLines(piece, doc, bookOf)
  const own = linesIn(piece, doc)
  // In a conversation nobody could tell which turn is meant.
  const line = own.length === 1 ? own[0] : undefined
  const unsure = line && showLine(line, bookOf(line.bookId)).unsure
  return (
    <>
      {late.length > 0 && <p className="note ask"><b>Late in the book. Could it spoil anything?</b> <button type="button" className="link" onClick={() => clearLate(late.map((l) => l.id))}>It gives nothing away</button></p>}
      {unsure && <p className="note ask"><b>Is all of this spoken?</b> The marks around it could be read two ways, so nothing was changed. <button type="button" className="link" onClick={() => editLine(line.id, { quotes: 'both' })}>Add quotation marks</button> <button type="button" className="link" onClick={() => editLine(line.id, { quotes: 'printed' })}>Keep as printed</button></p>}
    </>
  )
}

function Get({ piece, p, main = true, onStart, asking }: ToDownload) {
  const video = useStore((s) => s.video)
  const doc = useStore((s) => s.doc)
  useTexts((s) => s.n)
  const rec = doc.books[piece.bookId]
  if (!rec) return null
  const isVideo = piece.format === 'video'
  const what = { video: 'Download video', carousel: 'Download slides', graphic: 'Download graphic' }[piece.format]
  const stop = stopOf(piece, doc, bookOf, video)
  const start = () => {
    const kept = keepPiece(piece, 'Download a piece')
    pickPiece(piece.bookId, kept.id)
    makeOne(kept)
    // The progress bar sits on the page, so a full screen preview steps aside for it.
    onStart?.()
  }

  if (stop?.lost) return <p className="note bad">{stop.says}</p>
  if (isVideo && video === 'none') return <NoVideo />
  if (stop) return <p className="note">{stop.says}</p>
  return (
    <div className="get">
      <Button main={main} icon="down" disabled={!p || (isVideo && video === 'checking')} onClick={once(start)}>{what}</Button>
      {isVideo && video === 'webm' && <p className="small-note">This browser makes WebM files. Some apps refuse this file type. Chrome or Edge on a computer makes MP4.</p>}
      {!rec.sample && !asking && !rec.title && !rec.cover && !piece.kind.startsWith('series') && <p className="small-note">This {piece.format} does not name your book. <button type="button" className="link" onClick={() => setUi({ details: rec.id })}>Add its title</button></p>}
      {isVideo && p && p.total > LONG_MS && <p className="small-note">This one runs {Math.round(p.total / 1000)} seconds. Shorter ones are easier to watch to the end.</p>}
      {!rec.sample && !rec.cover && rec.named && !!p?.cards.some((c) => c.spec.kind === 'end') && <AddCover rec={rec} />}
      {rec.sample && <p className="small-note">A sample from a public domain novel.</p>}
    </div>
  )
}

export const NoVideo = () => (
  <p className="note"><b>This browser can’t make video.</b> Open Pullquill in Chrome or Edge on a computer. Carousels and graphics work fully here.</p>
)

/** Asks once before restyling a book that already has downloaded pieces. */
export function restyle(seriesId: string, then: () => void): void {
  const { doc } = useStore.getState()
  if (!doc.series[seriesId]?.sample && seriesHasMade(doc, seriesId) && !useUi.getState().restyle[seriesId]) setUi({ askRestyle: { seriesId, then } })
  else then()
}

export function AskRestyle() {
  const ask = useUi((s) => s.askRestyle)
  const doc = useStore((s) => s.doc)
  if (!ask) return null
  const s = doc.series[ask.seriesId]
  const close = () => setUi({ askRestyle: null })
  const made = Object.values(doc.pieces).filter((p) => p.madeAt && s?.bookIds.includes(p.bookId)).length
  return (
    <Dialog title="Change the look?" onClose={close}>
      <p>You already downloaded {made === 1 ? '1 piece' : `${made} pieces`} in the old look. Those files stay as they are, so new ones will not match them{s && s.bookIds.length > 1 ? `. This changes ${everyBook(s.bookIds.length).toLowerCase()} in the series` : ''}.</p>
      <div className="row"><Button main onClick={() => { setUi((u) => ({ restyle: { ...u.restyle, [ask.seriesId]: true } })); close(); ask.then() }}>Change it</Button><Button onClick={close}>Keep it</Button></div>
    </Dialog>
  )
}

// Opening books

export const ACCEPT = '.docx,.epub,.txt,.md,.markdown,text/plain,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export const sayWhy = (e: unknown): string => (e instanceof OpenError ? e.message : 'This file could not be read. Try saving or exporting it again.')

/** Opens files and pasted text. Anything already on the shelf is left alone when it fails. */
export function useOpener(seriesId?: string) {
  const input = useRef<HTMLInputElement>(null)
  const [says, setSays] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pasting, setPasting] = useState(false)
  const device = useDevice()

  const finish = async (o: Opened) => {
    const id = await addBook(o, seriesId)
    if (o.notes.length) toast(o.notes.join(' '))
    go(`/book/${id}/lines`)
  }
  const take = async (f: File | undefined) => {
    if (!f) return
    setSays(null)
    setBusy(true)
    try { await finish(await readFile(f)) } catch (e) { setSays(sayWhy(e)) } finally { setBusy(false) }
  }
  const node = (
    <>
      <input ref={input} type="file" accept={ACCEPT} className="hide" tabIndex={-1} aria-label="Choose a manuscript" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f) }} />
      {says && <p className="note bad" role="alert"><b>That did not open.</b> {says} Nothing here was changed.</p>}
      {busy && <p className="note" role="status">Opening your book. It stays on this {device}.</p>}
      {pasting && <PasteBook onClose={() => setPasting(false)} finish={finish} />}
    </>
  )
  return { choose: () => { setSays(null); input.current?.click() }, paste: () => setPasting(true), take, busy, node }
}

function PasteBook({ onClose, finish }: { onClose: () => void; finish: (o: Opened) => Promise<void> }) {
  const [text, setText] = useState('')
  const [says, setSays] = useState('')
  const empty = !/[\p{L}\p{N}]/u.test(text)
  const asBook = async () => {
    try { await finish(openPasted(text)); onClose() } catch (e) { setSays(sayWhy(e)) }
  }
  const asLines = () => {
    const id = addEmptyBook()
    const got = pasteLines(id, text)
    if (got.first) pickLine(id, got.first)
    const says = [notRead(got.over), got.left.length && `Left off, because it isn’t part of a line: ${[...new Set(got.left)].join('; ').slice(0, 160)}`].filter(Boolean).join(' ')
    if (says) toast(says)
    onClose()
    go(`/book/${id}/lines`)
  }
  return (
    <Dialog title="Paste your words" onClose={onClose}>
      <label className="field"><span>A chapter, or lines you already picked, one per paragraph</span>
        <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </label>
      {says && <p className="note bad" role="alert">{says}</p>}
      <div className="row">
        <Button main disabled={empty} onClick={() => void asBook()}>Open as a chapter</Button>
        <Button disabled={empty} onClick={asLines}>Use as lines</Button>
      </div>
      <p className="soft">Lines used without a book say “Your words, not checked”.</p>
    </Dialog>
  )
}

export async function trySample(): Promise<void> {
  const id = await addSample()
  pickLine(id, 'sample-j1')
  go(`/book/${id}/lines`)
}

function useCover(rec: BookRec) {
  const input = useRef<HTMLInputElement>(null)
  const [says, setSays] = useState<string | null>(null)
  const node = <input ref={input} type="file" accept="image/jpeg,image/png" className="hide" tabIndex={-1} aria-label="Choose a cover" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void setCover(rec.id, f).then(setSays) }} />
  return { choose: () => input.current?.click(), says: says && <span className="bad" role="alert">{says}</span>, node }
}

/** One quiet line by a piece that ends on the title alone. */
function AddCover({ rec }: { rec: BookRec }) {
  const { choose, says, node } = useCover(rec)
  return <p className="small-note">It ends on your {rec.title ? 'title' : 'pen name'}. <button type="button" className="link" onClick={choose}>Add your cover</button> {says}{node}</p>
}

export function CoverPick({ rec, children }: { rec: BookRec; children?: ReactNode }) {
  const url = useStore((s) => (rec.cover ? s.coverUrls[rec.cover] : undefined))
  const { choose, says, node } = useCover(rec)
  return (
    <div className="cover-pick">
      {url ? <img src={url} alt={`Cover of ${rec.title || 'this book'}`} /> : <span className="no-cover">No cover yet</span>}
      <div>
        <Button icon="plus" onClick={choose}>{url ? 'Change the cover' : 'Add your cover'}</Button>
        <p className="soft">JPG or PNG, up to 20 MB.</p>
        {children}
        {says}
      </div>
      {node}
    </div>
  )
}
