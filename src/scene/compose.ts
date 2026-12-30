import { secondColor } from '../looks/color.ts'
import { LOOKS } from '../looks/index.ts'
import { booksOf, isLost, linesShown, type BookRec, type Doc, type Line, type Piece, type Series } from '../store/model.ts'
import { paraAt, type Book } from '../text/book.ts'
import { showLine } from '../text/shown.ts'
import { naturalStress } from './stress.ts'
import type { CardSpec, LookId, LookSettings, Place, Scene, Tok } from './types.ts'
import { cardStops, countToks, slideBreaks, slideStops, splitAt, tokenize, turnBreaks, videoBreaks } from './words.ts'

/** Turns a piece and its book into a scene: the finished list of cards, ready to draw anywhere. */

export interface Source {
  doc: Doc
  book: (bookId: string) => Book | null
  credit: boolean
}

const tropeToks = (text: string, row: boolean): Tok[] => tokenize(text.replace(/\s+/g, ' ').trim()).map((t, n) => (n === 0 ? { ...t, row: row || undefined, space: row } : t))

export function autoBreaks(line: Line, book: Book | null, piece: Pick<Piece, 'format'>): number[] {
  const shown = showLine(line, book)
  const toks = tokenize(shown.text, shown.italics)
  return piece.format === 'video' ? videoBreaks(shown, toks) : piece.format === 'carousel' ? slideBreaks(shown, toks) : []
}

/**
 * Where the cards of one line begin: as the author set them, or natural places. A turn in a conversation is cut
 * so that every part can be set large. `whole` keeps it on one slide for as long as it fits there at all.
 */
export function breaksFor(piece: Piece, line: Line, book: Book | null, turn?: 'cut' | 'whole'): number[] {
  const own = piece.breaks[line.id]
  if (own) return own
  if (!turn) return autoBreaks(line, book, piece)
  const shown = showLine(line, book)
  const toks = tokenize(shown.text, shown.italics)
  if (turn === 'whole') return countToks(toks) > 45 ? slideStops(toks, 34) : []
  return turnBreaks(toks)
}

/** Marks the stressed words: the author's own, or else the ones this look picks. Nothing else decides what stands out. */
const stress = (toks: Tok[], look: LookId, own?: number[]): Tok[] => {
  const on = own ?? (LOOKS[look].stresses ? naturalStress(toks) : [])
  return toks.map((t, n) => (on.includes(n) ? { ...t, key: true } : t))
}

/** The words of a line, with the stressed ones marked. The same in every kind of file. */
export function lineToks(line: Line, book: Book | null, look: LookId): Tok[] {
  const shown = showLine(line, book)
  return stress(tokenize(shown.text, shown.italics), look, line.stress)
}

function lineCards(piece: Piece, line: Line, book: Book | null, look: LookId, o: { side?: 'left' | 'right'; turn?: 'cut' | 'whole'; foot?: string[] } = {}): CardSpec[] {
  const toks = lineToks(line, book, look)
  const parts = piece.format === 'graphic' ? [toks] : splitAt(toks, breaksFor(piece, line, book, o.turn))
  return parts.map((toks) => ({ kind: 'words' as const, toks, lineId: line.id, side: o.side, foot: o.foot }))
}

/** A carousel holds this many slides. */
export const MOST_SLIDES = 10

/** Where the cards of one line begin in a finished scene, so a list of them shows what is drawn. */
export function breaksIn(scene: Scene, lineId: string): number[] {
  let at = 0
  return scene.cards.flatMap((c) => (c.kind === 'words' && c.lineId === lineId ? [(at += c.toks.length)] : [])).slice(0, -1)
}

/**
 * The lines a piece shows, in their order. A post with a line from each book also has one for a book that joined the series
 * after it was made. The drawing, the check of its words, the caption and the question about late lines all ask here.
 */
export function linesIn(piece: Piece, doc: Doc): Line[] {
  const lines = piece.lineIds.map((id) => doc.lines[id]).filter((l): l is Line => !!l)
  if (piece.kind !== 'seriesLines') return lines
  return booksOf(doc, doc.books[piece.bookId]!.seriesId).flatMap((b) => lines.find((l) => l.bookId === b.id) ?? bestLine(doc, b) ?? [])
}

export function compose(piece: Piece, src: Source): Scene {
  const { doc } = src
  const rec = doc.books[piece.bookId]!
  const series = doc.series[rec.seriesId]!
  const { look } = series
  const isSeries = piece.kind === 'seriesOrder' || piece.kind === 'seriesLines'
  const lines = linesIn(piece, doc)
  const cards: CardSpec[] = []
  let around = { before: '', after: '' }

  const by = [rec.title, rec.pen].map((t) => t.trim()).filter(Boolean)
  const foot = piece.format === 'graphic' && by.length ? by : undefined
  const ends = !isSeries && series.endCard && piece.format !== 'graphic' && !!(rec.title || rec.pen || rec.cover)

  if (piece.kind === 'line') {
    const line = lines[0]
    if (line) {
      const book = src.book(line.bookId)
      cards.push(...lineCards(piece, line, book, look, { foot }))
      around = surroundings(line, book)
    }
  } else if (piece.kind === 'scene') {
    if (piece.format === 'graphic') {
      const toks = lines.flatMap((line, n) => lineToks(line, src.book(line.bookId), look).map((t, k) => (k === 0 && n > 0 ? { ...t, space: true, row: true } : t)))
      cards.push({ kind: 'words', toks, foot })
    } else {
      const said = (turn: 'cut' | 'whole') => lines.flatMap((line, n) => lineCards(piece, line, src.book(line.bookId), look, { side: (n % 2 === 0) !== !!piece.swapped?.includes(line.id) ? 'left' : 'right', turn }))
      const cut = said('cut')
      // Before a carousel has too many slides, each turn keeps to one, in smaller letters.
      cards.push(...(piece.format === 'carousel' && cut.length + (ends ? 1 : 0) > MOST_SLIDES ? said('whole') : cut))
    }
    if (lines[0]) around = surroundings(lines[0], src.book(lines[0].bookId))
  } else if (piece.kind === 'trope') {
    const hook = stress(tropeToks(piece.hook ?? '', false), look)
    const tropes = (piece.tropes ?? []).filter((t) => t.trim())
    if (piece.format === 'graphic') {
      const toks = [...hook, ...tropes.flatMap((t, n) => tropeToks(t, n > 0 || !!hook.length))]
      if (toks.length) cards.push({ kind: 'words', toks, foot })
    } else {
      for (const toks of [hook, ...tropes.map((t) => tropeToks(t, false))].filter((t) => t.length)) {
        for (const part of splitAt(toks, countToks(toks) > 14 ? cardStops(toks, 9) : [])) cards.push({ kind: 'words', toks: part })
      }
    }
  } else {
    const books = booksOf(doc, series.id)
    if (piece.kind === 'seriesOrder') {
      books.forEach((b, n) => cards.push({ kind: 'cover', title: b.title, label: `Book ${n + 1}`, cover: b.cover }))
    } else {
      for (const [n, b] of books.entries()) {
        const line = lines.find((l) => l.bookId === b.id)
        if (line) cards.push(...lineCards(piece, line, src.book(b.id), look, { foot: [b.title || `Book ${n + 1}`] }))
      }
    }
    cards.push({ kind: 'shelf', title: series.name || pens(books) || 'The series', pen: series.name ? pens(books) : '', books: books.map((b) => ({ title: b.title, cover: b.cover })), note: rec.note })
  }

  if (ends && cards.length) {
    const n = series.bookIds.indexOf(rec.id)
    const number = series.name && series.bookIds.length > 1 ? `${series.name}, book ${n + 1}` : undefined
    cards.push({ kind: 'end', title: rec.title, pen: rec.pen, note: rec.note, cover: rec.cover, number })
  }
  if (piece.format === 'carousel') padSlides(cards, rec)

  return {
    format: piece.format,
    size: piece.size,
    look,
    settings: settingsFor(piece, series),
    accent: rec.accent,
    second: secondColor(rec.accent, rec.coverColors),
    seed: piece.seed,
    credit: src.credit,
    cards,
    around,
  }
}

export const PLACES: Place[] = ['upper', 'middle', 'lower']

/** The look of the series, one step to the side where this post has a version of its own. */
export function settingsFor(piece: Piece, series: Series): LookSettings {
  const { settings: s } = series
  const mix = series.same ? undefined : piece.mix
  return { ...s, pace: piece.pace ?? s.pace, ground: (s.ground + (mix?.ground ?? 0)) % 3, place: PLACES[(PLACES.indexOf(s.place) + (mix?.place ?? 0)) % 3]!, ...(mix?.place && !mix.placed ? { varied: true } : {}) }
}

/** A short carousel gets the cover and title, and then where to read. Every slide adds something, so nothing is said twice to fill a place. */
function padSlides(cards: CardSpec[], rec: BookRec): void {
  if (!cards.length || cards.length > 2) return
  if (!cards.some((c) => c.kind === 'end') && (rec.title || rec.pen || rec.cover)) cards.push({ kind: 'end', title: rec.title, pen: rec.pen, note: rec.note, cover: rec.cover })
  if (cards.length < 3 && rec.where) cards.push({ kind: 'end', title: rec.where, pen: rec.title || rec.pen, note: '' })
}

/**
 * The line that speaks for a book: the first one of four to thirty words, which says something and is still read at
 * a glance. Without one, the shortest of the longer lines. "Yes, sir." speaks for a book only when nothing else is marked.
 */
export function bestLine(doc: Doc, b: BookRec): Line | undefined {
  const lines = linesShown(doc, b.id).filter((l) => !isLost(l))
  const words = (l: Line) => l.words.trim().split(/\s+/).length
  const full = lines.filter((l) => words(l) > 3)
  return full.find((l) => words(l) <= 30) ?? full.sort((x, y) => words(x) - words(y))[0] ?? lines[0]
}

function surroundings(line: Line, book: Book | null): Scene['around'] {
  if (!book || line.source === 'own' || isLost(line)) return { before: '', after: '' }
  const p1 = paraAt(book, line.start)
  const p2 = paraAt(book, line.end - 1)
  const from = book.starts[Math.max(0, p1 - 3)]!
  const to = book.starts[Math.min(book.starts.length - 1, p2 + 4)]!
  const flat = (s: string) => s.replace(/\n/g, ' ').trim()
  return { before: flat(book.text.slice(Math.max(from, line.start - 700), line.start)), after: flat(book.text.slice(line.end, Math.min(Math.max(to, line.end), line.end + 700))) }
}

/** Every name on the covers, once. */
export const pens = (books: BookRec[]): string => [...new Set(books.map((b) => b.pen).filter(Boolean))].join(' and ')

/** Which covers a scene needs. */
export const coversIn = (s: Scene): string[] => [...new Set(s.cards.flatMap((c) => (c.kind === 'shelf' ? c.books.map((b) => b.cover) : c.kind === 'words' ? [] : [c.cover])).filter((c): c is string => !!c))]
