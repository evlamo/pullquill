import { marksIn, speechIn } from '../text/quotes.ts'
import { bare, groupsIn, holdsNext, isDeterminer, isName, isPreposition, isSmall, isSubject, jointsIn, SHORT_LINE, TAG } from './grammar.ts'
import type { Tok } from './types.ts'
import { countToks, phrases } from './words.ts'

/**
 * The words a look stresses when the author has not chosen any. It works on the whole line, before the line
 * is cut into cards, so a video, a carousel and a graphic all stress the same ones.
 */

/** “..., she whispered.” at the end of a line that has no quotation marks to go by. */
const LAST_TAG = new RegExp(String.raw`[,?!…—]["”’']?\s+${TAG}(?: \p{Ll}+ly| (?:to|at) \S+)?[.,;:!?…]*$`, 'u')

/** What is said in the line, or null when nobody speaks. */
function speech(text: string): [number, number][] | null {
  const said = speechIn(text)
  if (said.length) return said
  // The line begins in the middle of what somebody says.
  const shut = marksIn(text).findLast((m) => !m.open)
  return shut ? [[0, shut.at + 1]] : null
}

const pauses = (t: Tok): boolean => /[^\p{L}\p{N}]$/u.test(t.text)

/** Left in front of the stress, these would be missed. */
const TAKES = /^(?:not|cannot|never|even|hardly|barely|scarcely|rarely|seldom|nor|without|so|very|too|to|last|first|only|own|before|until|when|if|because)$|n['’]t$/i
const NEGATIVE = /^(?:not?|cannot|never|nor|neither|none|nothing|nobody|hardly)$|n['’]t$/i
/** These mean nothing without the "not" before them. */
const NEEDS_NOT = /\b(?:at all|either|any ?more)$/i
/** Only says when. "And dawn is early | this time of year" would miss the point, so the word before comes along. */
const WHEN = /^(?:(?:in|on|at|by|of|for) )?(?:this|that|last|next|every|each|the|a) (?:time|year|month|week|\p{L}*day|night|morning|afternoon|evening|spring|summer|autumn|fall|winter)(?: of (?:the )?(?:year|month|week|day|night)| before| after)?$/iu
/** "Unless I married you" is whole, whatever stands before it. */
const BEGINS = /^(?:unless|until|till|because|when|if)$/i
/** "All of them" says a lot in small words. */
const WHOLE = /\b(?:all|none|both|neither) of \S+$/i

/** "Undid | it with one word" would cut the verb from what it does. */
const isObject = (toks: Tok[], n: number): boolean => {
  const word = bare(toks[n]!)
  const next = toks[n + 1]
  return /^(?:me|him|us|them)$/i.test(word) || (/^(?:it|you|her)$/i.test(word) && !!next && isPreposition(bare(next)))
}

/** Takes in the words before that belong to these: "so" for "tired", "the last" for "good thing", and the rest of a name. */
function reach(toks: Tok[], from: number, first: number): number {
  for (; from > first; from--) {
    const [before, here] = [toks[from - 1]!, toks[from]!]
    // "Half past | nine" is one thing, like a word with a hyphen.
    if (!here.space || groupsIn(toks).held[from]) continue
    if (pauses(before)) return from
    // "Not entirely | his own", "not going | to be the first" and "never forgive | you" would say the opposite.
    if (from - 2 >= first && NEGATIVE.test(bare(toks[from - 2]!)) && !pauses(toks[from - 2]!)) continue
    if (isName(before, here) || isDeterminer(before) || TAKES.test(bare(before)) || isObject(toks, from) || /^of$/i.test(bare(here))) continue
    // "Not the man | I married": what follows says which man. "That night | I left" only says when.
    if (from - 2 >= first && isSubject(bare(here)) && isDeterminer(toks[from - 2]!) && !isSmall(before) && !/^(?:this|that|every|each)$/i.test(bare(toks[from - 2]!))) continue
    // Inside "the last good thing" there is no place to begin.
    const inside = [from - 2, from - 3].some((k) => k >= first && isDeterminer(toks[k]!) && toks.slice(k, from).every((t) => !pauses(t)) && !toks.slice(k + 1, from + 1).some(isSmall))
    if (!inside) return from
  }
  return first
}

/** How many words the end of this sentence shares with the end of the one before it, or of a clause before it. */
function echo(toks: Tok[], end: number): number {
  const same = (a: number, b: number) => bare(toks[a]!).toLowerCase() === bare(toks[b]!).toLowerCase()
  let most = 0
  for (let e = 1; e < end; e++) {
    if (!pauses(toks[e - 1]!)) continue
    let n = 0
    while (n < e && e + n < end && same(e - 1 - n, end - 1 - n)) n++
    most = Math.max(most, n)
  }
  return most
}

/** The last words of one sentence that say something, from a place in it or before. Null when it has none, as in "I did." */
function lastWords(toks: Tok[], first: number, end: number, from: number): number | null {
  const words = (n: number) => toks.slice(n, end).map(bare).join(' ')
  const says = (n: number) => !toks.slice(n, end).every(isSmall) || WHOLE.test(words(n))
  const long = (n: number) => countToks(toks.slice(n, end))
  while (from > first && (long(from) < 2 || !says(from))) from--
  if (!says(from)) return null
  while (/^(?:be|been|being)$/i.test(bare(toks[from]!)) && long(from) > 2) from++
  from = reach(toks, from, first)
  if (from > first && WHEN.test(words(from))) {
    do from = reach(toks, from - 1, first)
    while (from > first && isSmall(toks[from]!))
  }
  const not = NEEDS_NOT.test(words(from)) ? toks.slice(first, from).findLastIndex((t) => NEGATIVE.test(bare(t))) : -1
  if (not >= 0) from = reach(toks, first + not, first)
  // "Not love at first sight. Not even polite | at first sight": what both share is not the point.
  const told = end - echo(toks, end)
  if (told <= from && told > first) {
    // A whole clause that comes back, as in "God help me, | I loved him", takes in all of the one before it.
    from = pauses(toks[told - 1]!) ? toks.slice(first, told - 1).findLastIndex(pauses) + 1 + first : reach(toks, told - 1, first)
  }
  // "Your pardon?" says little without "beg".
  const verb = from > first ? toks[from - 1]! : null
  if (verb && long(from) < 3 && isDeterminer(toks[from]!) && !pauses(verb) && !holdsNext(bare(verb))) from = reach(toks, from - 1, first)
  // In a line of one sentence, more than half of it is hardly a stress, and most of it is none. A few words can't be told apart that well.
  const all = countToks(toks)
  if (all > 8 && long(from) * 2 > all && !jointsIn(toks).at.includes(2)) {
    for (let n = from + 1; n < end && long(n) > 1; n++) if (long(n) * 2 <= all && toks[n]!.space && ((BEGINS.test(bare(toks[n]!)) && !TAKES.test(bare(toks[n - 1]!))) || reach(toks, n, first) === n) && says(n)) return n
    if (long(from) * 3 > all * 2) return null
  }
  return from
}

/**
 * The words that carry the line: its last sentence when that is short, or else the last words of it. Where
 * somebody speaks, only what is said counts, never “she whispered”. It never goes back to the sentence before,
 * because that is the setup and not the point. Empty when no words stand out, or when all of them would.
 */
export function naturalStress(toks: Tok[]): number[] {
  let text = ''
  const at = toks.map((t, n) => { const from = text.length + (t.space && n ? 1 : 0); text = text.padEnd(from) + t.text; return from })
  const joints = jointsIn(toks).at
  const said = speech(text)
  const tag = said ? null : LAST_TAG.exec(text)
  let [start, stop] = said?.at(-1) ?? [0, tag ? tag.index + 1 : text.length]
  // “Don’t go.” He went. In a few words, what happens last is the turn. In a longer line it is most often a gesture.
  const last = joints.lastIndexOf(2)
  if (said && last > 0 && stop <= at[last]! && countToks(toks) <= SHORT_LINE && /[.!?…]$/.test(text)) [start, stop] = [at[last]!, text.length]
  const end = at.findLastIndex((a) => a < stop) + 1
  const from = Math.max(toks.findIndex((t, n) => at[n]! + t.text.length > start), joints.lastIndexOf(2, end - 1))
  const all = (n: number | null) => n === 0 && end === toks.length
  // A few words are stressed whole, whatever they are, as long as something else stands beside them.
  if (!all(from) && countToks(toks.slice(from, end)) <= 4) return range(from, end)
  let words = lastWords(toks, from, end, from + phrases(toks.slice(from, end)).at(-1)!)
  // With everything stressed nothing stands out, so then it is as little as makes sense.
  if (all(words) && countToks(toks) > 3) words = lastWords(toks, from, end, end - 1)
  return words === null || all(words) ? [] : range(words, end)
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, n) => from + n)
