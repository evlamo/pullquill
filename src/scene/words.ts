import type { Shown } from '../text/shown.ts'
import { bare, groupsIn, holdsNext, isClause, isName, isPause, isPreposition, isShort, isSubject, opensClause, SEAM, WHOLE } from './grammar.ts'
import type { CardSpec, Step, Tok } from './types.ts'

/** Longer than any real word: a scream, or a web address. It would shrink the whole card, so it may go on in the next row. */
const ENDLESS = 30
const inParts = (t: string): string[] => {
  if (t.length <= ENDLESS) return [t]
  const chars = [...t]
  const size = Math.ceil(chars.length / Math.ceil(chars.length / 20))
  return Array.from({ length: Math.ceil(chars.length / size) }, (_, n) => chars.slice(n * size, (n + 1) * size).join(''))
}

/** Splits shown text into words. A long word may also break after a hyphen or long dash it already has. */
export function tokenize(text: string, italics: [number, number][] = []): Tok[] {
  const out: Tok[] = []
  let at = 0
  for (const word of text.split(' ')) {
    let from = at
    let space = out.length > 0
    for (const part of word.match(/[^—–-]*[—–-]+(?:[”’"'»)]+)?|[^—–-]+/g)?.flatMap(inParts) ?? []) {
      // A closing mark or a lone dash stays with what came before it.
      out.push({ text: part, segs: segments(part, from, italics), space })
      space = false
      from += part.length
    }
    at += word.length + 1
  }
  return out
}

function segments(text: string, from: number, italics: [number, number][]): { t: string; i: boolean }[] {
  const out: { t: string; i: boolean }[] = []
  for (let k = 0; k < text.length; k++) {
    const i = italics.some(([a, b]) => from + k >= a && from + k < b)
    const last = out.at(-1)
    if (last && last.i === i) last.t += text[k]
    else out.push({ t: text[k]!, i })
  }
  return out
}

export const joinToks = (toks: Tok[]): string => toks.map((t, n) => (t.space && n ? ' ' : '') + t.text).join('')

export const countToks = (toks: Tok[]): number => toks.filter((t, n) => (n === 0 || t.space) && /[\p{L}\p{N}]/u.test(t.text)).length

/** A sentence or clause ends here. */
const ENDS = 0.12
/** A comma, a dash or a quotation mark: a pause, but not always the end of a clause. */
const PAUSES = 0.3
/** No mark, but a clause begins: before "and", "who" or "because". */
const CLAUSES = 0.8
/** Before "to", "in" or "of". Fine between two rows, but a card that stops there leaves the phrase hanging. */
const PHRASES = 0.9
const NEVER = 2.4

/**
 * How natural it is to stop between two words. 0 is best. `next` is the word after them, which settles whether
 * "as", "so" or "for" begins a clause. The rules are those for setting subtitles: stop after a mark, or else before
 * a conjunction or a preposition, and never part a name, or a small word from the one it belongs to.
 */
export function stopCost(before: Tok, after: Tok, next?: Tok): number {
  if (!after.space) return isPause(before.text) ? PAUSES : 9
  const t = before.text.replace(/[”’"'»)]+$/, '')
  if (isName(before, after)) return 3
  if (isShort(t)) return NEVER
  // “Get up!” he shouted: the speech ends here, but the sentence goes on.
  if (t !== before.text && /[,.!?…—]$/.test(t) && /^\p{Ll}/u.test(after.text)) return 0.7
  if (/[.!?…]$/.test(t)) return 0
  if (/,$/.test(t)) return 0.25
  if (isPause(t)) return ENDS
  if (/[”"»]$/.test(before.text) || /^[“"«„]/.test(after.text)) return 0.2
  const [a, b] = [bare(before), bare(after)]
  const clause = opensClause(b, next && bare(next))
  const phrase = isPreposition(b)
  // "Someone to live for." and "not yet," end on the small word, so it belongs to what came before.
  if ((clause || phrase || isSubject(b)) && /[^\p{L}\p{N}]$/u.test(after.text)) return NEVER
  // "What he had come for when": a preposition left at the end holds nothing.
  if (isPreposition(a) && isClause(b) && !/^(?:that|which|who|whom|whose|what)$/i.test(b)) return CLAUSES
  if (holdsNext(a)) return NEVER
  return clause ? CLAUSES : phrase ? PHRASES : isSubject(b) ? 1 : 1.5
}

/** The same at a place in a line, where a group of words that is one thing is known too. */
export function stopAt(toks: Tok[], k: number): number {
  const held = groupsIn(toks).held[k]
  return held === WHOLE ? 9 : held === SEAM ? 5 : stopCost(toks[k - 1]!, toks[k]!, toks[k + 1])
}

/** Picks where cards end. Breaks are positions in the token list where a new card begins. `more` adds to the cost of one card. */
export function naturalBreaks(toks: Tok[], aim: number, most: number, forced: number[] = [], more?: (start: number, end: number, words: number) => number): number[] {
  const n = toks.length
  if (n < 2) return []
  const hard = new Set(forced)
  const best = new Float64Array(n + 1).fill(Infinity)
  const from = new Int32Array(n + 1)
  best[0] = 0
  for (let end = 1; end <= n; end++) {
    const stop = end === n || hard.has(end) ? 0 : stopAt(toks, end)
    for (let start = end - 1; start >= 0; start--) {
      if (best[start] === Infinity) continue
      const words = countToks(toks.slice(start, end))
      if (words > most && end - start > 1) break
      const chars = toks.slice(start, end).reduce((s, t) => s + t.text.length + 1, 0)
      const off = (words - aim) / aim
      let cost = best[start]! + off * off * (words < aim ? 1.6 : 1) + stop + 0.12
      // Never leave one short word alone on a card.
      if (words <= 1 && chars < 10 && n > 1) cost += 6
      else if (words <= 2 && n > 4) cost += 0.8
      if (more) cost += more(start, end, words)
      if (cost < best[end]!) {
        best[end] = cost
        from[end] = start
      }
      if (hard.has(start)) break
    }
  }
  const out: number[] = []
  for (let e = from[n]!; e > 0; e = from[e]!) out.unshift(e)
  return out
}

/** The most words one slide holds when the line gives no place to stop. */
const FULL_SLIDE = 45
/** The same for one card of a video. */
const FULL_CARD = 24

/** Slides end where the sentence does. A comma will do when both sides are well filled, and no phrase is ever cut in two unless it can't fit. */
export function slideStops(toks: Tok[], aim: number, forced: number[] = []): number[] {
  const all = countToks(toks)
  const at = (k: number) => (k === 0 || k === toks.length || forced.includes(k) ? 0 : stopAt(toks, k))
  return naturalBreaks(toks, aim, FULL_SLIDE, forced, (start, end, words) => {
    const worst = Math.max(at(start), at(end))
    return worst > PAUSES ? 20 : worst > ENDS && words * 3 < all ? 6 : 0
  })
}

/** Cards of a video end at a mark, or else where a clause begins. A longer card is better than half a phrase, so a phrase is cut only when it can't fit. */
export const cardStops = (toks: Tok[], aim: number, forced: number[] = [], most = FULL_CARD): number[] =>
  naturalBreaks(toks, Math.max(1, aim), most, forced, (_, end) => (end < toks.length && !forced.includes(end) && stopAt(toks, end) > CLAUSES ? 6 : 0))

/** The most words of one speaker on a card or a slide. More would not fit in letters of the size a conversation has. */
const FULL_TURN = 14

/** What one person says is cut like a video, on slides too, so that each part can be set large. */
export function turnBreaks(toks: Tok[]): number[] {
  const words = countToks(toks)
  return cardStops(toks, Math.min(12, words / Math.ceil(words / FULL_TURN)), [], FULL_TURN)
}

export function videoBreaks(shown: Shown, toks: Tok[]): number[] {
  const words = countToks(toks)
  return cardStops(toks, words <= 9 ? words : words < 34 ? 9 : 11, paragraphBreaks(shown, toks))
}

/** Fewer, fuller slides. Never more than nine, so the last can be the cover. */
export function slideBreaks(shown: Shown, toks: Tok[]): number[] {
  const words = countToks(toks)
  // A few words belong together, unless they already stop in the middle.
  if (words < 8 && !toks.some((_, k) => k > 0 && stopAt(toks, k) <= ENDS && countToks(toks.slice(0, k)) > 1 && countToks(toks.slice(k)) > 1)) return paragraphBreaks(shown, toks)
  const slides = Math.min(9, Math.max(2, Math.round(words / 15)))
  const breaks = slideStops(toks, Math.max(1, words / slides), paragraphBreaks(shown, toks))
  while (breaks.length > 8) {
    // Join the two shortest neighbours until it fits.
    const edges = [0, ...breaks, toks.length]
    let at = 1
    for (let k = 1; k < edges.length - 1; k++) if (edges[k + 1]! - edges[k - 1]! < edges[at + 1]! - edges[at - 1]!) at = k
    breaks.splice(at - 1, 1)
  }
  return breaks
}

/** Where a new paragraph starts, as token positions. */
export function paragraphBreaks(shown: Shown, toks: Tok[]): number[] {
  if (!shown.paragraphs.length) return []
  const out: number[] = []
  let at = 0
  toks.forEach((t, n) => {
    if (t.space && n) at++
    if (shown.paragraphs.includes(at)) out.push(n)
    at += t.text.length
  })
  return out
}

/** Splits at breaks. Unknown or repeated positions are ignored, so a stale list can never lose a word. */
export function splitAt(toks: Tok[], breaks: number[]): Tok[][] {
  const cuts = [...new Set(breaks)].filter((b) => Number.isInteger(b) && b > 0 && b < toks.length).sort((a, b) => a - b)
  return [0, ...cuts].map((b, k) => toks.slice(b, cuts[k] ?? toks.length))
}

/** Groups of words that arrive together. */
export function phrases(toks: Tok[]): number[] {
  const n = toks.length
  if (n <= 3) return [0]
  return [0, ...naturalBreaks(toks, 3.4, 6)]
}

/* Reading time. These figures are ours: 1 second plus 0.32 a word, at least 2.4. */
export const PACE = [1.25, 1, 0.8] as const
export const END_CARD_MS = 2500
const SHELF_MS = 3600
export const TOO_LONG_MS = 60_000
export const LONG_MS = 25_000

/** How long a card of any kind stays up. */
export const specMs = (spec: CardSpec, pace: Step): number =>
  spec.kind === 'words' ? cardMs(countToks(spec.toks), pace) : spec.kind === 'cover' ? cardMs(spec.title.split(' ').length, pace) : spec.kind === 'end' ? END_CARD_MS : SHELF_MS

export function cardMs(words: number, pace: Step): number {
  return Math.round(Math.max(2400, 1000 + 320 * words) * PACE[pace])
}
