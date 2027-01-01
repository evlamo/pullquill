import { coverColors } from '../looks/color.ts'
import { drawSampleCover } from '../samples/covers.ts'
import { makeSample, SAMPLE_JANE, SAMPLE_SERIES } from '../samples/index.ts'
import { mixSet } from '../kit/fill.ts'
import { bestLine } from '../scene/compose.ts'
import type { Format, LookId, LookSettings, SizeId } from '../scene/types.ts'
import { guessScope, indexBook, type Book } from '../text/book.ts'
import { tokenize } from '../scene/words.ts'
import { isCreditRow, peelOwn, unquoted } from '../text/credit.ts'
import { matchLine, matchPasted, placesOf, splitsWord, type Match } from '../text/match.ts'
import { readEmphasis } from '../text/marks.ts'
import { openManuscript } from '../text/open.ts'
import { readQuotes } from '../text/quotes.ts'
import { showLine } from '../text/shown.ts'
import { OpenError, type Opened } from '../text/types.ts'
import { tidyDoc } from './mend.ts'
import { Moved, Taken } from './db.ts'
import { booksOf, DEFAULT_LOOK, draftId, isEnough, isLost, linesShown, MAX_SERIES, newId, seedOf, type BookRec, type Doc, type Line, type Piece, type PieceKind, type Series } from './model.ts'
import { bookOf, commit, commitWhole, coverBlob, flush, loadText, nextEdition, note, plainText, putCover, putText, reload, textKey, toast, useStore, whyNot } from './store.ts'

/** Everything a screen can do to the document, in the author's terms. */

const get = useStore.getState

// Books

export const readFile = async (f: File): Promise<Opened> => {
  // Refused by size before reading, so a huge file never fills the memory.
  if (f.size > 50 * 1024 * 1024) return openManuscript(f.name, new Uint8Array(50 * 1024 * 1024 + 1))
  return openManuscript(f.name, new Uint8Array(await f.arrayBuffer()))
}

export async function addBook(o: Opened, seriesId?: string): Promise<string> {
  const id = newId()
  const { book: text, edition } = await putText(id, 1, o.text)
  let cover: string | undefined
  let colors: string[] | undefined
  if (o.cover) {
    try {
      const c = await cleanCover(new Blob([o.cover.bytes as Uint8Array<ArrayBuffer>], { type: o.cover.type }))
      colors = c.colors
      cover = await putCover(`cover-${newId()}`, c.blob)
    } catch {
      cover = undefined
    }
  }
  insertBook(blank(id, { title: o.title ?? '', pen: o.author ?? get().settings.pen, scope: guessScope(text), words: text.words, edition, hasText: true, cover, coverColors: colors, accent: colors?.[0] ?? null }), seriesId)
  void navigator.storage?.persist?.().catch(() => undefined)
  // A new book is saved before it is shown, however fast the tab is closed.
  await flush()
  return id
}

/** A book with no manuscript: only the author's own pasted lines. */
export function addEmptyBook(): string {
  const id = newId()
  insertBook(blank(id, { pen: get().settings.pen }))
  return id
}

function blank(id: string, more: Partial<BookRec>): BookRec {
  const s = get().settings
  return { id, seriesId: '', title: '', pen: '', accent: null, note: s.note, where: s.website, tags: '', scope: 'chapter', words: 0, edition: 1, hasText: false, pieceIds: [], everyDays: 2, ...more }
}

/**
 * Opening a book is no step to undo. It joins every step kept, so Undo ends at the book as it was opened and never
 * takes it away. Delete does that, says what goes with it, and can be undone.
 */
function insertBook(rec: BookRec, seriesId?: string): void {
  const alone = newId()
  note((d) => {
    const to = seriesId ? d.series[seriesId] : undefined
    const series: Series = to && to.bookIds.length < MAX_SERIES ? { ...to, bookIds: [...to.bookIds, rec.id] } : { id: alone, name: '', look: 'marked', settings: { ...DEFAULT_LOOK }, endCard: true, bookIds: [rec.id] }
    return { ...d, series: { ...d.series, [series.id]: series }, books: { ...d.books, [rec.id]: { ...rec, seriesId: series.id } }, shelf: d.shelf.includes(series.id) ? d.shelf : [series.id, ...d.shelf] }
  })
}

export async function addSample(): Promise<string> {
  if (get().doc.books[SAMPLE_JANE]) return SAMPLE_JANE
  const s = makeSample()
  // Files of a sample that was deleted before may still be stored, so each book points to what it really got.
  for (const [id, text] of Object.entries(s.texts)) s.doc.books[id] = { ...s.doc.books[id]!, edition: (await putText(id, 1, text)).edition }
  for (const c of s.covers) {
    const key = await putCover(c.key, await drawSampleCover(c.which))
    for (const b of Object.values(s.doc.books)) if (b.cover === c.key && key !== c.key) s.doc.books[b.id] = { ...b, cover: key }
  }
  note((d) => (d.books[SAMPLE_JANE] ? d : {
    series: { ...d.series, ...s.doc.series }, books: { ...d.books, ...s.doc.books }, lines: { ...d.lines, ...s.doc.lines }, pieces: { ...d.pieces, ...s.doc.pieces },
    shelf: [...d.shelf.filter((x) => x !== SAMPLE_SERIES), SAMPLE_SERIES],
  }))
  return SAMPLE_JANE
}

export function editBook(id: string, change: Partial<BookRec>, label = 'Edit book details'): void {
  commit(label, (d) => ({ ...d, books: { ...d.books, [id]: { ...d.books[id]!, ...change } } }), `book:${id}:${Object.keys(change).join()}`)
}

export function removeBook(id: string): void {
  const { doc } = get()
  const with_ = [count(linesShown(doc, id).length, 'line'), count(doc.books[id]?.pieceIds.length ?? 0, 'post')].filter(Boolean).join(' and ')
  if (commit('Delete a book', (d) => dropBook(d, id))) toast(`Book deleted${with_ && `, with ${with_}`}.`, { undo: true })
}

/** "1 post", "3 posts", or nothing at all. */
const count = (n: number, what: string): string => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '')

export function dropBook(d: Doc, id: string): Doc {
  const rec = d.books[id]
  if (!rec) return d
  const { [id]: _gone, ...books } = d.books
  const lines = Object.fromEntries(Object.entries(d.lines).filter(([, l]) => l.bookId !== id))
  const pieces = Object.fromEntries(Object.entries(d.pieces).filter(([, p]) => p.bookId !== id))
  const s = d.series[rec.seriesId]!
  const bookIds = s.bookIds.filter((b) => b !== id)
  const series = { ...d.series }
  if (bookIds.length) series[s.id] = { ...s, bookIds }
  else delete series[s.id]
  return tidyDoc({ ...d, series, books, lines, pieces, shelf: bookIds.length ? d.shelf : d.shelf.filter((x) => x !== s.id) })
}

/** Puts a new edition in place. Marks move with their words. Any line whose words changed is listed. The one that was here stays if the browser can't store the new one. */
export async function replaceText(id: string, o: Opened): Promise<Line[]> {
  const old = await loadText(id).catch(() => null)
  const edition = await nextEdition(id)
  const next = indexBook(o.text)
  let lost: Line[] = []
  try {
    await commitWhole('Replace the manuscript', (d) => {
      const rec = d.books[id]!
      // An answer the author gave stays. A chapter nobody was asked about may have grown into a book.
      const scope = rec.scope === 'whole' || (old && guessScope(old) !== rec.scope) ? rec.scope : guessScope(next)
      const moved = moveLines(Object.values(d.lines).filter((l) => l.bookId === id), old, next)
      lost = moved.lost
      return { ...d, lines: { ...d.lines, ...moved.lines }, books: { ...d.books, [id]: { ...rec, edition, hasText: true, words: next.words, scope } } }
    }, { files: { texts: new Map([[textKey(id, edition), plainText(o.text)]]), covers: new Map() } })
  } catch (e) {
    if (e instanceof Moved || e instanceof Taken) {
      await reload()
      throw new OpenError('Another tab changed this shelf at the same moment, so the manuscript was not added. Try again.')
    }
    throw new OpenError(`${whyNot(e)}, so the manuscript was not added.${e instanceof DOMException && e.name === 'QuotaExceededError' ? ' Free some disk space, then try again.' : ''}`)
  }
  const shown = linesShown(get().doc, id)
  return lost.filter((l) => shown.includes(l))
}

/** Finds the words of each line in another manuscript of the same book. Lines whose words are not in it are listed, and point nowhere. */
export function moveLines(from: Line[], old: Book | null, next: Book): { lines: Record<string, Line>; lost: Line[] } {
  const lines: Record<string, Line> = {}
  const lost: Line[] = []
  for (const l of from) {
    if (l.source !== 'book') {
      if (l.near !== undefined) lines[l.id] = { ...l, near: nearIn(l, l.near, old, next) }
      continue
    }
    const at = moveLine(l, old, next)
    if (at === null) {
      lines[l.id] = { ...l, start: 0, end: 0, near: nearIn(l, l.near ?? l.start, old, next), was: l.was ?? (old ? showLine({ ...l, capitals: undefined }, old).text : undefined) }
      lost.push(lines[l.id]!)
    } else lines[l.id] = { ...l, start: at, end: at + l.words.length, near: undefined, was: undefined }
  }
  return { lines, lost }
}

/**
 * About where words that are not in the new edition would stand: as far in as before, or by the words closest to them.
 * The later of the two counts, because a question too many costs a press, and a missing one can spoil a book.
 */
function nearIn(l: Line, from: number, old: Book | null, next: Book): number {
  const m = matchLine(l.words, next, from)
  const asFar = old ? Math.round((from / old.text.length) * next.text.length) : from
  return m.kind === 'none' ? asFar : Math.max(asFar, m.start)
}

function moveLine(l: Line, old: Book | null, next: Book): number | null {
  if (!l.words) return null
  const aim = old ? (l.start / old.text.length) * next.text.length : l.start
  let best: number | null = null
  for (let i = next.text.indexOf(l.words); i >= 0; i = next.text.indexOf(l.words, i + 1)) {
    if (splitsWord(next, i) || splitsWord(next, i + l.words.length)) continue
    if (best === null || Math.abs(i - aim) < Math.abs(best - aim)) best = i
  }
  return best
}

// Series

export function editSeries(id: string, change: Partial<Series>, label = 'Edit the series'): void {
  commit(label, (d) => ({ ...d, series: { ...d.series, [id]: { ...d.series[id]!, ...change } } }), `series:${id}:${Object.keys(change).join()}`)
}

export function setLook(seriesId: string, change: { look?: LookId; settings?: Partial<LookSettings>; endCard?: boolean }): void {
  commit('Change the look', (d) => {
    const s = d.series[seriesId]!
    return { ...d, series: { ...d.series, [seriesId]: { ...s, look: change.look ?? s.look, endCard: change.endCard ?? s.endCard, settings: { ...s.settings, ...(change.look && change.look !== s.look ? { ground: 0 } : {}), ...change.settings } } } }
  }, `look:${seriesId}`)
}

/** Everything on the Look screen as it was before the author changed it, with the color of the book that is open. */
export function resetLook(seriesId: string, bookId: string): void {
  commit('Back to our settings', (d) => ({
    ...d,
    series: { ...d.series, [seriesId]: { ...d.series[seriesId]!, settings: { ...DEFAULT_LOOK }, endCard: true } },
    books: { ...d.books, [bookId]: { ...d.books[bookId]!, accent: null } },
  }))
}

/** Moves a book into a series, or out to stand alone when no series is given. */
export function moveBook(bookId: string, to: string | null): boolean {
  const { doc } = get()
  if (to && (doc.series[to]?.bookIds.length ?? 0) >= MAX_SERIES) return false
  commit(to ? 'Move to a series' : 'Take out of the series', (d) => movedBook(d, bookId, to))
  return true
}

export function movedBook(d: Doc, bookId: string, to: string | null): Doc {
  const rec = d.books[bookId]!
  const from = d.series[rec.seriesId]!
  if (from.id === to) return d
  const series = { ...d.series }
  let shelf = d.shelf
  const left = from.bookIds.filter((b) => b !== bookId)
  // The only book of a series keeps it, without the name. So its look stays.
  if (!to && !left.length) return { ...d, series: { ...series, [from.id]: { ...from, name: '' } } }
  if (left.length) series[from.id] = { ...from, bookIds: left }
  else {
    delete series[from.id]
    shelf = shelf.filter((x) => x !== from.id)
  }
  let home: Series
  if (to) home = { ...series[to]!, bookIds: [...series[to]!.bookIds, bookId] }
  else {
    // The look goes with the book, so nothing changes in its pieces.
    home = { ...from, id: newId(), name: '', bookIds: [bookId], sample: undefined }
    shelf = [...shelf, home.id]
  }
  series[home.id] = home
  return tidyDoc({ ...d, series, shelf, books: { ...d.books, [bookId]: { ...rec, seriesId: home.id } } })
}

export function reorderBook(seriesId: string, bookId: string, by: -1 | 1): void {
  commit('Change the reading order', (d) => {
    const s = d.series[seriesId]!
    const at = s.bookIds.indexOf(bookId)
    const to = at + by
    if (at < 0 || to < 0 || to >= s.bookIds.length) return d
    const bookIds = [...s.bookIds]
    ;[bookIds[at], bookIds[to]] = [bookIds[to]!, bookIds[at]!]
    return { ...d, series: { ...d.series, [seriesId]: { ...s, bookIds } } }
  })
}

// Covers

/** Draws the cover again at a sensible size. That also removes any hidden data in the file. */
async function cleanCover(file: Blob): Promise<{ blob: Blob; colors: string[] }> {
  const pic = await createImageBitmap(file)
  const k = Math.min(1, 1600 / Math.max(pic.width, pic.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(pic.width * k))
  c.height = Math.max(1, Math.round(pic.height * k))
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(pic, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('cover'))), 'image/jpeg', 0.93))
  const small = document.createElement('canvas')
  small.width = 90
  small.height = Math.max(1, Math.round((90 * pic.height) / pic.width))
  const s = small.getContext('2d', { willReadFrequently: true })!
  s.drawImage(pic, 0, 0, small.width, small.height)
  pic.close()
  return { blob, colors: coverColors(s.getImageData(0, 0, small.width, small.height).data) }
}

/** Returns a plain message when the picture can't be used. */
export async function setCover(bookId: string, file: File): Promise<string | null> {
  if (!/^image\/(?:jpeg|png)$/.test(file.type)) return 'Use a JPG or PNG picture of your cover.'
  if (file.size > 20 * 1024 * 1024) return 'This picture is over 20 MB. Save a smaller copy and try again.'
  try {
    const { blob, colors } = await cleanCover(file)
    const key = await putCover(`cover-${newId()}`, blob)
    editBook(bookId, { cover: key, coverColors: colors, accent: colors[0] ?? null }, 'Add a cover')
    return null
  } catch {
    return 'This picture could not be read. Save it again as JPG or PNG.'
  }
}

// Lines

export function addLine(bookId: string, start: number, end: number, more: Partial<Line> = {}): string {
  const book = bookOf(bookId)!
  const { doc } = get()
  const same = Object.values(doc.lines).find((l) => l.bookId === bookId && l.source === 'book' && l.start === start && l.end === end)
  if (same) {
    // Marking it by hand makes it the author's own choice.
    if (same.aside && !more.aside) editLine(same.id, { aside: undefined }, 'Mark a line')
    return same.id
  }
  const id = newId()
  const line: Line = { id, bookId, source: 'book', start, end, words: book.text.slice(start, end), quotes: 'auto', createdAt: Date.now(), ...more }
  commit('Mark a line', (d) => ({ ...d, lines: { ...d.lines, [id]: line } }))
  return id
}

export function addOwnLine(bookId: string, words: string, note: Line['note'] = 'yours', near?: number): string {
  const id = newId()
  // Several pasted lines can arrive in one millisecond. Keep their order when storage sorts by id.
  let createdAt = Date.now()
  for (const l of Object.values(get().doc.lines)) if (l.bookId === bookId && l.source === 'own') createdAt = Math.max(createdAt, l.createdAt + 1)
  const line: Line = { id, bookId, source: 'own', start: 0, end: 0, words: words.replace(/\s+/g, ' ').trim(), quotes: 'auto', note, ...(near === undefined ? {} : { near }), createdAt }
  commit('Add a line', (d) => ({ ...d, lines: { ...d.lines, [id]: line } }))
  return id
}

export function editLine(id: string, change: Partial<Line>, label = 'Change a line'): void {
  const lost = new Set<string>()
  commit(label, (d) => {
    const was = d.lines[id]!
    const next = { ...was, ...change }
    if (sameWords(was, next)) return { ...d, lines: { ...d.lines, [id]: next } }
    // Word positions move when the words do, so hand-made breaks and stressed words can't be kept.
    const pieces = { ...d.pieces }
    for (const p of Object.values(d.pieces)) if (p.breaks[id]) { const { [id]: _b, ...breaks } = p.breaks; pieces[p.id] = { ...p, breaks }; lost.add('breaks') }
    if (was.stress && !change.stress) lost.add('stressed words')
    return { ...d, pieces, lines: { ...d.lines, [id]: { ...next, stress: change.stress } } }
  })
  if (lost.size) toast(`The words changed, so the ${[...lost].join(' and ')} you chose for this line are back to automatic.`, { undo: true })
}

/** The author says that these lines give nothing away. */
export const clearLate = (ids: string[]): boolean => commit('Clear the late flag', (d) => ({ ...d, lines: { ...d.lines, ...Object.fromEntries(ids.map((id) => [id, { ...d.lines[id]!, lateCleared: true }])) } }))

/** The same words in the same order, though perhaps from another place, or with a quotation mark mended. */
function sameWords(a: Line, b: Line): boolean {
  const words = (l: Line) => tokenize(showLine(l, bookOf(l.bookId)).text).map((t) => t.text.replace(/["“”‘’']/g, '')).join(' ')
  return words(a) === words(b)
}

/** Where else the words of a line stand in the book. Places another line has taken are left out of next. */
export function whereElse(line: Line, book: Book | null, lines: Line[]): { count: number; at: number; next: number | null } | null {
  if (!book || line.source !== 'book' || line.end <= line.start) return null
  const places = placesOf(book, line.start, line.end)
  if (places.length < 2) return null
  const at = places.indexOf(line.start)
  const taken = (p: number) => lines.some((l) => l.id !== line.id && l.source === 'book' && l.start === p && l.end - l.start === line.end - line.start)
  const next = [...places.slice(at + 1), ...places.slice(0, at)].find((p) => !taken(p)) ?? null
  return { count: places.length, at: at + 1, next }
}

/** Points a line at another place with the same words. The late flag follows it. */
export function moveToPlace(line: Line, book: Book, start: number): void {
  const end = start + line.end - line.start
  const quotes = line.quotes === 'printed' || (line.quotes === 'both' && readQuotes(book, start, end).spoken) ? line.quotes : 'auto'
  editLine(line.id, { start, end, words: book.text.slice(start, end), quotes, lateCleared: undefined }, 'Use another place in the book')
}

export function removeLine(id: string): void {
  const dropped = new Set<string>()
  let [posts, shorter] = [0, 0]
  const gone = commit('Remove a line', (d) => {
    const { [id]: line, ...lines } = d.lines
    if (!line) return d
    const pieces: Record<string, Piece> = {}
    // What is still being made changes too, but only posts are counted.
    const inSet = new Set(Object.values(d.books).flatMap((b) => b.pieceIds))
    for (const p of Object.values(d.pieces)) {
      if (!p.lineIds.includes(id)) { pieces[p.id] = p; continue }
      const lineIds = p.lineIds.filter((l) => l !== id)
      // A conversation of one is not a conversation.
      if (p.kind === 'seriesLines' || (lineIds.length >= (p.kind === 'scene' ? 2 : 1) && p.kind !== 'line')) { pieces[p.id] = { ...p, lineIds }; shorter += Number(inSet.has(p.id)) }
      else { dropped.add(p.id); posts += Number(inSet.has(p.id)) }
    }
    const books = dropped.size ? Object.fromEntries(Object.entries(d.books).map(([k, b]) => [k, b.pieceIds.some((x) => dropped.has(x)) ? { ...b, pieceIds: b.pieceIds.filter((x) => !dropped.has(x)) } : b])) : d.books
    return { ...d, lines, pieces, books }
  })
  if (gone) toast(`Line removed${posts ? `, with ${count(posts, 'post')}` : ''}.${shorter ? ` ${count(shorter, 'other post')} lost these words.` : ''}`, { undo: true })
}

export interface Pasted {
  exact: number
  close: { words: string; match: Extract<Match, { kind: 'close' }> }[]
  own: number
  first: string | null
  /** What came along with the lines and is not part of them: names, page numbers, list marks. */
  left: string[]
  /** How many lines at the end were past the limit, and not read. */
  over: number
}

const PASTE_MOST = 200
/** What to say about lines past the limit. */
export const notRead = (over: number): string => (over ? `The last ${over === 1 ? 'line was' : `${over} lines were`} not read. Pullquill reads ${PASTE_MOST} at a time, so paste ${over === 1 ? 'it' : 'those'} again.` : '')

/** The names a copied line is likely to carry. */
export const namesOf = (b: Pick<BookRec, 'title' | 'pen'>): string[] => [b.title.trim(), b.pen.trim()].filter(Boolean)

/** Looks up each pasted paragraph. Exact ones are marked at once. Close ones wait for the author. */
export function pasteLines(bookId: string, text: string): Pasted {
  const book = bookOf(bookId)
  const names = namesOf(get().doc.books[bookId]!)
  const all = text.replace(/\r/g, '').split(/\n\s*\n|\n/).map((r) => r.trim()).filter((r) => /[\p{L}\p{N}]/u.test(r))
  const rows = all.slice(0, PASTE_MOST)
  const out: Pasted = { exact: 0, close: [], own: 0, first: null, left: [], over: all.length - rows.length }
  for (const pasted of rows) {
    const { row, sign } = unquoted(pasted)
    if (sign) out.left.push(sign)
    // The signs for italics are no part of the words, unless the book really has them there.
    const said = readEmphasis(row).map((s) => s.t).join('')
    const r = book && said !== row && matchPasted(row, book, names).match?.kind === 'exact' ? row : said
    if (r !== row) out.left.push(row.includes('*') ? '*' : '_')
    if (rows.length > 1 && isCreditRow(r, names)) {
      out.left.push(r)
      continue
    }
    const { match: m, peeled } = book ? matchPasted(r, book, names) : { match: null, peeled: null }
    const { words, front, back } = !peeled || m?.kind === 'none' ? peelOwn(r, names) : peeled
    out.left.push(...[front, back].filter(Boolean))
    if (m?.kind === 'exact') {
      out.first ??= addLine(bookId, m.start, m.end, { quotes: m.quotes })
      if (out.exact || out.own) addLine(bookId, m.start, m.end, { quotes: m.quotes })
      out.exact++
    } else if (m?.kind === 'close') out.close.push({ words, match: m })
    else {
      const id = addOwnLine(bookId, words)
      out.first ??= id
      out.own++
    }
  }
  return out
}

// Pieces

const sizeOf = (format: Format): SizeId => (format === 'video' ? 'story' : 'feed')

/** The piece a marked line plays as before anything is saved. It is the same drawing once it is. */
export function linePiece(doc: Doc, line: Line, format: Format = 'video'): Piece {
  const have = doc.books[line.bookId]?.pieceIds.map((id) => doc.pieces[id]).find((p) => p?.kind === 'line' && p.lineIds[0] === line.id && p.format === format)
  const id = draftId(line.id, format)
  return have ?? doc.pieces[id] ?? { id, bookId: line.bookId, kind: 'line', format, size: sizeOf(format), lineIds: [line.id], breaks: {}, seed: seedOf(line.id) }
}

/** The same words as another kind of file. Breaks suit one kind, so it starts with natural ones. */
const inFormat = (p: Piece, format: Format): Piece => (p.format === format ? p : { ...p, format, size: sizeOf(format), breaks: {} })
const sameSays = (a: Piece, b: Piece): boolean => a.kind === b.kind && a.lineIds.join() === b.lineIds.join() && a.hook === b.hook && a.tropes?.join('|') === b.tropes?.join('|')

/** A beginning, for the one place where a book keeps the piece of this kind that is being made. */
export const freshPiece = (rec: BookRec, kind: PieceKind, format: Format, lineIds: string[]): Piece =>
  ({ id: draftId(rec.id, kind), bookId: rec.id, kind, format, size: sizeOf(format), lineIds, breaks: {}, seed: seedOf(rec.id + kind), ...(kind === 'trope' ? { hook: '', tropes: [] } : {}) })

/** The piece on the stage of Pieces: the one the author picked, or else the one they are making of this kind. */
export function pieceFor(doc: Doc, rec: BookRec, kind: PieceKind, format: Format, picked?: string, line?: Line): Piece | null {
  const inSet = rec.pieceIds.map((id) => doc.pieces[id]).filter((p): p is Piece => !!p)
  // What is being made can't go on with words that are no longer in the book.
  const goesOn = (p: Piece | undefined) => (p && (inSet.includes(p) || !p.lineIds.some((id) => !doc.lines[id] || isLost(doc.lines[id]))) ? p : undefined)
  const has = goesOn(picked ? doc.pieces[picked] : undefined)
  if (kind === 'line') {
    const of = has?.kind === 'line' ? doc.lines[has.lineIds[0]!] : undefined
    return of && has!.format === format ? has! : of ?? line ? linePiece(doc, (of ?? line)!, format) : null
  }
  if (has?.kind === kind && has.bookId === rec.id) {
    if (has.format === format || !inSet.includes(has)) return inFormat(has, format)
    // A post stays the kind of file it is. The same words as another kind are another post, once they are added.
    const id = draftId(has.id, format)
    return [...inSet, doc.pieces[id]].find((p) => p?.format === format && sameSays(p, has)) ?? { ...inFormat(has, format), id, caption: undefined, madeAt: undefined, madeOf: undefined }
  }
  const made = goesOn(doc.pieces[draftId(rec.id, kind)])
  if (!kind.startsWith('series')) return inFormat(made ?? freshPiece(rec, kind, format, kind === 'scene' && line ? [line.id] : []), format)
  // A book that joined the series since then has a line too.
  const each = kind === 'seriesOrder' ? [] : booksOf(doc, rec.seriesId).flatMap((b) => made?.lineIds.find((id) => doc.lines[id]!.bookId === b.id) ?? bestLine(doc, b)?.id ?? [])
  return inSet.find((p) => p.kind === kind && p.format === format) ?? inFormat({ ...(made ?? freshPiece(rec, kind, format, each)), lineIds: each }, format)
}

/**
 * The one way a piece changes while it is being made. What the author does is kept at once, so nothing is lost, but it
 * is no post until they add or download it (keepPiece). A post that has nothing left to say steps out of the set, and
 * back to its place when it says something again. So one idea is one post, however often it is written anew.
 */
export function changePiece(piece: Piece, change: Partial<Piece>, label: string): string {
  commit(label, (d) => {
    const book = d.books[piece.bookId]!
    const { place, ...next }: Piece = { ...piece, ...change }
    const rest = book.pieceIds.filter((id) => id !== next.id)
    const at = place ?? book.pieceIds.indexOf(next.id)
    if (at < 0) return { ...d, pieces: { ...d.pieces, [next.id]: next } }
    const on = isEnough(next)
    return { ...d, pieces: { ...d.pieces, [next.id]: on ? next : { ...next, place: at } }, books: { ...d.books, [book.id]: { ...book, pieceIds: on ? [...rest.slice(0, at), next.id, ...rest.slice(at)] : rest } } }
  }, `piece:${piece.id}:${Object.keys(change).join()}`)
  return piece.id
}

/** Puts a piece at the end of the set, where it gets an id of its own. */
export function keepPiece(piece: Piece, label = 'Add a piece'): Piece {
  const { doc } = get()
  if (doc.books[piece.bookId]?.pieceIds.includes(piece.id)) return doc.pieces[piece.id]!
  // A second press before the screen has caught up brings the same sketch again. It is kept once.
  const same = (p: Piece) => Object.entries(piece).every(([k, v]) => k === 'id' || JSON.stringify(v) === JSON.stringify(p[k as keyof Piece]))
  const twin = (doc.books[piece.bookId]?.pieceIds ?? []).map((id) => doc.pieces[id]).find((p) => p && same(p))
  if (twin) return twin
  const p = { ...piece, id: piece.id.startsWith('draft-') ? newId() : piece.id }
  commit(label, (d) => {
    const { [piece.id]: _draft, ...pieces } = d.pieces
    return { ...d, pieces: { ...pieces, [p.id]: p }, books: { ...d.books, [p.bookId]: { ...d.books[p.bookId]!, pieceIds: [...d.books[p.bookId]!.pieceIds, p.id] } } }
  })
  return p
}

export function addPieces(bookId: string, list: Piece[], order?: (ids: string[], d: Doc) => string[]): void {
  commit('Fill the set', (d) => {
    const pieces = { ...d.pieces }
    for (const p of list) {
      // Breaks and a pace the author already gave this line go with it.
      const id = draftId(p.lineIds[0]!, p.format)
      const { breaks, pace } = pieces[id] ?? p
      delete pieces[id]
      pieces[p.id] = { ...p, breaks, ...(pace === undefined ? {} : { pace }) }
    }
    const next = { ...d, pieces }
    const ids = [...d.books[bookId]!.pieceIds, ...list.map((p) => p.id)]
    return mixed({ ...next, books: { ...d.books, [bookId]: { ...d.books[bookId]!, pieceIds: order ? order(ids, next) : ids } } }, bookId)
  })
}

/** Gives the posts of a set that have no version of their own one that differs from their neighbors. */
function mixed(d: Doc, bookId: string): Doc {
  const mix = mixSet(d.books[bookId]!.pieceIds.map((id) => d.pieces[id]).filter((p): p is Piece => !!p))
  return { ...d, pieces: { ...d.pieces, ...Object.fromEntries(Object.entries(mix).map(([id, m]) => [id, { ...d.pieces[id]!, mix: m }])) } }
}

/** Posts in versions of the look that take turns, or every post in the same one. */
export function varySet(bookId: string, on: boolean): void {
  commit(on ? 'Vary the posts' : 'Make the posts alike', (d) => {
    const s = d.series[d.books[bookId]!.seriesId]!
    const next = { ...d, series: { ...d.series, [s.id]: { ...s, same: on ? undefined : true } } }
    return on ? s.bookIds.reduce(mixed, next) : next
  })
}

/** A change that can be undone from a note about it is a step of its own, so it takes no group. */
export function editPiece(id: string, change: Partial<Piece>, label = 'Change a piece', group = `piece:${id}:${Object.keys(change).join()}`): void {
  commit(label, (d) => (d.pieces[id] ? { ...d, pieces: { ...d.pieces, [id]: { ...d.pieces[id]!, ...change } } } : d), group)
}

export function removePiece(id: string): void {
  const gone = commit('Remove a piece', (d) => {
    const { [id]: p, ...pieces } = d.pieces
    if (!p) return d
    const b = d.books[p.bookId]!
    return { ...d, pieces, books: { ...d.books, [b.id]: { ...b, pieceIds: b.pieceIds.filter((x) => x !== id) } } }
  })
  if (gone) toast('Post removed.', { undo: true })
}

export function movePiece(bookId: string, id: string, to: number): void {
  commit('Change the order', (d) => {
    const b = d.books[bookId]!
    const at = b.pieceIds.indexOf(id)
    if (at < 0 || to < 0 || to >= b.pieceIds.length || to === at) return d
    const pieceIds = b.pieceIds.filter((x) => x !== id)
    pieceIds.splice(to, 0, id)
    return { ...d, books: { ...d.books, [bookId]: { ...b, pieceIds } } }
  })
}

/** Notes that the file of a piece was handed over, and what it showed, without adding a step to undo. */
export function markMade(made: { id: string; of?: string }[]): void {
  const madeAt = Date.now()
  note((d) => {
    const seen = made.filter((m) => d.pieces[m.id])
    return { ...d, pieces: { ...d.pieces, ...Object.fromEntries(seen.map((m) => [m.id, { ...d.pieces[m.id]!, madeAt, madeOf: m.of }])) } }
  })
}

export const seriesHasMade = (d: Doc, seriesId: string): boolean => booksOf(d, seriesId).some((b) => b.pieceIds.some((id) => d.pieces[id]?.madeAt))

export { bookOf, coverBlob, indexBook }
