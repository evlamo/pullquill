import { NUMBERS, numbersIn } from './numbers.ts'
import type { Tok } from './types.ts'

/**
 * What small words do in a sentence. Cards, rows, phrases and stress all ask here, so they agree on what belongs
 * together. Plain word lists for English. In another language nothing is recognised, and only the marks count.
 */

const set = (words: string) => new Set(words.split(' '))

const NUMBER = new Set(NUMBERS)
const DETERMINER = set(`a an the my your his our their its this these those no every each some any both one ${NUMBERS.join(' ')}`)
/** These begin a clause of their own. */
const CLAUSE = set('and but or nor yet that which who whom whose what when whenever where wherever while if though although because since until till unless before after')
/** These begin one only when a subject comes next: "as he fell", but "as pale as milk". */
const SOMETIMES = set('as so than for like')
const PREPOSITION = set('to in on at of from by with for into onto like between through over under against without within across behind beside toward towards upon about than')
const LEADS = set('a an the my your his our their its no every')
/** These lead a noun too, but may as well stand alone. */
const POINTS = set('this that these those some any each both')
const SUBJECT = set('i he she we they')
const HELPS = 'is was are were am be been being had have has will would could should shall can may might must do does did'
/** Words that lean on the one after them. */
const LEANS = set(`her that not never very so too as even only just i he she we they you it there ${HELPS} last first next same other another own old good little new young`)
/** Not what a number counts: "nine of them", "at seven he left", "both were". */
const NO_NOUN = set(`${HELPS} you it me him us them not`)
/** After these "one" counts nothing: "no one came". */
const A_ONE = set('no this that which each every any last first next other old good little new young')
/** They finish the verb before them: put down, stay shut. */
const FINISHES = set('up down out off away back shut open apart together')
/** Words that say little by themselves, beside the ones above. */
const LIGHT = set('me him us them myself yourself himself herself itself ourselves themselves how why then again now here there too either still also ever else much more most many all none such up down out off away back get gets got getting cannot need thing things anyway let lets')
const MEANS = set('never last first own old good little new young')

/** I’d, she’ll, there’s, don’t. */
const SHORTENED = /^(?:(?:i|you|he|she|it|we|they|that|there|who|what|let)['’](?:m|d|ll|ve|re|s)|(?:do|does|did|is|are|was|were|has|have|had|would|could|should|must|might|need|ai|ca|wo|sha)n['’]t)$/i
const stem = (word: string) => word.toLowerCase().replace(/['’](?:m|d|ll|ve|re|s)$/, '')

/** What is done with speech, in any story. */
const VERB = 'said|says|asked|asks|cried|whispered|replied|answered|murmured|muttered|mumbled|told|began|added|shouted|called|snapped|sighed|breathed|demanded|ordered|commanded|repeated|echoed|continued|agreed|protested|argued|countered|corrected|thought|hissed|growled|snarled|rasped|purred|drawled|teased|gasped|panted|groaned|moaned|sobbed|yelled|screamed|roared|bellowed|barked|spat|warned|admitted|confessed|promised|vowed|insisted|begged|pleaded|mouthed|lied|offered|suggested|announced|declared|explained|inquired|enquired|exclaimed|remarked|observed|responded|returned|retorted|interrupted|urged|pressed|joked|chuckled|laughed|grumbled|stammered|stuttered|choked|managed'
const WHO = String.raw`(?:he|she|we|they|you|it|I|(?:[Tt]he|[Mm]y|[Hh]is|[Hh]er) \p{Ll}+|\p{Lu}[\p{L}’'.-]*(?: \p{Lu}[\p{L}’'.-]*)?)`
/** "He said" or "said Teo", as a part of a pattern. */
export const TAG = String.raw`(?:${WHO} (?:(?:\p{Ll}+ly|again|then|just|only) )?(?:${VERB})|(?:${VERB}) ${WHO})`

/** A word without the marks around it. */
export const bare = (t: Tok): string => t.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

export const isPreposition = (word: string): boolean => PREPOSITION.has(word.toLowerCase())
export const isClause = (word: string): boolean => CLAUSE.has(word.toLowerCase())
/** I, he, she, we or they, also as in "she’ll". "You" and "it" may just as well end a phrase. */
export const isSubject = (word: string): boolean => SUBJECT.has(stem(word))
/** The words after "the", "my" and "no" belong to them. "Her" is left out, because "he kissed her" ends there. */
export const isDeterminer = (t: Tok): boolean => DETERMINER.has(bare(t).toLowerCase())

export function opensClause(word: string, next = ''): boolean {
  const w = word.toLowerCase()
  if (isClause(w)) return true
  if (!SOMETIMES.has(w)) return false
  return isSubject(next) || ((w === 'as' || w === 'so') && /^(?:if|though|soon|long|that|you|it|there|the)$/i.test(stem(next)))
}

/** True when a word can't be the last one of a card, a row or a phrase. */
export function holdsNext(word: string): boolean {
  const w = word.toLowerCase()
  return DETERMINER.has(w) || LEANS.has(w) || CLAUSE.has(w) || PREPOSITION.has(w) || SHORTENED.test(w)
}

/**
 * How much a word at the end of a row belongs to the next one: "the", "my" or "nine" most (5), then "of" or "to"
 * (2.15), then "this" or "some" (1). "What he had come for / when it rained" and "all nine / of them" do not (0). `prior` is the word
 * before it, because "one" counts something in "one phone call" and nothing in "no one".
 */
export function leadsOn(before: string, after = '', prior = ''): 0 | 1 | 2.15 | 5 {
  const w = before.replace(/^[“‘"'«„(]+/, '').toLowerCase()
  const next = after.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()
  if (LEADS.has(w)) return 5
  if (PREPOSITION.has(w)) return isClause(next) ? 0 : 2.15
  if (!next || NO_NOUN.has(next) || DETERMINER.has(next) || isClause(next) || isPreposition(next) || isSubject(next)) return 0
  if (NUMBER.has(w) || /^\d+$/.test(w) || (w === 'one' && !A_ONE.has(prior.toLowerCase()))) return 5
  return POINTS.has(w) ? 1 : 0
}

export const finishesVerb = (word: string): boolean => FINISHES.has(word.toLowerCase())

/** A dash or dots with a space on both sides. */
const LONE_MARK = /^[-–—….]+["”’'»)]*$/
/** A dash that opens what somebody says. */
const OPENS_SPEECH = /^[“‘"'«„(]*[-–—]+$/
/** A hyphen inside a word, or the dash in "1914–18". Two hyphens are a long dash. */
const HYPHEN = /(?:[^-]-|\d–)["”’'»)]*$/

/** Inside "mother-in-law", before a dash on its own, and after one that begins a speech. */
function isJoined(before: Tok, after: Tok, next?: Tok): boolean {
  if (after.space) return LONE_MARK.test(after.text) && (!next || next.space)
  return HYPHEN.test(before.text) || OPENS_SPEECH.test(before.text)
}

/** No row and no card ends inside a group, unless the group is too long for one row. */
export const WHOLE = 2
/** Before the "and" of a number, or the "of" of a date, too long for a row of good size. It comes apart there and nowhere else. */
export const SEAM = 1
/** More letters than this are such a number: "one hundred and twelve" is none, "two hundred and fifty thousand" is one, and so is "the twenty-first of June". */
const ROWFUL: Record<string, number> = { and: 24, of: 20 }

interface Groups { held: number[]; after: ('holds' | 'complete' | undefined)[] }
const groups = new WeakMap<Tok[], Groups>()

/**
 * The groups of words in a line that are one thing: a word with hyphens, a dash with the word it belongs to, and a
 * number however it is said. They are looked for in the whole line, once, and rows, cards, phrases and stress all
 * ask here. For the place before each word, `held` is WHOLE inside a group, SEAM at its weak place, else 0, and
 * `after` says whether a number that ends there holds the word that follows, as "forty five" holds "priests". A time
 * is complete, and so is a number with an "and" in it: it fills a row, and what it counts may stand in the next.
 */
export function groupsIn(toks: Tok[]): Groups {
  const known = groups.get(toks)
  if (known) return known
  const after: Groups['after'] = []
  const held: number[] = toks.map((t, k) => (k > 0 && isJoined(toks[k - 1]!, t, toks[k + 1]) ? WHOLE : 0))
  // Words as they are read: a word with hyphens is several tokens and one word.
  const starts = toks.flatMap((t, k) => (k === 0 || t.space ? [k] : []))
  const words = starts.map((k, n) => toks.slice(k, starts[n + 1]).map((t) => t.text).join(''))
  for (const { from, to, counts } of numbersIn(words)) {
    const { length } = words.slice(from, to).join(' ').replace(/[^\p{L}\p{N}]+$/u, '')
    for (let n = from + 1; n < to; n++) held[starts[n]!] = length > (ROWFUL[words[n]!] ?? Infinity) ? SEAM : WHOLE
    if (to < words.length) after[starts[to]!] = counts && !words.slice(from, to).includes('and') ? 'holds' : 'complete'
  }
  const all = { held, after }
  groups.set(toks, all)
  return all
}

/** A comma, a semicolon, a colon or a dash at the end of a word. Not the short dash in "1914–18". */
export const isPause = (text: string): boolean => /(?:[,;:—]|(?:^|\D)–|^-|--)[”’"'»)]*$/.test(text)

/** Only the words between carry a meaning: "tired" does, "of it" does not. */
export function isSmall(t: Tok): boolean {
  const w = bare(t).toLowerCase()
  if (MEANS.has(w)) return false
  return !w || holdsNext(w) || SOMETIMES.has(w) || LIGHT.has(w)
}

const NAME = /^\p{Lu}(?:[\p{L}’'.-]*\p{Ll})?$/u
/** "Mr." or an initial: a full stop that ends no sentence. */
export const isShort = (text: string): boolean => /^[“‘"'«„(]*(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Capt|Col|Gen|Lt|Sgt|Mme|Mlle|[A-HJ-Z])\.$/.test(text)

/** Two words of one name: Marisol Vane, Mr. Vane, J. Vane. */
export function isName(before: Tok, after: Tok): boolean {
  if (!after.space || isSmall(after) || !NAME.test(bare(after)) || /^[“‘"'«„(]/.test(after.text)) return false
  return isShort(before.text) || (NAME.test(before.text.replace(/^[“‘"'«„(]+/, '')) && !isSmall(before))
}

/** A line this short is taken in at a glance, and its last sentence carries it. */
export const SHORT_LINE = 12
/** Up to this many words, each sentence gets rows of its own. */
export const FEW_SENTENCES = 20

const TAG_FIRST = new RegExp(String.raw`^${TAG}(?![\p{L}\p{N}’'])`, 'u')

/** Where a line comes apart. */
export interface Joints {
  /** For the place before each word: 2 where a sentence begins, 1 at an edge of something said, else 0. */
  at: number[]
  /** Each "he said" after a speech, from its first word to the one after it. */
  tags: [number, number][]
}

export function jointsIn(toks: Tok[]): Joints {
  const tags: Joints['tags'] = []
  const at = toks.map((after, k) => {
    const before = toks[k - 1]
    if (!before || !after.space) return 0
    const closes = /[,.!?…—–-][”’"'»]+$/.test(before.text)
    // After a full stop inside the marks no “he said” can follow.
    const tag = closes && !/\.[”’"'»]+$/.test(before.text) && TAG_FIRST.exec(toks.slice(k, k + 8).map((t, n) => (t.space && n ? ' ' : '') + t.text).join(''))?.[0].split(' ').length
    if (tag) {
      let end = k + 1
      for (let left = tag - 1; end < toks.length && (left > 0 || !toks[end]!.space); end++) if (toks[end]!.space) left--
      tags.push([k, end])
      return 1
    }
    // “Get up!” he shouted: a small letter says that the sentence goes on. “I… I can’t” only halts.
    if (/[.!?…][”’"'»)]*$/.test(before.text) && !isShort(before.text) && !/^\p{Ll}/u.test(after.text) && bare(before) !== bare(after)) return 2
    return closes || (/[,:—…]$/.test(before.text) && /^[“‘"«„][\p{L}\p{N}…—]/u.test(after.text)) ? 1 : 0
  })
  return { at, tags }
}
