/**
 * How a number is said: an amount, a time, a height, a date. Each is read whole, by one pattern, because no pair of
 * its words gives it away: in "half past nine" and "six feet two" every word but one is an everyday word.
 * English only. In another language nothing is recognised.
 */

const UNIT = 'one|two|three|four|five|six|seven|eight|nine'
const TEEN = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen'
const TEN = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety'
const LARGE = 'hundred|thousand|million|billion|dozen'
const FIRST = 'first|second|third|fourth|fifth|sixth|seventh|eighth|ninth'
const TENTH = 'tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth'
const FIGURE = String.raw`[$£€]?\d[\d.,:]*[½¼¾]?`

/** Every word that counts something, for the rules about small words. "One" is left out, because it counts nothing in "no one". */
export const NUMBERS = `${UNIT}|${TEEN}|${TEN}|${LARGE}`.split('|').slice(1)

// Forty five, forty fifth, nineteen, six.
const SMALL = `(?:(?:${TEN})(?:[ -](?:${UNIT}|${FIRST}))?|${TEEN}|${UNIT})`
// Two hundred, 20 thousand, a few hundred thousand, half a dozen.
const GROUP = `(?:(?:${SMALL}|${FIGURE}|(?:half )?an?|(?:a )?few|several) )?(?:${LARGE})(?: (?:${LARGE}))*`
// One hundred and four, two hundred and fifty thousand, nine and a half.
const AMOUNT = `(?:${GROUP}(?:(?: and)? ${GROUP})*(?:(?: and)? (?:${SMALL}|${FIGURE})| and (?:${FIRST}))?|${SMALL}|${FIGURE})(?: and (?:a|one|three) (?:half|quarters?|thirds?)(?: (?:${LARGE}))?)?`

const NOON = 'noon|midnight'
const HOUR = `(?:${UNIT}|ten|eleven|twelve|${NOON}|${FIGURE})(?! (?:${LARGE}))`
// Half past nine, quarter to noon, twenty five past two, past midnight, half nine, nine thirty, seven oh five, nineteen eighty four.
const TIME = `(?:half|quarter|minutes|just|${SMALL}|${FIGURE}) past ${HOUR}|half past|past (?:${NOON})|(?:quarter|five|ten|twenty(?:[ -]five)?) (?:to|till|after) ${HOUR}|quarter (?:of|before) ${HOUR}|half (?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|(?:${UNIT}|${TEEN}|twenty) (?:oh (?:${UNIT})|(?:${TEN})(?:[ -](?:${UNIT}))?|${TEEN})(?! (?:${LARGE}))`
// Six feet two, five foot eleven and a half, 5 foot 4 inches. Not "six feet two guards".
const HEIGHT = String.raw`(?:four|five|six|seven|[3-8]) (?:feet|foot) (?:${UNIT}|ten|eleven|\d+)(?: and a (?:half|quarter))?(?: inch(?:es)?)?(?! (?!(?:is|was|as|his|its|this|us|plus|has|does|perhaps) )\p{L}+s(?:[ |]|$)| (?:men|women|people|children)\b)`

const MONTH = 'january|february|March|april|May|june|july|august|september|october|november|december'
const YEAR = String.raw`\d{4}`
const NTH = `(?:${String.raw`\d+(?:st|nd|rd|th)`}|(?:(?:${TEN})[ -])?(?:${FIRST})|${TENTH})`
const DAY = `(?:${NTH}|${FIGURE})`
// The twenty-first of June, June the third, May 3, 3 May 1893, the summer of 1893, Friday the thirteenth, Christmas Eve.
const DATE = [
  `(?:the )?${DAY} of (?:${MONTH}|the month)(?:['’]s)?(?: ${YEAR})?`,
  `(?:${MONTH}) (?:the )?${DAY}`,
  `(?:the )?${DAY} (?:${MONTH})(?:['’]s)?(?: ${YEAR})?`,
  `(?:${MONTH}|spring|summer|autumn|fall|winter|year) of ${YEAR}`,
  `(?:${['mon', 'tues', 'wednes', 'thurs', 'fri', 'satur', 'sun'].join('day|')}day) the ${NTH}(?: of (?:${MONTH}))?`,
  `(?:christmas|new year['’]s) (?:eve|day)`,
].join('|')
// Chapter nine, number four, room 12.
const LABEL = String.raw`(?:number|chapter|page|route|platform|act) (?:${SMALL}|${FIGURE})|(?:room|flat|apartment|gate|cell|table|pier|unit|book|part|volume) \d+[a-z]?`

/** What may follow an amount or a time and belongs to it. */
const AFTER = String.raw`(?:o['’]clock|[ap]m|percent|per cent)`
const NUMBER = new RegExp(String.raw`(?<=^|[ |])(?:${HEIGHT}|${DATE}|${LABEL}|(?:${TIME})(?: ${AFTER})?|${AMOUNT}(?: ${AFTER}|(?<amount>)))(?=[ |]|$)`, 'gu')

/** A word as the patterns above know it. A bar stands where a mark ends or begins something, so nothing is read across it: "one, two, three" is a list. */
function plain(text: string, next: string | undefined): string {
  if (/^No\.$/.test(text) && next && /^\d/.test(next)) return 'number'
  const [, open = '', word = '', shut = ''] = /^([^\p{L}\p{N}$£€]*)(.*?)([^\p{L}\p{N}½¼¾]*)$/u.exec(text)!
  const said = /^(?:March|May)(?:['’]s)?$/.test(word) ? word : word.toLowerCase().replace(/^([ap])\.m$/, '$1m')
  return `${open && '|'}${said}${shut && '|'}`
}

export interface Said {
  /** From its first word to the one after it. */
  from: number
  to: number
  /** An amount counts the word after it: "forty five priests". A time or a height is complete: "half past nine I had". */
  counts: boolean
}

/** Every number of two words or more. */
export function numbersIn(words: string[]): Said[] {
  const text = words.map((w, n) => plain(w, words[n + 1])).join(' ')
  const wordAt = (at: number) => text.slice(0, at).split(' ').length - 1
  return [...text.matchAll(NUMBER)].map((m) => ({ from: wordAt(m.index), to: wordAt(m.index + m[0].length) + 1, counts: m.groups!.amount === '' })).filter((s) => s.to - s.from > 1)
}
