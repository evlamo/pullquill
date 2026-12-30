import { mixSet } from '../kit/fill.ts'
import { indexBook, type Book } from '../text/book.ts'
import { openPasted } from '../text/open.ts'
import type { BookText } from '../text/types.ts'
import { DEFAULT_LOOK, seedOf, type BookRec, type Doc, type Line, type Mood, type Piece, type Series } from '../store/model.ts'
import heights from './wuthering-heights-9.txt?raw'
import jane from './jane-eyre-23.txt?raw'

/** Two public domain chapters as a finished two-book series. */

export const SAMPLE_SERIES = 'sample-series'
export const SAMPLE_JANE = 'sample-jane'
export const SAMPLE_HEIGHTS = 'sample-heights'

interface Pick { id: string; words: string; mood?: Mood }

const JANE: Pick[] = [
  { id: 'sample-j1', words: '“I am no bird; and no net ensnares me; I am a free human being with an independent will, which I now exert to leave you.”', mood: 'danger' },
  { id: 'sample-j2', words: '“Do you think I am an automaton?—a machine without feelings?', mood: 'ache' },
  { id: 'sample-j3', words: '“I ask you to pass through life at my side—to be my second self, and best earthly companion.”', mood: 'swoon' },
]
const HEIGHTS: Pick[] = [
  { id: 'sample-h1', words: 'Whatever our souls are made of, his and mine are the same; and Linton’s is as different as a moonbeam from lightning, or frost from fire.”', mood: 'swoon' },
  { id: 'sample-h2', words: 'If all else perished, and _he_ remained, _I_ should still continue to be', mood: 'ache' },
  { id: 'sample-h3', words: 'My love for Heathcliff resembles the eternal rocks beneath: a source of little visible delight, but necessary.', mood: 'ache' },
]

export interface Sample {
  doc: Doc
  texts: Record<string, BookText>
  covers: { key: string; which: 'jane' | 'heights' }[]
}

function mark(book: Book, bookId: string, picks: Pick[]): Line[] {
  return picks.flatMap((p, n) => {
    const words = p.words.replaceAll('_', '')
    let start = book.text.indexOf(words)
    let used = words
    if (start < 0) {
      // A pick that begins mid-paragraph may have no mark in front of it in the book.
      used = words.replace(/^“/, '')
      start = book.text.indexOf(used)
    }
    if (start < 0) return []
    return [{ id: p.id, bookId, source: 'book' as const, start, end: start + used.length, words: used, quotes: 'auto' as const, mood: p.mood, createdAt: n + 1 }]
  })
}

export function makeSample(): Sample {
  const texts = { [SAMPLE_JANE]: openPasted(jane).text, [SAMPLE_HEIGHTS]: openPasted(heights).text }
  const books = { [SAMPLE_JANE]: indexBook(texts[SAMPLE_JANE]!), [SAMPLE_HEIGHTS]: indexBook(texts[SAMPLE_HEIGHTS]!) }
  const series: Series = { id: SAMPLE_SERIES, name: 'Two Brontë novels', look: 'marked', settings: { ...DEFAULT_LOOK }, endCard: true, bookIds: [SAMPLE_JANE, SAMPLE_HEIGHTS], sample: true }
  const base = { seriesId: SAMPLE_SERIES, note: '', where: '', everyDays: 2, scope: 'chapter' as const, edition: 1, hasText: true, named: true }
  const recs: BookRec[] = [
    { ...base, id: SAMPLE_JANE, title: 'Jane Eyre', pen: 'Charlotte Brontë', accent: '#ffb3a7', cover: 'cover-sample-jane', coverColors: ['#b8323f', '#f2a65a', '#2a1026', '#ffe9d2'], tags: '#janeeyre #bookquotes', words: books[SAMPLE_JANE]!.words, pieceIds: [], sample: 'jane' },
    { ...base, id: SAMPLE_HEIGHTS, title: 'Wuthering Heights', pen: 'Emily Brontë', accent: '#8fd3c6', cover: 'cover-sample-heights', coverColors: ['#16525c', '#8fc7bd', '#0a262c', '#ffd98a'], tags: '#wutheringheights #bookquotes', words: books[SAMPLE_HEIGHTS]!.words, pieceIds: [], sample: 'heights' },
  ]
  const lines = [...mark(books[SAMPLE_JANE]!, SAMPLE_JANE, JANE), ...mark(books[SAMPLE_HEIGHTS]!, SAMPLE_HEIGHTS, HEIGHTS)]
  const pieces: Piece[] = []
  const add = (rec: BookRec, p: Pick2) => {
    const piece: Piece = { id: `${p.lineId}-${p.format}`, bookId: rec.id, kind: 'line', format: p.format, size: p.format === 'video' ? 'story' : 'feed', lineIds: [p.lineId], breaks: {}, seed: seedOf(p.lineId) }
    pieces.push(piece)
    rec.pieceIds.push(piece.id)
  }
  for (const rec of recs) {
    const mine = lines.filter((l) => l.bookId === rec.id)
    if (mine[0]) add(rec, { lineId: mine[0].id, format: 'video' })
    if (mine[1]) add(rec, { lineId: mine[1].id, format: 'graphic' })
    if (mine[2]) add(rec, { lineId: mine[2].id, format: 'carousel' })
    const mix = mixSet(pieces.filter((p) => p.bookId === rec.id))
    for (const p of pieces) p.mix ??= mix[p.id]
  }
  const by = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]))
  return {
    doc: { series: by([series]), books: by(recs), lines: by(lines), pieces: by(pieces), shelf: [SAMPLE_SERIES] },
    texts,
    covers: [{ key: 'cover-sample-jane', which: 'jane' }, { key: 'cover-sample-heights', which: 'heights' }],
  }
}

interface Pick2 { lineId: string; format: Piece['format'] }
