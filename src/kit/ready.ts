import { compose, coversIn, linesIn, MOST_SLIDES, type Source } from '../scene/compose.ts'
import { specMs, TOO_LONG_MS } from '../scene/words.ts'
import type { VideoKind } from '../render/encode.ts'
import { seedOf, type Doc, type Piece } from '../store/model.ts'
import type { Book } from '../text/book.ts'
import { standing } from '../text/shown.ts'

/** What keeps a piece from becoming a file. */
export interface Stop {
  /** The words are no longer in the book, so nothing else about the piece matters. */
  lost?: true
  /** On its tile in the set. */
  tag: string
  /** In a list, after the number of posts: "2 have words that changed". */
  one: string
  some: string
  /** By the piece itself. */
  says: string
}

const CHANGED: Stop = { lost: true, tag: 'Words changed', one: 'has words that changed in the new edition', some: 'have words that changed in the new edition', says: 'These words changed in the new edition. Mark the line again and use it in place of this one.' }
const NO_VIDEO: Stop = { tag: 'Needs another browser', one: 'is a video, and this browser can’t make video', some: 'are videos, and this browser can’t make video', says: 'This browser can’t make video.' }
const ONE_SLIDE: Stop = { tag: 'Only one slide', one: 'is a carousel with only one slide', some: 'are carousels with only one slide', says: 'This would be one slide, and a carousel needs two. Make a graphic from it, or add a title or a cover, and that becomes the second slide.' }

export function stopOf(piece: Piece, doc: Doc, book: (id: string) => Book | null, video: VideoKind | 'checking'): Stop | null {
  if (linesIn(piece, doc).some((l) => standing(l, book(l.bookId), () => 0).kind === 'changed')) return CHANGED
  if (piece.format === 'video' && video === 'none') return NO_VIDEO
  if (piece.format === 'graphic') return null
  const { cards, settings } = compose(piece, { doc, book, credit: false })
  if (piece.format === 'carousel') {
    if (cards.length === 1) return ONE_SLIDE
    return cards.length > MOST_SLIDES ? { tag: 'Over ten slides', one: 'has more than ten slides', some: 'have more than ten slides', says: `This is ${cards.length} slides, and 10 is the most. Remove some breaks, or use fewer lines.` } : null
  }
  const ms = cards.reduce((n, c) => n + specMs(c, settings.pace), 0)
  return ms > TOO_LONG_MS ? { tag: 'Over a minute', one: 'runs over a minute', some: 'run over a minute', says: `This would run ${Math.round(ms / 1000)} seconds, and apps like 60 or less. Make a carousel from it, or choose a shorter line.` } : null
}

/**
 * A short sign for all that is drawn for a post: words, look, cover, names, the lines at the foot. Nothing while a
 * manuscript it is read from is not open, because then nobody knows yet what would be drawn.
 */
type Available = Source & { coverUrls?: Record<string, string> }
export function stampOf(piece: Piece, { doc, book, credit, coverUrls }: Available): string {
  if (!doc.series[doc.books[piece.bookId]?.seriesId ?? '']) return ''
  if (piece.lineIds.some((id) => !doc.lines[id])) return ''
  if (linesIn(piece, doc).some((l) => l.source === 'book' && (!book(l.bookId) || standing(l, book(l.bookId), () => 0).kind !== 'exact'))) return ''
  const scene = compose(piece, { doc, book, credit })
  if (coversIn(scene).some((key) => !coverUrls?.[key])) return ''
  const drawn = JSON.stringify(scene)
  return `${drawn.length.toString(36)}-${seedOf(drawn).toString(36)}-${seedOf([...drawn].reverse().join('')).toString(36)}`
}

/** Its file was handed over, and a file made now would be the same. Versions up to 1.1.1 did not note what they drew, so for those posts nothing is claimed. */
export const savedAsIs = (piece: Piece, src: Available): boolean => !!piece.madeAt && !!piece.madeOf && piece.madeOf === stampOf(piece, src)

/** Sorts a list into groups that share a key, in the order they first come. */
export function groups<T>(list: T[], key: (x: T) => string): T[][] {
  const out = new Map<string, T[]>()
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x])
  return [...out.values()]
}

/** "6 of 9 posts will be left out of the download, because..." Nothing when all can be made. */
export function leftOut(stops: (Stop | null)[]): string {
  const held = stops.filter((s) => !!s)
  if (!held.length) return ''
  const why = groups(held, (s) => s.tag).map((g) => ({ n: g.length, says: g.length === 1 ? g[0]!.one : g[0]!.some }))
  const start = `${held.length} of ${stops.length} ${stops.length === 1 ? 'post' : 'posts'} will be left out of the download`
  return why.length === 1 ? `${start}, because ${held.length === 1 ? 'it' : 'they'} ${why[0]!.says}.` : `${start}: ${why.map((w) => `${w.n} ${w.says}`).join('; ')}.`
}
