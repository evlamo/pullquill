import { countWords } from './chapters.ts'
import type { BookText, Chapter, Para } from './types.ts'

/** The whole book as one string, with a line end between paragraphs. Every line is a range into this. */
export interface Book {
  text: string
  paras: readonly Para[]
  starts: number[]
  chapters: readonly Chapter[]
  words: number
  /** Where story text begins and ends, for "late in the book". */
  storyBefore: number[]
  storyLength: number
}

export function indexBook(b: BookText): Book {
  const starts: number[] = []
  let at = 0
  for (const p of b.paras) {
    starts.push(at)
    at += p.t.length + 1
  }
  const text = b.paras.map((p) => p.t).join('\n')
  const storyBefore: number[] = []
  let story = 0
  b.chapters.forEach((c, n) => {
    storyBefore.push(story)
    if (c.kind === 'story') story += chapterEnd(b, starts, text.length, n) - starts[c.start]!
  })
  return { text, paras: b.paras, starts, chapters: b.chapters, words: countWords(b.paras), storyBefore, storyLength: story }
}

function chapterEnd(b: BookText, starts: number[], length: number, n: number): number {
  const next = b.chapters[n + 1]
  return next ? starts[next.start]! : length
}

export function chapterRange(b: Book, n: number): [number, number] {
  const next = b.chapters[n + 1]
  return [b.starts[b.chapters[n]!.start]!, next ? b.starts[next.start]! - 1 : b.text.length]
}

export function paraAt(b: Book, pos: number): number {
  let lo = 0
  let hi = b.starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (b.starts[mid]! <= pos) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function chapterAt(b: Book, pos: number): number {
  const p = paraAt(b, pos)
  let n = 0
  for (let i = 0; i < b.chapters.length; i++) if (b.chapters[i]!.start <= p) n = i
  return n
}

/** How far into the story a place is, 0 to 1. Front and back matter do not count. */
export function storyPlace(b: Book, pos: number): number {
  const n = chapterAt(b, pos)
  const c = b.chapters[n]!
  const before = b.storyBefore[n]!
  if (!b.storyLength) return 0
  return (before + (c.kind === 'story' ? pos - b.starts[c.start]! : 0)) / b.storyLength
}

export const LATE_FROM = 0.75

export function isLate(b: Book, scope: 'chapter' | 'whole', start: number): boolean {
  return scope === 'whole' && storyPlace(b, start) >= LATE_FROM
}

/** One chapter, or a whole book? Only a guess: the author can correct it. */
export function guessScope(b: Book): 'chapter' | 'whole' {
  const story = b.chapters.filter((c) => c.kind === 'story').length
  return story >= 4 || b.words > 25_000 ? 'whole' : 'chapter'
}

const DASH = '—'
const TRAIL_OPENERS = '“‘«„‹(['
const LEAD_CLOSERS = '”’»›)],;:!?'

const gap = (ch: string | undefined) => ch === undefined || ch === ' ' || ch === '\n' || ch === ' ' || ch === ' '

/** Widens a rough range to whole words, then drops stray marks and spaces at its ends. */
export function snapToWords(text: string, a: number, b: number): [number, number] | null {
  let start = Math.max(0, Math.min(a, b))
  let end = Math.min(text.length, Math.max(a, b))
  while (start < end && gap(text[start])) start++
  while (end > start && gap(text[end - 1])) end--
  if (start >= end) {
    // A plain click: take the word under it.
    start = end = Math.min(Math.max(a, 0), text.length)
    if (gap(text[start]) && !gap(text[start - 1])) start = end = start - 1
    if (gap(text[start])) return null
  }
  while (!gap(text[start - 1]) && text[start - 1] !== DASH && start > 0) start--
  if (text[end - 1] !== DASH || end === start) while (end < text.length && !gap(text[end]) && text[end] !== DASH) end++
  return trimEnds(text, start, end)
}

/** What an author means by a drag or two taps: whole words, without a comma, semicolon or colon after the last one unless the drag covers it. */
export function markWords(text: string, a: number, b: number): [number, number] | null {
  const r = snapToWords(text, a, b)
  return r && Math.max(a, b) < r[1] && /[,;:]/.test(text[r[1] - 1]!) ? [r[0], r[1] - 1] : r
}

export function trimEnds(text: string, start: number, end: number): [number, number] | null {
  while (start < end && (gap(text[start]) || text[start] === DASH || LEAD_CLOSERS.includes(text[start]!))) {
    // ’tis and ’em begin with a mark that belongs to the word.
    if (text[start] === '’' && /\p{L}/u.test(text[start + 1] ?? '')) break
    start++
  }
  while (end > start && (gap(text[end - 1]) || TRAIL_OPENERS.includes(text[end - 1]!))) end--
  if (start >= end || !/[\p{L}\p{N}]/u.test(text.slice(start, end))) return null
  return [start, end]
}


/** Marks that read badly at the end of a card. The author may leave one off: it is still a shorter piece of the book. */
export function looseEnd(text: string, end: number): string | null {
  const names: Record<string, string> = { ',': 'comma', ';': 'semicolon', ':': 'colon', [DASH]: 'dash' }
  return names[text[end - 1] ?? ''] ?? null
}
