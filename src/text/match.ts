import { paraAt, snapToWords, trimEnds, type Book } from './book.ts'
import { peel, setApart, type Peeled } from './credit.ts'
import { marksIn, readQuotes } from './quotes.ts'
import { sentencesIn } from './sentences.ts'
import type { QuoteChoice } from './shown.ts'

/** Looks up pasted lines in the book. Only straight or curly quotes and spacing may differ. Anything else is shown to the author. */

export interface DiffPart {
  kind: 'same' | 'yours' | 'book'
  text: string
}

export type Match =
  | { kind: 'exact'; start: number; end: number; quotes: QuoteChoice }
  /** `skips` is a whole sentence of the book the author passed over. The book's version would add it, so it is not offered. */
  | { kind: 'close'; start: number; end: number; diff: DiffPart[]; says: string; skips?: string }
  | { kind: 'none' }

const FLAT: Record<string, string> = { '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '‘': "'", '’': "'", '‚': "'", '‹': "'", '›': "'", '\n': ' ', ' ': ' ', ' ': ' ' }

/** One character in, one character out, so places in the flat copy are places in the book. */
export const flatten = (t: string) => t.replace(/[“”„«»‘’‚‹›\n  ]/g, (c) => FLAT[c]!)

const flatCache = new WeakMap<Book, string>()
function flatBook(book: Book): string {
  let f = flatCache.get(book)
  if (f === undefined) {
    f = flatten(book.text)
    flatCache.set(book, f)
  }
  return f
}

const tidy = (pasted: string) => pasted.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim()

/** Looks one line up. When its words stand in several places, the one closest to `near` is taken. */
export function matchLine(pasted: string, book: Book, near = 0): Match {
  const line = tidy(pasted)
  return exactly(line, book, near) ?? nearest(line, book)?.match ?? { kind: 'none' }
}

/** Looks up a line copied from somewhere else. A name, page or list mark around it is left off when the words match better without it. */
export function matchPasted(pasted: string, book: Book, known: string[] = []): { match: Match; peeled: Peeled } {
  const line = tidy(pasted)
  const whole: Peeled = { words: line, front: '', back: '' }
  const readings = [whole, ...peel(line, known)]
  for (const peeled of readings) {
    const match = exactly(peeled.words, book, 0)
    if (!match) continue
    // "Stop. Run! Wait." against "Stop. Run. Wait." is a slip, not a name after "Stop."
    if (peeled.back && !setApart(peeled.back)) {
      const all = nearest(line, book)?.match
      if (all?.kind === 'close' && all.start <= match.start && /[\p{L}\p{N}]/u.test(book.text.slice(match.end, all.end))) return { match: all, peeled: whole }
    }
    return { match, peeled }
  }
  let best: { score: number; match: Match; peeled: Peeled } = { score: 0, match: { kind: 'none' }, peeled: whole }
  for (const peeled of readings) {
    const got = nearest(peeled.words, book)
    if (got && got.score > best.score) best = { ...got, peeled }
  }
  return best
}

function exactly(line: string, book: Book, near: number): Extract<Match, { kind: 'exact' }> | null {
  const want = flatten(line)
  if (!want) return null
  const closest = (t: string) => find(book, t).reduce<number | undefined>((a, b) => (a === undefined || Math.abs(b - near) < Math.abs(a - near) ? b : a), undefined)
  const whole = closest(want)
  if (whole !== undefined) return exact(book, whole, whole + want.length)

  // The outer marks may be the author's own, as in a line typed with straight quotes. Look for the words without them.
  const lead = /^["']+/.exec(want)?.[0].length ?? 0
  const tail = /["']+$/.exec(want)?.[0].length ?? 0
  for (const [l, r] of [[0, tail], [lead, 0], [lead, tail]] as const) {
    const inner = want.slice(l, want.length - r)
    if (inner === want || !/[\p{L}\p{N}]/u.test(inner)) continue
    const start = closest(inner)
    if (start === undefined) continue
    const end = start + inner.length
    // The book prints marks of its own there, only of the other kind.
    if (l && r && isMark(book, start - 1) && isMark(book, end)) return exact(book, start - 1, end + 1)
    return exact(book, start, end, readQuotes(book, start, end).spoken && lead && tail ? 'both' : 'auto')
  }
  return null
}

function exact(book: Book, start: number, end: number, quotes: QuoteChoice = 'auto'): Extract<Match, { kind: 'exact' }> | null {
  const t = trimEnds(book.text, start, end)
  // ’Tis pasted without its mark is still ’Tis.
  if (t && elided(book, t[0])) t[0]--
  return t ? { kind: 'exact', start: t[0], end: t[1], quotes } : null
}

/** Every place where these words stand in the book. Quotation marks and spacing may differ, words may not. */
export const placesOf = (book: Book, start: number, end: number): number[] => find(book, flatBook(book).slice(start, end))

const MOST = 99
const foundCache = new WeakMap<Book, Map<string, number[]>>()

/** Finds whole words only, so "art" is never found inside "heart", nor "can" inside "can't". */
function find(book: Book, want: string): number[] {
  let found = foundCache.get(book)
  if (!found) foundCache.set(book, (found = new Map()))
  let at = found.get(want)
  if (at) return at
  const flat = flatBook(book)
  at = []
  for (let i = flat.indexOf(want); i >= 0 && at.length < MOST; i = flat.indexOf(want, i + 1)) {
    if (!splitsWord(book, i) && !splitsWord(book, i + want.length)) at.push(i)
  }
  // Retype looks up every keystroke, so old answers are let go.
  if (found.size > 500) found.clear()
  found.set(want, at)
  return at
}

const letter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)

/** True when a place falls inside a word: he|art, can|'t, dogs|', well|-known or 1|,000. */
export function splitsWord(book: Book, at: number): boolean {
  const t = flatBook(book)
  const [a, b, c, d] = [t[at - 2], t[at - 1], t[at], t[at + 1]]
  if (letter(b) && letter(c)) return true
  const joins = (x: string | undefined, mark: string | undefined, y: string | undefined) => (/['-]/.test(mark ?? '') && letter(x) && letter(y)) || (/[.,:]/.test(mark ?? '') && /\d/.test(x ?? '') && /\d/.test(y ?? ''))
  if (joins(b, c, d) || joins(a, b, c)) return true
  // The dogs' bowl: this mark closes nothing, so it belongs to the word.
  return c === "'" && letter(b) && !isMark(book, at)
}

/** The mark in front of 'tis and 'em is part of the word. */
const elided = (book: Book, at: number): boolean => flatBook(book)[at - 1] === "'" && letter(book.text[at]) && !letter(book.text[at - 2]) && !isMark(book, at - 1)

function isMark(book: Book, at: number): boolean {
  const p = paraAt(book, at)
  return marksIn(book.paras[p]!.t).some((m) => m.at === at - book.starts[p]!)
}

/** `gap` is true when a space stands before it in its own text. */
interface Token { text: string; key: string; at: number; gap: boolean }

function tokens(t: string, base = 0): Token[] {
  const out: Token[] = []
  for (const m of t.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|\.{3}|--|[^\s\p{L}\p{N}]/gu)) {
    out.push({ text: m[0], key: flatten(m[0]), at: base + m.index, gap: /\s/.test(t[m.index - 1] ?? '') })
  }
  return out
}

function nearest(line: string, book: Book): { score: number; match: Match } | null {
  const flat = flatBook(book)
  const mine = tokens(line)
  const words = mine.filter((t) => /[\p{L}\p{N}]/u.test(t.key)).map((t) => t.key.toLowerCase())
  if (words.length < 3) return null
  const index = wordIndex(book, flat)
  // Every shared word votes for where the line would begin. Common words vote less.
  const votes = new Map<number, number>()
  const known = words.map((w, i) => ({ i, places: index.places.get(w) ?? [] })).filter((w) => w.places.length).sort((a, b) => a.places.length - b.places.length)
  known.forEach(({ i, places }, rank) => {
    const weight = 1 / Math.sqrt(places.length)
    for (const p of places) {
      const slot = (p - i) >> 2
      if (rank >= 3 && !votes.has(slot)) continue
      votes.set(slot, (votes.get(slot) ?? 0) + weight)
      votes.set(slot + 1, (votes.get(slot + 1) ?? 0) + weight)
    }
  })
  const best = [...votes].sort((a, b) => b[1] - a[1]).slice(0, 16)
  let winner: Aligned | null = null
  for (const [slot] of best) {
    const from = Math.max(0, slot * 4 - 10)
    const to = Math.min(index.at.length - 1, slot * 4 + words.length + 14)
    const a = index.at[from]!
    const b = to + 1 < index.at.length ? index.at[to + 1]! : flat.length
    const theirs = tokens(book.text.slice(a, b), a)
    const got = align(mine, theirs, sentencesOf(book, theirs))
    // A place with all of our words wins a near tie: "I resumed my notice." is "I resumed my notice of you.", not "I resumed my task,".
    if (got && (!winner || rank(got) > rank(winner))) winner = got
  }
  if (!winner || winner.score < 0.6) return null
  const range = snapToWords(book.text, winner.start, winner.end)
  if (!range) return null
  const { diff, score, skips } = winner
  const close = (says: string) => ({ score, match: { kind: 'close' as const, start: range[0], end: range[1], diff, says, ...(skips && { skips: book.text.slice(...skips).replace(/\n/g, ' ') }) } })
  // The range was widened to whole words, so the end of a possessive or half of a joined word may be new.
  // A word is always shown. A mark alone is shown only when nothing else differs.
  const [before, after] = [book.text.slice(range[0], winner.start), book.text.slice(winner.end, range[1])]
  const alike = diff.every((d) => d.kind === 'same')
  const add = (text: string, last: boolean) => {
    if (!text || !(alike || /[\p{L}\p{N}]/u.test(text))) return
    const edge = diff.at(last ? -1 : 0)
    if (edge?.kind === 'book') edge.text = last ? edge.text + text : text + edge.text
    else if (last) diff.push({ kind: 'book', text })
    else diff.unshift({ kind: 'book', text })
  }
  add(before, false)
  add(after, true)
  if (skips) return close('Yours passes over a sentence of the book.')
  if (alike && (/^['’]$/.test(after) || (!after && /^['’]$/.test(before)))) return close('An apostrophe is missing.')
  return close(describe(diff))
}

interface WordIndex { places: Map<string, number[]>; at: number[] }
const indexCache = new WeakMap<Book, WordIndex>()
function wordIndex(book: Book, flat: string): WordIndex {
  let ix = indexCache.get(book)
  if (ix) return ix
  ix = { places: new Map(), at: [] }
  for (const m of flat.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu)) {
    const key = m[0].toLowerCase()
    const list = ix.places.get(key)
    if (list) list.push(ix.at.length)
    else ix.places.set(key, [ix.at.length])
    ix.at.push(m.index)
  }
  indexCache.set(book, ix)
  return ix
}

/** The number of the sentence each piece of the book stands in. */
function sentencesOf(book: Book, theirs: Token[]): number[] {
  const starts: number[] = []
  if (theirs.length) for (let p = paraAt(book, theirs[0]!.at); p < book.paras.length && book.starts[p]! <= theirs.at(-1)!.at; p++) for (const [a] of sentencesIn(book.paras[p]!.t)) starts.push(book.starts[p]! + a)
  let n = 0
  return theirs.map((t) => { while (n + 1 < starts.length && starts[n + 1]! <= t.at) n++; return n })
}

const isWord = (t: Token) => /[\p{L}\p{N}]/u.test(t.key)

const rank = (a: Aligned) => a.score + (a.whole ? 0.05 : 0)

/** `whole` is true when every word of ours stands in the book there. */
interface Aligned { score: number; whole: boolean; start: number; end: number; diff: DiffPart[]; skips?: [number, number] }

/** Lines the two up word by word and mark by mark. Outer quotation marks are left out of the count. */
function align(mine: Token[], theirs: Token[], sentence: number[]): Aligned | null {
  const a = trimQuotes(mine)
  const n = a.length
  const m = theirs.length
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const worth = (t: Token) => (isWord(t) ? 3 : 1)
  const same = (x: Token, y: Token) => (x.key === y.key ? worth(x) : x.key.toLowerCase() === y.key.toLowerCase() ? worth(x) - 0.5 : 0)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = same(a[i]!, theirs[j]!)
      dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]! - 0.01, s ? s + dp[i + 1]![j + 1]! : -1)
    }
  }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const s = same(a[i]!, theirs[j]!)
    if (s && Math.abs(dp[i]![j]! - (s + dp[i + 1]![j + 1]!)) < 1e-9) { pairs.push([i, j]); i++; j++ }
    else if (Math.abs(dp[i]![j]! - dp[i + 1]![j]!) < 1e-9) i++
    else j++
  }
  // A sentence at either end that shares only a stray word with ours is not one the author pasted.
  const count = (t: Token[]) => t.filter(isWord).length
  const stray = (last: boolean): boolean => {
    const here = sentence[pairs.at(last ? -1 : 0)![1]]!
    const [inside, others] = [pairs.filter(([, y]) => sentence[y] === here), pairs.filter(([, y]) => sentence[y] !== here)]
    if (!others.length) return false
    const ours = count(last ? a.slice(others.at(-1)![0] + 1) : a.slice(0, others[0]![0]))
    const book = count(theirs.filter((_, y) => sentence[y] === here && (last ? y <= inside.at(-1)![1] : y >= inside[0]![1])))
    if (count(inside.map(([x]) => a[x]!)) * 2 > Math.max(ours, book)) return false
    pairs.splice(0, pairs.length, ...others)
    return true
  }
  // The author's own full stop is not the one further on in the book: "the dog alone." is not "the dog alone," growled Mr.
  // It only counts when the book has no other mark in between and at most two words more, as in "the dog alone now."
  const astray = (last: boolean): boolean => {
    if (pairs.length < 2) return false
    const [edge, next] = last ? [pairs.at(-1)!, pairs.at(-2)!] : [pairs[0]!, pairs[1]!]
    if (isWord(a[edge[0]]!)) return false
    const between = theirs.slice(Math.min(edge[1], next[1]) + 1, Math.max(edge[1], next[1]))
    if (!count(between) || (between.every(isWord) && between.length <= 2)) return false
    if (last) pairs.pop()
    else pairs.shift()
    return true
  }
  while (pairs.length && (astray(true) || astray(false) || stray(true) || stray(false)));
  if (!pairs.length) return null
  const lo = pairs[0]![1]
  const hi = pairs.at(-1)![1]
  const got = pairs.reduce((s, [x, y]) => s + same(a[x]!, theirs[y]!), 0)
  const all = Math.max(a.reduce((s, t) => s + worth(t), 0), theirs.slice(lo, hi + 1).reduce((s, t) => s + worth(t), 0))
  // Words of ours before the first match, or after the last, are changed words, so the book range grows to cover them.
  // It stops at the end of the sentence: the author did not paste the next one.
  const lead = pairs[0]![0]
  const trail = n - 1 - pairs.at(-1)![0]
  let from = lo
  let to = hi
  // A mark of ours never stands for a word of the book.
  let before = count(a.slice(0, lead))
  let after = count(a.slice(n - trail))
  const fits = (t: Token, left: number) => !isWord(t) || left > 0
  while (from > 0 && from > lo - lead && sentence[from - 1] === sentence[lo] && fits(theirs[from - 1]!, before)) if (isWord(theirs[--from]!)) before--
  while (to < m - 1 && to < hi + trail && sentence[to + 1] === sentence[hi] && fits(theirs[to + 1]!, after)) if (isWord(theirs[++to]!)) after--
  let skips: [number, number] | undefined
  pairs.slice(1).forEach(([x, y], n) => {
    const [px, py] = pairs[n]!
    const whole = count(a.slice(px + 1, x)) ? [] : theirs.slice(py + 1, y).filter((_, k) => sentence[py + 1 + k] !== sentence[py] && sentence[py + 1 + k] !== sentence[y])
    if (count(whole)) skips ??= [whole[0]!.at, whole.at(-1)!.at + whole.at(-1)!.text.length]
  })
  const diff: DiffPart[] = []
  const put = (kind: DiffPart['kind'], t: Token) => {
    const last = diff.at(-1)
    const text = (last && t.gap ? ' ' : '') + t.text
    if (last?.kind === kind) last.text += text
    else diff.push({ kind, text })
  }
  let x = 0
  let y = from
  for (const [px, py] of [...pairs, [n, to + 1] as [number, number]]) {
    while (x < px) put('yours', a[x++]!)
    while (y < py) put('book', theirs[y++]!)
    if (px < n) {
      if (a[px]!.key === theirs[py]!.key) put('same', theirs[py]!)
      else { put('yours', a[px]!); put('book', theirs[py]!) }
      x = px + 1
      y = py + 1
    }
  }
  return { score: got / all, whole: pairs.filter(([x]) => isWord(a[x]!)).length === count(a), start: theirs[from]!.at, end: theirs[to]!.at + theirs[to]!.text.length, diff, skips }
}

function trimQuotes(t: Token[]): Token[] {
  let a = 0
  let b = t.length
  while (a < b && /^["']$/.test(t[a]!.key)) a++
  while (b > a && /^["']$/.test(t[b - 1]!.key)) b--
  return t.slice(a, b)
}

const MARK_NAMES: Record<string, string> = {
  ',': 'comma', ';': 'semicolon', ':': 'colon', '.': 'full stop', '!': 'exclamation mark', '?': 'question mark',
  '—': 'long dash', '–': 'dash', '-': 'hyphen', '--': 'double hyphen', '…': 'ellipsis', '...': 'three dots',
  '"': 'quotation mark', "'": 'quotation mark',
}

function describe(diff: DiffPart[]): string {
  // One place is all that stands between two stretches that agree. A word of ours and the book's word for it count once.
  const places: DiffPart[][] = []
  diff.forEach((d, n) => {
    if (d.kind === 'same') return
    if (n && diff[n - 1]!.kind !== 'same') places.at(-1)!.push(d)
    else places.push([d])
  })
  if (places.length !== 1) return `${places.length} places differ.`
  const say = (kind: DiffPart['kind']) => places[0]!.filter((d) => d.kind === kind).map((d) => d.text.trim()).join(' ')
  const [yours, book] = [say('yours'), say('book')]
  if (yours && book) return `The book has “${book}”, not “${yours}”.`
  const name = MARK_NAMES[flatten(yours || book)]
  if (name) return `${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name} is ${book ? 'missing' : 'extra'}.`
  return book ? `“${book}” is missing.` : `“${yours}” is not in the book.`
}
