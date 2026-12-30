import { paraAt, type Book } from './book.ts'
import { housePair, readQuotes } from './quotes.ts'

/** What the author chose about the outer quotation marks. "auto" follows the rules. */
export type QuoteChoice = 'auto' | 'printed' | 'both' | 'open' | 'close'

export interface LineRef {
  source: 'book' | 'own'
  start: number
  end: number
  /** A copy of the words. For the author's own wording it is the only text there is. */
  words: string
  /** What a line showed before a new edition lost its words, with any mark added to them. */
  was?: string
  quotes: QuoteChoice
  capitals?: boolean
}

export interface Shown {
  text: string
  italics: [number, number][]
  /** Places in text where a new paragraph begins. */
  paragraphs: number[]
  added: { open: string; close: string }
  notes: string[]
  spoken: boolean
  unsure: boolean
}

/** A line whose words are not in the new edition. It waits until the author marks it again. */
export const isLost = (l: Pick<LineRef, 'source' | 'start' | 'end'>): boolean => l.source === 'book' && l.end <= l.start

/** Builds the words that go on screen from the book itself, never from a stored copy. Only a line that is no longer in the book shows its old words, and no file is made of those. */
export function showLine(line: LineRef, book: Book | null): Shown {
  if (line.source === 'own' || !book || isLost(line)) {
    const text = ((isLost(line) && line.was) || line.words).replace(/\s+/g, ' ').trim()
    return finish({ text, italics: [], paragraphs: [], added: { open: '', close: '' }, notes: [], spoken: false, unsure: false }, line)
  }
  const raw = book.text.slice(line.start, line.end)
  const q = readQuotes(book, line.start, line.end)
  let open = ''
  let close = ''
  if (line.quotes === 'auto' && !q.unsure) {
    open = q.open
    close = q.close
  } else if (line.quotes === 'both') {
    const pair = q.spoken ?? housePair(book, line.start)
    open = q.open || pair[0]
    close = q.close || pair[1]
    if (raw.startsWith(pair[0])) open = ''
    if (raw.endsWith(pair[1])) close = ''
  } else if (line.quotes === 'open') open = q.open || housePair(book, line.start)[0]
  else if (line.quotes === 'close') close = q.close || housePair(book, line.start)[1]

  const text = open + raw.replace(/\n/g, ' ') + close
  const shift = open.length
  const paragraphs: number[] = []
  for (let i = raw.indexOf('\n'); i >= 0; i = raw.indexOf('\n', i + 1)) paragraphs.push(i + 1 + shift)
  const italics: [number, number][] = []
  for (let p = paraAt(book, line.start); p < book.paras.length && book.starts[p]! < line.end; p++) {
    for (const [a, b] of book.paras[p]!.i ?? []) {
      const s = Math.max(line.start, book.starts[p]! + a)
      const e = Math.min(line.end, book.starts[p]! + b)
      if (e > s) italics.push([s - line.start + shift, e - line.start + shift])
    }
  }
  const notes: string[] = []
  if (open && close) notes.push('Quotation marks added')
  else if (open) notes.push('Opening quotation mark added')
  else if (close) notes.push('Closing quotation mark added')
  return finish({ text, italics, paragraphs, added: { open, close }, notes, spoken: !!q.spoken && line.quotes !== 'both', unsure: q.unsure && line.quotes === 'auto' }, line)
}

function finish(s: Shown, line: LineRef): Shown {
  if (!line.capitals) return s
  // Letters that grow when capitalised, such as ß, are left alone so nothing moves.
  s.text = capitals(s.text)
  s.notes = [...s.notes, 'Shown in capitals']
  return s
}

const capitals = (t: string) => [...t].map((c) => (c.toUpperCase().length === c.length ? c.toUpperCase() : c)).join('')

export type Standing =
  | { kind: 'exact'; chapter: number }
  | { kind: 'own' }
  | { kind: 'changed' }

/**
 * Exact is worked out every time, from the book and from what the layout will really draw.
 * receipt is the text the layout placed. If it is given and differs by one letter, the stamp goes.
 */
export function standing(line: LineRef, book: Book | null, chapterOf: (pos: number) => number, receipt?: string): Standing {
  const shown = showLine(line, book)
  if (receipt !== undefined && receipt !== shown.text) return { kind: 'changed' }
  if (line.source === 'own' || !book) return { kind: 'own' }
  const printed = book.text.slice(line.start, line.end)
  if (printed !== line.words) return { kind: 'changed' }
  const { open, close } = shown.added
  const body = shown.text.slice(open.length, shown.text.length - close.length)
  const flat = printed.replace(/\n/g, ' ')
  if (body !== (line.capitals ? capitals(flat) : flat)) return { kind: 'changed' }
  return { kind: 'exact', chapter: chapterOf(line.start) }
}
