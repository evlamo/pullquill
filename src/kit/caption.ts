import { booksOf, type Doc, type Line, type Piece } from '../store/model.ts'
import type { Book } from '../text/book.ts'
import { linesIn, pens } from '../scene/compose.ts'
import { showLine } from '../text/shown.ts'

/** Captions use only words the author already has: the line, title, name, where to read, and their own hashtags. */
export function captionFor(piece: Piece, doc: Doc, book: (id: string) => Book | null): string {
  if (piece.caption !== undefined) return piece.caption
  const rec = doc.books[piece.bookId]!
  const lines = linesIn(piece, doc)
  const say = (l: Line) => showLine(l, book(l.bookId)).text
  const parts: string[] = []
  if (piece.kind === 'line' && lines[0]) parts.push(say(lines[0]))
  else if (piece.kind === 'scene') parts.push(lines.map(say).join('\n'))
  else if (piece.kind === 'trope') {
    if (piece.hook?.trim()) parts.push(piece.hook.trim())
    const tropes = (piece.tropes ?? []).filter((t) => t.trim())
    if (tropes.length) parts.push(tropes.join('\n'))
  } else {
    const books = booksOf(doc, rec.seriesId)
    if (piece.kind === 'seriesLines') parts.push(lines.map(say).join('\n\n'))
    const name = doc.series[rec.seriesId]?.name
    if (name) parts.push(name)
    const list = books.flatMap((b, n) => (b.title ? [`${n + 1}. ${b.title}`] : [])).join('\n')
    if (list) parts.push(list)
  }
  const signed = piece.kind.startsWith('series') ? pens(booksOf(doc, rec.seriesId)) : [rec.title, rec.pen].map((t) => t.trim()).filter(Boolean).join(', ')
  if (signed) parts.push(signed)
  if (rec.note) parts.push(rec.note)
  if (rec.where) parts.push(rec.where)
  const tags = tidyTags(rec.tags)
  if (tags) parts.push(tags)
  return parts.map((t) => t.trim()).filter(Boolean).join('\n\n')
}

/** For each post, whether one before it has the very same caption. */
export function repeats(pieces: Piece[], doc: Doc, book: (id: string) => Book | null): boolean[] {
  const seen = new Set<string>()
  return pieces.map((p) => {
    const words = captionFor(p, doc, book).trim()
    const again = !!words && seen.has(words)
    seen.add(words)
    return again
  })
}

/** Adds a missing # and drops repeats. Never adds a tag. */
export function tidyTags(raw: string): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const tag of raw.split(/[\s,;#]+/)) {
    if (!tag || seen.has(tag.toLowerCase())) continue
    seen.add(tag.toLowerCase())
    out.push(`#${tag}`)
  }
  return out.join(' ')
}

const KINDS: Record<Piece['kind'], string> = { line: 'Line', scene: 'Conversation', trope: 'Tropes', seriesOrder: 'Series in order', seriesLines: 'A line from each book' }
export const FORMATS: Record<Piece['format'], string> = { video: 'Video', carousel: 'Carousel', graphic: 'Graphic' }
export const kindName = (p: Piece): string => KINDS[p.kind]
/** What a post is: "Video" for one line, "Conversation, video" for the rest. */
export const typeName = (p: Piece): string => (p.kind === 'line' ? sizedName(p) : `${kindName(p)}, ${sizedName(p).toLowerCase()}`)
const SIZES: Record<Piece['size'], string> = { feed: 'feed', square: 'square', story: 'tall', wide: 'newsletter' }
/** A line can be in a set as a graphic, or as slides, of two sizes. */
export const sizedName = (p: Piece): string => (p.format === 'graphic' || (p.format === 'carousel' && p.size !== 'feed') ? `${FORMATS[p.format]}, ${SIZES[p.size]}` : FORMATS[p.format])

/** A short label for lists. It tells a conversation from the single line it begins with. */
export function pieceLabel(piece: Piece, doc: Doc, book: (id: string) => Book | null, limit = 60): string {
  const l = piece.lineIds[0] ? doc.lines[piece.lineIds[0]] : undefined
  const words = l ? showLine(l, book(l.bookId)).text : ''
  if (piece.kind === 'scene') return `${piece.lineIds.length} lines, from ${inMarks(shorten(words, limit))}`
  if (piece.kind === 'trope') return shorten(listed([piece.hook ?? '', ...(piece.tropes ?? [])]) || 'Tropes', limit)
  if (piece.kind.startsWith('series')) return booksOf(doc, doc.books[piece.bookId]!.seriesId).map((b, n) => b.title || `Book ${n + 1}`).join(', ')
  return shorten(words, limit)
}

/** Ends a sentence that may close on somebody's words, which bring their own mark. */
export const ended = (t: string): string => (/[.!?…]["”’]?$/.test(t) ? t : `${t}.`)

/** Joins with commas, but puts none after a mark that already ends a phrase. */
export const listed = (parts: string[]): string => parts.map((t) => t.trim()).filter(Boolean).reduce((all, t) => (all ? `${all}${/[.!?…,;:—]["”’]?$/.test(all) ? '' : ','} ${t}` : t), '')

export function shorten(t: string, limit: number): string {
  if (t.length <= limit) return t
  const cut = t.slice(0, limit)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), limit * 0.6)).replace(/[,;:\s]+$/, '')}…`
}

/** "Banter or Heat', 'Swoon, Banter or Heat". */
export const anyOf = (names: string[]): string => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' or ' + names.at(-1))

/** Lines that bring their own quotation marks are not given a second pair. */
export const inMarks = (t: string) => (/^["“‘«„]/.test(t) ? t : `“${t}”`)
