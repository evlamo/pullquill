import type { LineRef } from '../text/shown.ts'

export { isLost } from '../text/shown.ts'
import type { Format, LookId, LookSettings, SizeId, Step } from '../scene/types.ts'

export const SCHEMA = 1
/** A carousel holds ten slides, so nine books and the closing card. */
export const MAX_SERIES = 9

export type Mood = 'swoon' | 'banter' | 'ache' | 'danger' | 'heat'
export const MOODS: { id: Mood; name: string }[] = [
  { id: 'swoon', name: 'Swoon' }, { id: 'banter', name: 'Banter' }, { id: 'ache', name: 'Ache' },
  { id: 'danger', name: 'Danger' }, { id: 'heat', name: 'Heat' },
]

export interface Series {
  id: string
  /** Empty for a book that stands alone. */
  name: string
  look: LookId
  settings: LookSettings
  endCard: boolean
  /** Every post in the same version of the look. Off, neighbors in a set differ. */
  same?: boolean
  bookIds: string[]
  sample?: boolean
}

export interface BookRec {
  id: string
  seriesId: string
  title: string
  pen: string
  accent: string | null
  /** Key of the cover picture in storage. */
  cover?: string
  coverColors?: string[]
  note: string
  where: string
  tags: string
  scope: 'chapter' | 'whole'
  words: number
  /** Goes up each time the manuscript is replaced. */
  edition: number
  hasText: boolean
  pieceIds: string[]
  startDate?: string
  everyDays: number
  sample?: 'jane' | 'heights'
  /** The small title form has been answered or skipped. */
  named?: boolean
  /** The question where people can read the book has been answered or skipped. */
  whereAsked?: boolean
}

export interface Line extends LineRef {
  id: string
  bookId: string
  mood?: Mood
  lateCleared?: boolean
  /** Where one of the author's pasted lines came from, when it is not in the book. */
  note?: 'yours' | 'retyped'
  /** About where the words stood in the book before they changed. Only the question about late lines uses it: the words are no longer read from there. */
  near?: number
  /** Word positions the author stressed. Empty is none, missing leaves it to the look. It holds for every piece made from the line. */
  stress?: number[]
  /** Came along when a conversation was made. The author did not choose it by itself. */
  aside?: boolean
  createdAt: number
}

export type PieceKind = 'line' | 'scene' | 'trope' | 'seriesOrder' | 'seriesLines'

/** How far one post steps from the series: to another of the look's backgrounds, and another height for the words. */
export interface Mix {
  ground: Step
  place: Step
  /** The author chose the place by hand, so the words go all the way there. */
  placed?: true
}

export interface Piece {
  id: string
  bookId: string
  kind: PieceKind
  format: Format
  size: SizeId
  lineIds: string[]
  /** Word positions where a new card begins, for each line. Missing means natural breaks. */
  breaks: Record<string, number[]>
  /** Speakers whose side was swapped by hand. */
  swapped?: string[]
  hook?: string
  tropes?: string[]
  pace?: Step
  mix?: Mix
  seed: number
  /** Missing until the author edits it. Until then the caption follows the line and book. */
  caption?: string
  madeAt?: number
  /** What the file showed when it was saved (stampOf). Once the post shows something else, it is no longer "saved". */
  madeOf?: string
  /** Its place in the set, while it has nothing to say and is out of it. */
  place?: number
}

export interface Settings {
  id: 'settings'
  pen: string
  website: string
  note: string
  textSize: 0 | 1 | 2
  overlay: boolean
  /** Puts a small credit to Pullquill on what is made. Off unless the author turns it on. */
  credit: boolean
}

/** Everything that can be undone. Manuscripts and covers are kept apart. */
export interface Doc {
  series: Record<string, Series>
  books: Record<string, BookRec>
  lines: Record<string, Line>
  pieces: Record<string, Piece>
  shelf: string[]
}

export const EMPTY: Doc = { series: {}, books: {}, lines: {}, pieces: {}, shelf: [] }

export const DEFAULT_LOOK: LookSettings = { lettering: 1, pace: 1, place: 'middle', ground: 0 }

export const newId = (): string => crypto.randomUUID().replaceAll('-', '').slice(0, 16)

/** The same line always gets the same drawing, before and after it is saved as a piece. */
export function seedOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 1
}

export const linesOf = (d: Doc, bookId: string): Line[] =>
  Object.values(d.lines).filter((l) => l.bookId === bookId).sort((a, b) => (a.source === b.source ? a.start - b.start || a.createdAt - b.createdAt : a.source === 'book' ? -1 : 1))

/** A line that only came along with a conversation is shown while that conversation is in the set. The author never chose it by itself. */
export function linesShown(d: Doc, bookId: string): Line[] {
  const lines = linesOf(d, bookId)
  if (!lines.some((l) => l.aside)) return lines
  const used = new Set(d.books[bookId]?.pieceIds.flatMap((id) => d.pieces[id]?.lineIds ?? []))
  return lines.filter((l) => !l.aside || used.has(l.id))
}

/** Says enough to be a post. Less than this is only a beginning. */
export const isEnough = (p: Piece): boolean => (p.kind !== 'scene' || p.lineIds.length >= 2) && (p.kind !== 'trope' || !!p.hook?.trim() || !!p.tropes?.some((t) => t.trim()))

/** What is being made is kept under an id of its own, one for each thing it can be, so changing it never makes a second one. */
export const draftId = (of: string, what: string): string => `draft-${of}-${what}`

export const booksOf = (d: Doc, seriesId: string): BookRec[] => (d.series[seriesId]?.bookIds ?? []).map((id) => d.books[id]).filter((b): b is BookRec => !!b)

/** “Both books”, “All 3 books”. */
export const everyBook = (n: number): string => (n === 2 ? 'Both books' : `All ${n} books`)

export const titleOf = (b: BookRec): string => b.title || 'Untitled book'

/** It had a manuscript, and the browser no longer has it. A book of only pasted lines never had one, so it has no words. */
export const lostText = (b: BookRec): boolean => !b.hasText && b.words > 0
