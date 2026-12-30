import type { Block, FontUse, Measure, Rect, Row, Run, Tok } from './types.ts'
import { bare, FEW_SENTENCES, finishesVerb, groupsIn, holdsNext, isName, isPause, isSubject, jointsIn, leadsOn, opensClause, WHOLE } from './grammar.ts'
import { numbersIn } from './numbers.ts'
import { countToks, stopAt } from './words.ts'

export interface Setting {
  /** The face for a word. */
  font(tok: Tok, italic: boolean): FontUse
  /** False when the face has no italic, so italics are underlined. */
  hasItalic(tok: Tok): boolean
  /** True when stressed words begin a row of their own where they can. */
  keyRows?: boolean
  /** Below this size only what would not fit otherwise. */
  min: number
  /** Good rows are never paid for with letters smaller than this. Under it only what does not fit. */
  floor?: number
  max: number
  lineHeight: number
  align: 'left' | 'center' | 'right'
  /** Where the block sits in its box: 0 top, 0.5 middle, 1 bottom. */
  anchor: number
  /** Height of the picture, when the app chose the place itself. The words then leave the middle only as far as half the picture stays filled. */
  within?: number
  measure: Measure
}

const OPENING = /^[“‘"'«„]+/
const CLOSING = /[”’"'»]+$/
/** Extra space above a row that starts a new item, as a part of the size. */
const ROW_GAP = 0.45

type Rows = [number, number][]
interface Fit { size: number; rows: Rows; flaws: number }

/** One card of a piece: its words, and the room they have. */
export interface Card {
  toks: Tok[]
  box: Rect
  set: Setting
  /** What one person says in a conversation. There a word may have a row of its own: "I’m always / armed. / You’re / never early." */
  turn?: boolean
}

/** Before anything is mended, no card of a piece is this much larger than the smallest, so they look like one piece. */
const SPREAD = 1.2
/** To mend its rows a card may get this small beside the largest one, and no smaller. */
const EVEN = 0.8
/**
 * What smaller letters cost against the flaws in the rows: for the whole piece, and for one card beside the others.
 * The cost grows with the square, so a little smaller is cheap and a third smaller is worth only a bad flaw.
 */
const SMALLER = 12
const JUMPS = 40
/** No flaw at all is worth letters smaller than this part of what fits. */
const LEAST = 0.42

/**
 * Sets the cards of one piece together. Each is as large as its box allows, with balanced rows and opening marks
 * hung to the left of them, still inside the box. A smaller size often mends a bad row, so it is weighed against
 * the size of the other cards: letters that jump from card to card look worse than a loose row. `step` is the
 * author's choice of lettering, as a part of the best size. Someone who asks for large letters gets them, even at
 * the cost of a loose row.
 */
export function setCards(cards: Card[], step = 1): Block[] {
  // A series in order has covers and no words.
  if (!cards.length) return []
  const [grow, shrink] = [Math.max(step, 1), Math.min(step, 1)]
  const fits = fitTogether(cards, grow)
  return fits.map((fit, n) => place(cards[n]!, { ...fit, size: Math.max(fit.size * shrink, Math.min(fit.size, cards[n]!.set.min)) }))
}

function fitTogether(cards: Card[], grow: number): Fit[] {
  const smaller = grow > 1 ? SMALLER * 3 : SMALLER
  const full = cards.map((c) => largest(c, c.set.max * grow))
  const cap = Math.min(...full.map((f) => f.size)) * SPREAD
  // What one card can't reach does not hold another under its floor.
  const tops = full.map((f, n) => {
    const most = Math.max(cap, cards[n]!.set.floor ?? 0)
    return f.size <= most ? f : (tryFit(cards[n]!, most) ?? { ...f, size: most })
  })
  const seen = cards.map(() => new Map<number, Fit | null>())
  const at = (n: number, size: number): Fit | null => {
    const top = tops[n]!
    if (size === top.size) return top
    // One thin row in an empty picture is no better than a loose end.
    if (!seen[n]!.has(size)) seen[n]!.set(size, tryFit(cards[n]!, size, top.rows.length > 1 && top.flaws < (cards[n]!.turn ? LONE : STRAY) ? 2 : 1))
    return seen[n]!.get(size)!
  }

  /** The largest size at which no word and no number is cut in two, or the largest of all if there is none. */
  const uncut = (n: number): number => {
    for (let size = tops[n]!.size; size >= cards[n]!.set.min; size -= 2) if ((at(n, size)?.flaws ?? CUT) < CUT) return size
    return tops[n]!.size
  }
  // The floor comes before the rows: above it flaws are weighed against size, and under it only a word or a number cut in two counts.
  const floors = cards.map((c, n) => (c.set.floor ? Math.min(c.set.floor, uncut(n)) : 0))

  /** The best way to set one card when the largest one has this size. */
  const pick = (n: number, most: number): { fit: Fit; cost: number } | null => {
    const from = Math.min(most, tops[n]!.size)
    let best: { fit: Fit; cost: number } | null = null
    for (let size = from; size >= Math.min(from, Math.max(most * EVEN, cards[n]!.set.min)); size -= 2) {
      if (size < floors[n]! && best && best.fit.flaws < CUT) break
      const loss = JUMPS * Math.log(from / size) ** 2
      if (best && loss >= best.cost) break
      const fit = at(n, size)
      if (fit && (!best || fit.flaws + loss < best.cost)) best = { fit, cost: fit.flaws + loss }
    }
    return best
  }

  let best = { fits: tops, cost: Infinity }
  const first = Math.max(...tops.map((t) => t.size))
  // A number that is whole only in smaller letters brings the others down with it, or they would jump.
  const floor = Math.min(Math.max(...floors), Math.min(...floors) / EVEN)
  const least = Math.min(first, Math.max(first * LEAST, ...cards.map((c) => c.set.min), floor))
  for (let most = first; most >= least; most -= 2) {
    const loss = smaller * Math.log(first / most) ** 2
    if (loss >= best.cost) break
    const picks = cards.map((_, n) => pick(n, most))
    const cost = picks.reduce((sum, p) => sum + (p?.cost ?? Infinity), loss)
    if (cost < best.cost) best = { fits: picks.map((p) => p!.fit), cost }
  }
  return best.fits
}

/** The largest size that fits, whatever the rows look like. */
function largest(c: Card, max: number): Fit {
  const most = tryFit(c, max)
  if (most) return most
  let lo = Math.min(c.set.min, max)
  let hi = max
  let fit = tryFit(c, lo)
  // One very long word, or a very full card. Smaller is better than cut off.
  while (!fit && lo > 18) fit = tryFit(c, (hi = lo -= 2))
  if (!fit) return { size: lo, rows: breakRows(c, lo)[0]?.rows ?? [[0, c.toks.length]], flaws: 0 }
  while (hi - lo > 1) {
    const mid = Math.round((lo + hi) / 2)
    const f = tryFit(c, mid)
    if (f) { fit = f; lo = mid } else hi = mid
  }
  return fit
}

const lettersIn = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '').length
const isShort = (text: string) => lettersIn(text) < 6

/** What a stray word counts, a word cut in two, a sentence that begins in the wrong place, and a row that runs past a comma. The lesser flaws count 5 at most. */
const STRAY = 1000
/** In a conversation a short word with a row of its own is a small flaw, and a longer one is none. A word that waits for the next one, such as "and" or "on", is still a bad one. */
const LONE = 2
const WAITS = 3.5
const CUT = 100
const MIXED = 8
const TRIPS = 6
/** A long date in two rows, "the twenty-first / of June". It is worth letters about a fifth smaller to have it in one, and no more. */
const PARTED = 0.6
/**
 * A row of one or two short words beside one more than twice as wide, so a line looks chopped. It is worth letters
 * about a third smaller, no more, and less than any phrase cut in two.
 */
const THIN = 2.5

/** How the words of a card hang together, worked out once. A list of tropes or a conversation is one card with several items. */
interface Sense {
  /** 3 at the ends of an item, 2 where a sentence begins, 1 at an edge of something said. */
  edge: number[]
  /** Whether each sentence of the item a word is in gets rows of its own. */
  few: boolean[]
  tags: [number, number][]
}
const senses = new WeakMap<Tok[], Sense>()
function senseOf(toks: Tok[]): Sense {
  let s = senses.get(toks)
  if (s) return s
  const { at, tags } = jointsIn(toks)
  const edge = [...at.map((v, k) => (k === 0 || toks[k]!.row ? 3 : v)), 3]
  const few: boolean[] = []
  for (let a = 0; a < toks.length; ) {
    const b = edge.indexOf(3, a + 1)
    const all = countToks(toks.slice(a, b)) <= FEW_SENTENCES
    while (a < b) few[a++] = all
  }
  senses.set(toks, (s = { edge, few, tags }))
  return s
}

/** A trope of one word has nothing to sit beside. And in a line of a few sentences “Mine,” may have its own row, with "he growled" on the next. */
function standsAlone(toks: Tok[], a: number, b: number): boolean {
  const { edge, few } = senseOf(toks)
  return (edge[a] === 3 && edge[b] === 3) || (few[a]! && edge[a]! > 0 && edge[b]! > 0)
}

/** Rows a reader would stumble over: one short word by itself, or an end just after the first short word of what somebody says. */
function isFlaw(toks: Tok[], a: number, b: number): boolean {
  const last = toks[b - 1]!.text
  if (!isShort(last)) return false
  if (b - a === 1 && !standsAlone(toks, a, b)) return true
  return senseOf(toks).edge[b] !== 3 && OPENING.test(last) && !/[.!?…”’"'»]$/.test(last)
}

/** How loose the end of a row is, when it ends inside "mother-in-law" or "half past nine", on "the" or "of", or between "he" and "said". "Inquired / Mr. Rochester" is long enough for two rows. */
function loose(toks: Tok[], b: number): number {
  const { edge, tags } = senseOf(toks)
  if (edge[b] === 3) return 0
  const { held, after } = groupsIn(toks)
  if (held[b]) return held[b] === WHOLE ? CUT * 2 : PARTED
  if (after[b] === 'complete') return 0
  if (!toks[b]!.space) return 0
  const parted = tags.some(([from, to]) => b > from && b < to && !toks.slice(from, to - 1).some((t, k) => isName(t, toks[from + k + 1]!)))
  if (parted) return 5
  // "Forty five / priests" is as bad as "five / priests", whatever its last word is.
  if (after[b]) return leadsOn('two', toks[b]!.text)
  return leadsOn(toks[b - 1]!.text, toks[b]!.text, b > 1 ? bare(toks[b - 2]!) : '')
}

/** How uneven a row is that holds one word of six to eight letters, or that parts a first name from a last. As the last row such a word does less harm. */
function uneven(toks: Tok[], a: number, b: number): number {
  if (senseOf(toks).edge[b] !== 3 && isName(toks[b - 1]!, toks[b]!)) return 4
  const long = lettersIn(toks[b - 1]!.text)
  return b - a === 1 && long >= 6 && long <= 8 && !standsAlone(toks, a, b) ? (b === toks.length ? 2 : 4) : 0
}

/**
 * How badly a row mixes two sentences. In a line of a few sentences each one begins a row, and so does what comes
 * after a speech that began higher up. In a longer line no row ends on the first word or two of a sentence.
 */
function mixes(toks: Tok[], a: number, b: number): number {
  const { edge, few } = senseOf(toks)
  let n = 0
  for (let k = a + 1; k < b; k++) {
    if (!edge[k]) continue
    if (edge[k] === 2) n += few[k] || (!edge[b] && countToks(toks.slice(k, b)) <= 2) ? MIXED : 0
    else if (few[k] && !(edge.slice(a, k).some(Boolean) && edge.slice(k + 1, b + 1).some(Boolean))) n++
  }
  return n
}

/**
 * How badly a row runs past a comma, to stop a word or two later: "back, it can / come". Three words are a little
 * better, and more are better still. It matters most in a short line. No harm is done where the next pause comes as
 * soon, as in a list, or after "he said".
 */
function trips(toks: Tok[], a: number, b: number): number {
  const { edge, few, tags } = senseOf(toks)
  if (edge[b] || isPause(toks[b - 1]!.text)) return 0
  let k = b - 1
  while (k > a && !isPause(toks[k - 1]!.text)) k--
  if (k <= a || tags.some(([from, to]) => from === k && to === b)) return 0
  const word = bare(toks[k]!)
  if (/^(?:and|or)$/i.test(bare(toks[b]!)) && !/^(?:you|it)$/i.test(word) && !isSubject(word) && !opensClause(word)) return 0
  const words = countToks(toks.slice(k, b))
  return few[a] ? (words <= 2 ? TRIPS : words === 3 ? 3 : 0.5) : words <= 2 ? 2 : 0
}

/**
 * How badly a row begins with the end of what stood above: "leave / her, every" or "stay / shut because". It is the
 * same fault as running past a comma, on the other side of the break.
 */
function trails(toks: Tok[], a: number, b: number): number {
  const { edge, few } = senseOf(toks)
  if (edge[a] || isPause(toks[a - 1]!.text)) return 0
  for (let k = a + 1; k < b && countToks(toks.slice(a, k)) <= 2; k++) {
    if (edge[k] || isPause(toks[k - 1]!.text)) return few[a] ? 4 : 1.6
    // Before "because" or "and" only one word counts, for there two may well be a phrase.
    if (k === a + 1 && opensClause(bare(toks[k]!), toks[k + 1] && bare(toks[k + 1]!)) && !opensClause(bare(toks[a]!))) return few[a] ? 1.5 : 0.8
  }
  return finishesVerb(bare(toks[a]!)) ? 0.6 : 0
}

/** A row that ends on "I", "and" or "because" is not wrong, but the next word is better company. */
function leans(toks: Tok[], b: number): number {
  if (senseOf(toks).edge[b] === 3) return 0
  const { text } = toks[b - 1]!
  return isSubject(text) || opensClause(text, bare(toks[b]!)) ? 0.6 : 0
}

/** All that is wrong with a row. A stray word is worse than any number of loose ends, except in a conversation. */
const wrongs = ({ toks, turn }: Card, a: number, b: number): number => (!isFlaw(toks, a, b) ? 0 : !turn ? STRAY : b < toks.length && holdsNext(bare(toks[b - 1]!)) && !isPause(toks[b - 1]!.text) ? WAITS : LONE) + (turn && b - a === 1 ? 0 : uneven(toks, a, b)) + loose(toks, b) + mixes(toks, a, b) + trips(toks, a, b) + trails(toks, a, b) + leans(toks, b)

/** Whether a row is one or two short words that could as well stand with others. What is said whole in two words is no such row, and neither is a turn. */
const isThin = ({ toks, turn }: Card, a: number, b: number): boolean => !turn && countToks(toks.slice(a, b)) <= 2 && toks.slice(a, b).every((t) => isShort(t.text)) && !standsAlone(toks, a, b)
/** How badly two rows, one under the other, differ in width. */
const chops = (c: Card, [a, b, w]: [number, number, number], [from, to, v]: [number, number, number]): number => (from === b && !c.toks[b]!.row && ((w * 2 < v && isThin(c, a, b)) || (v * 2 < w && isThin(c, from, to))) ? THIN : 0)

/** Rows of one or two short words beside one more than twice as wide, when the two together, with the space between them, would fit in a row of this width. */
export function thinRows(toks: Tok[], rows: [number, number, number][], width: number, turn = false): number {
  const c = { toks, turn } as Card
  return rows.slice(1).filter((r, k) => chops(c, rows[k]!, r) && rows[k]![2] + r[2] < width * 0.97).length
}

const count = (rows: Rows, test: (a: number, b: number) => boolean) => rows.filter(([a, b]) => test(a, b)).length
export const rowFlaws = (toks: Tok[], rows: Rows): number => count(rows, (a, b) => isFlaw(toks, a, b))
export const unevenRows = (toks: Tok[], rows: Rows): number => count(rows, (a, b) => uneven(toks, a, b) > 0)
export const looseRows = (toks: Tok[], rows: Rows): number => count(rows, (_, b) => loose(toks, b) > 2)
export const trippedRows = (toks: Tok[], rows: Rows): number => count(rows, (a, b) => trips(toks, a, b) >= TRIPS)
export const cutRows = (toks: Tok[], rows: Rows): number => count(rows, (_, b) => loose(toks, b) >= CUT)
export const mixedRows = (toks: Tok[], rows: Rows): number => rows.reduce((n, [a, b]) => n + mixes(toks, a, b), 0)

/** The fewest flaws that fit at this size, then the fewest rows. `from` is the least number of rows. */
function tryFit(c: Card, size: number, from = 1): Fit | null {
  let best: Fit | null = null
  for (const { rows, flaws } of breakRows(c, size)) {
    if (rows.length >= from && heightOf(c.toks, rows, c.set, size) <= c.box.h && (!best || flaws < best.flaws)) best = { size, rows, flaws }
  }
  return best
}

/** An opening mark hangs left of the row, so the letters below it line up. */
function hangOf(tok: Tok, s: Setting, size: number): number {
  const open = OPENING.exec(tok.text)?.[0]
  return open ? s.measure(open, s.font(tok, tok.segs[0]!.i), size) : 0
}

/** Width kept free on the left for marks that may hang there. */
const room = (toks: Tok[], s: Setting, size: number): number => (s.align === 'left' ? Math.max(...toks.map((t) => hangOf(t, s, size))) : 0)

function heightOf(toks: Tok[], rows: Rows, s: Setting, size: number): number {
  const gaps = rows.filter(([a], n) => n > 0 && toks[a]!.row).length
  return rows.length * size * s.lineHeight + gaps * size * ROW_GAP
}

function widths(toks: Tok[], s: Setting, size: number): { w: number[]; space: number } {
  return {
    w: toks.map((t) => t.segs.reduce((sum, g) => sum + s.measure(g.t, s.font(t, g.i), size), 0)),
    space: s.measure(' ', s.font(toks[0]!, false), size),
  }
}

/** How many rows more than needed a line may take, when that saves it from a stray word. */
const SPARE = 2

/** Balanced rows: as few as possible, and with up to two more. Empty if a word is too wide. */
function breakRows(card: Card, size: number): { rows: Rows; flaws: number }[] {
  const { toks, box, set: s } = card
  const width = box.w - room(toks, s, size)
  const { w, space } = widths(toks, s, size)
  if (w.some((x) => x > width)) return []
  const n = toks.length
  const upTo = new Float64Array(n + 1)
  toks.forEach((t, k) => { upTo[k + 1] = upTo[k]! + w[k]! + (t.space ? space : 0) })
  const rowWidth = (a: number, b: number) => upTo[b]! - upTo[a]! - (toks[a]!.space ? space : 0)
  const count = new Int32Array(n + 1).fill(1 << 28)
  count[0] = 0
  for (let b = 1; b <= n; b++) {
    for (let a = b - 1; a >= 0; a--) {
      if (rowWidth(a, b) > width) break
      count[b] = Math.min(count[b]!, count[a]! + 1)
      if (toks[a]!.row) break
    }
  }
  const least = count[n]!
  const { edge, few } = senseOf(toks)
  const most = Math.min(n, Math.max(least + SPARE, edge.filter((e, k) => k < n && (e === 3 || (e === 2 && few[k]))).length))
  // How many rows the words from each place on need, so a way that can't end in time is left early.
  const rest = new Int32Array(n + 1).fill(1 << 28)
  rest[n] = 0
  for (let a = n - 1; a >= 0; a--) {
    for (let b = a + 1; b <= n && rowWidth(a, b) <= width; b++) {
      rest[a] = Math.min(rest[a]!, rest[b]! + 1)
      if (b < n && toks[b]!.row) break
    }
  }
  /** One row, and what it costs by itself. */
  interface One { a: number; b: number; w: number; cost: number; flaws: number }
  const ones: One[][] = Array.from({ length: n + 1 }, () => [])
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b <= n; b++) {
      const w = rowWidth(a, b)
      if (w > width) break
      const slack = (width - w) / width
      const flaws = wrongs(card, a, b)
      let cost = slack * slack * slack * 4 + slack * slack + flaws * 2.5
      if (b < n && !toks[b]!.row) cost += Math.min(stopAt(toks, b), 2.4) * 0.2
      // Another face or color starts its own row when it can, so it rarely changes in the middle of one.
      if (s.keyRows && toks[b - 1]!.key && !toks[a]!.key) cost += 0.7
      ones[a]!.push({ a, b, w, cost, flaws })
      if (b < n && toks[b]!.row) break
    }
  }
  /** The best way to set the first words in so many rows, for each last row there may be: the one below it is judged beside it. */
  interface Way { row: One; cost: number; flaws: number; up?: Way }
  let ways: Way[][] = [[], ...ones.slice(1).map(() => [])]
  const out: { rows: Rows; flaws: number }[] = []
  for (let r = 1; r <= most; r++) {
    const next: Way[][] = Array.from({ length: n + 1 }, () => [])
    for (let a = 0; a < n; a++) {
      if (r === 1 ? a > 0 : !ways[a]!.length) continue
      for (const row of ones[a]!) {
        if (r + rest[row.b]! > most) continue
        let best: Way | undefined = r === 1 ? { row, cost: row.cost, flaws: row.flaws } : undefined
        for (const up of ways[a]!) {
          const chop = chops(card, [up.row.a, a, up.row.w], [a, row.b, row.w])
          const cost = up.cost + row.cost + chop * 2.5
          if (!best || cost < best.cost) best = { row, cost, flaws: up.flaws + row.flaws + chop, up }
        }
        next[row.b]!.push(best!)
      }
    }
    ways = next
    const [first, ...others] = ways[n]!
    if (!first) continue
    const best = others.reduce((x, y) => (y.cost < x.cost ? y : x), first)
    const rows: Rows = []
    for (let w: Way | undefined = best; w; w = w.up) rows.unshift([w.row.a, w.row.b])
    out.push({ rows, flaws: best.flaws })
  }
  return out
}

/**
 * A title, a name or small print, set as large as its room allows and never cut. It stays on one row
 * when that row is still a good size. Otherwise it breaks into even rows, with no short word alone. It takes more than `rows` only
 * where it would be smaller than `min` without them.
 */
export function setTitle(text: string | string[], measure: (text: string, size: number) => number, room: { w: number; h: number }, o: { max: number; min: number; keep?: number; rows: number; lead: number }): { size: number; rows: string[] } {
  const fit = (rows: string[]) => {
    let size = Math.min(o.max, room.h / (rows.length * o.lead), (room.w * 100) / Math.max(...rows.map((r) => measure(r, 100))))
    while (size > 4 && rows.some((r) => measure(r, size) > room.w)) size *= 0.98
    return { size: Math.floor(size * 10) / 10, rows }
  }
  if (typeof text !== 'string') return fit(text)
  const said = text.split(/\s+/).filter(Boolean)
  // "One Hundred and Four Days" breaks before its days, not in its number.
  for (const { from, to } of numbersIn(said).reverse()) said.splice(from, to - from, said.slice(from, to).join(' '))
  // A long web address has no spaces. It breaks after a slash, a dot or a dash.
  const words = said.flatMap((w) => (`${w} `.split(measure(w, o.min) > room.w ? /(?<=[/.?&=_-])(?! )/ : / $/).filter(Boolean).map((part, k, all) => (k === all.length - 1 ? `${part.trimEnd()} ` : part))))
  let best = fit([said.join(' ')])
  const full = Math.min(o.max, room.h / o.lead)
  if (best.size >= (o.keep ?? Math.max(Math.min(o.min, full), full * 0.6))) return best
  let score = best.size
  for (let r = 2; r <= words.length && (r <= o.rows || best.size < o.min); r++) {
    const next = fit(evenRows(words, (t) => measure(t, 100), r))
    const worth = next.size / Math.max(...next.rows.map((row, k) => oddity(row, k === 0, k === r - 1)))
    if (worth > score * 1.08) { best = next; score = worth }
  }
  return best
}

/** How much worse than its size a row of a title is: one short word alone, a row that runs past a colon or a comma, or worse, a short word in the middle or a "the" or "of" at the end. */
function oddity(row: string, first: boolean, last: boolean): number {
  const alone = !row.includes(' ') && isShort(row)
  if ((alone && !first && !last) || (!last && leadsOn(row.split(' ').at(-1)!))) return 2
  return alone || (!last && /[,;:] \S+(?: \S+)?$/.test(row)) ? 1.45 : 1
}

/** Splits words, or groups of them, each with the space after it, into a number of rows whose widest is as narrow as possible. */
function evenRows(words: string[], width: (text: string) => number, count: number): string[] {
  const n = words.length
  const cost = Array.from({ length: count + 1 }, () => new Float64Array(n + 1).fill(Infinity))
  const back = Array.from({ length: count + 1 }, () => new Int32Array(n + 1))
  cost[0]![0] = 0
  for (let r = 1; r <= count; r++) for (let b = r; b <= n; b++) for (let a = r - 1; a < b; a++) {
    const row = words.slice(a, b).join('').trimEnd()
    const c = Math.max(cost[r - 1]![a]!, width(row) * oddity(row, a === 0, b === n))
    if (c < cost[r]![b]!) { cost[r]![b] = c; back[r]![b] = a }
  }
  const rows: string[] = []
  for (let b = n, r = count; r > 0; r--) {
    const a = back[r]![b]!
    rows.unshift(words.slice(a, b).join('').trimEnd())
    b = a
  }
  return rows
}

function place({ toks, box, set: s }: Card, { size, rows }: Fit): Block {
  const { w, space } = widths(toks, s, size)
  const lh = size * s.lineHeight
  const height = heightOf(toks, rows, s, size)
  let y = box.y + (box.h - height) * s.anchor
  if (s.within) {
    const middle = box.y + (box.h - height) / 2
    const half = s.within / 2
    y = s.anchor > 0.5 ? Math.min(y, Math.max(middle, half)) : Math.max(y, Math.min(middle, half - height))
  }
  const runs: Run[] = []
  const placed: Row[] = []
  const inset = s.align === 'left' ? Math.max(...rows.map(([a]) => hangOf(toks[a]!, s, size))) : 0
  rows.forEach(([a, b], n) => {
    if (n > 0 && toks[a]!.row) y += size * ROW_GAP
    let rw = 0
    for (let k = a; k < b; k++) rw += w[k]! + (k > a && toks[k]!.space ? space : 0)
    const hang = hangOf(toks[a]!, s, size)
    const shut = CLOSING.exec(toks[b - 1]!.text)?.[0] ?? ''
    const tail = shut ? s.measure(shut, s.font(toks[b - 1]!, toks[b - 1]!.segs.at(-1)!.i), size) : 0
    let x = s.align === 'left' ? box.x + inset - hang : s.align === 'right' ? box.x + box.w - rw : Math.max(box.x, Math.min(box.x + box.w - rw, box.x + (box.w - (rw - hang - tail)) / 2 - hang))
    const row: Row = { x, y, w: rw, first: a, last: b - 1 }
    // The baseline sits where capitals look centred in the row.
    const base = y + lh * 0.5 + size * 0.34
    for (let k = a; k < b; k++) {
      if (k > a && toks[k]!.space) x += space
      for (const g of toks[k]!.segs) {
        const italic = g.i && s.hasItalic(toks[k]!)
        const font = s.font(toks[k]!, italic)
        const gw = s.measure(g.t, font, size)
        runs.push({ text: g.t, x, y: base, w: gw, size, font, underline: g.i && !italic, tok: k })
        x += gw
      }
    }
    placed.push(row)
    y += lh
  })
  return { size, lineHeight: lh, runs, rows: placed, box }
}

/** The words the layout really placed, in order. Compared with the line before anything is saved. */
export function receipt(blocks: { runs: Run[]; toks: Tok[] }[]): string {
  let out = ''
  for (const b of blocks) {
    let last = -1
    for (const r of b.runs) {
      if (r.tok !== last) {
        if (out && b.toks[r.tok]!.space) out += ' '
        last = r.tok
      }
      out += r.text
    }
  }
  return out
}
