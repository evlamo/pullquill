/** Finds what comes along with a copied line but is not part of it: a bullet or number in front, a name, title or page after it. */

export interface Peeled { words: string; front: string; back: string }

const FRONT = /^(?:[-*•‣◦▪·–—―]+|#?\(?\d{1,4}(?:[.):]|\s[-–—])|\(\d{1,4}\)|…|\.{3})\s+(?=\S)/u
/** Two hyphens are how a long dash is typed. */
const DASH = /^(?:--+|[-–—―~])\s*/u
/** The sign mail and Markdown put in front of a quote. */
const QUOTED = /^(?:>\s*)+/
const PAGE = /\b(?:p|pp|pg|page|pages|loc|location|ch|chapter)\b[.:]?\s*(?:\d+(?:\s*[-–]\s*\d+)?|[ivxlc]+\b)/giu
const SHELF = /\b(?:kindle(?: edition)?|(?:yellow |blue |pink |orange )?highlight(?:\s*\((?:yellow|blue|pink|orange)\))?|ebook|paperback|hardcover|goodreads|book (?:\d+|one|two|three|four|five))\b/giu
const LINK = /\b(?:https?:\/\/|www\.|a\.co\/|amzn\.)\S+/giu
const SMALL = new Set('a an and as at by de der for from in la le of on or the to van von with vs'.split(' '))
const MOST_WORDS = 16

const words = (t: string) => t.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? []
const plain = (t: string) => t.toLowerCase().replace(/[‘’]/g, "'")

/** Takes the book's own title and pen name out, however they were capitalized. */
function without(t: string, known: string[]): string {
  for (const k of known) {
    const at = k ? plain(t).search(new RegExp(`(?<![\\p{L}\\p{N}])${plain(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u')) : -1
    if (at >= 0) t = `${t.slice(0, at)} ${t.slice(at + k.length)}`
  }
  return t
}

/** A credit set apart by a dash or a bracket, and not only by standing at the end. */
export const setApart = (t: string): boolean => /^(?:[-–—―~]|[([])/.test(t)

/** True for names, titles and page numbers: every word that is not a small one starts with a capital or is a number. */
export function isCredit(t: string, known: string[] = []): boolean {
  const body = t.replace(DASH, '').replace(LINK, ' ')
  const all = words(body)
  if (!all.length) return words(t).length > 0
  if (all.length > MOST_WORDS) return false
  const rest = words(without(body, known).replace(PAGE, ' ').replace(SHELF, ' '))
  if (rest.every((w) => SMALL.has(w.toLowerCase()))) return true
  return /^(?:\p{Lu}|\p{N}|by\b|from\b|[([@#])/u.test(body.trim()) && rest.every((w) => SMALL.has(w) || /^[\p{Lu}\p{Lo}\p{N}]/u.test(w) || new RegExp(`[@#]${w}`).test(body))
}

/** A row that holds nothing but a credit, as when the name stands under the quote. */
export function isCreditRow(row: string, known: string[]): boolean {
  if (DASH.test(row) && isCredit(row, known)) return true
  const bare = without(row, known).replace(LINK, ' ').replace(PAGE, ' ').replace(SHELF, ' ')
  const found = bare.trim() !== row.trim()
  if (found && words(bare).every((w) => SMALL.has(w.toLowerCase()))) return true
  return /\bkindle edition\b/i.test(row) && isCredit(row, known)
}

/** A pasted row without the signs that only say it is a quote. */
export function unquoted(row: string): { row: string; sign: string } {
  const sign = QUOTED.exec(row)?.[0] ?? ''
  return { row: row.slice(sign.length), sign: sign.trim() }
}

/** Every shorter reading of a pasted line, longest first. The line itself is not among them. */
export function peel(line: string, known: string[] = []): Peeled[] {
  const front = FRONT.exec(line)?.[0]
  const starts = front ? [0, front.length] : [0]
  const out: Peeled[] = []
  const names = known.filter(Boolean).map(plain)
  const cuts: number[] = [line.length]
  for (let i = line.length - 1; i > 0; i--) {
    // A credit follows a dash or bracket, the end of a sentence or quote, a comma, or is a name we know.
    const [before, here] = [line.slice(0, i), line.slice(i)]
    if (words(here).length > MOST_WORDS) break
    if (/\s/.test(here[0]!)) continue
    const loose = /\s$/.test(before)
    const end = before.trimEnd()
    const opens = /^(?:[-–—~]\s|--)/.test(here) ? loose || /[.!?…,”"’']$/.test(end) : /^[―([]/.test(here) || (/^[-–—~]/.test(here) && /[.!?…”"]$/.test(end))
    const follows = loose && /[.!?…,;”"’')\]]$/.test(end)
    const named = loose && !/[-–—―~]$/.test(end) && (names.some((k) => plain(here).startsWith(k)) || /^(?:p|pp|page|loc|location)\b\.?\s*\d/i.test(here))
    if ((opens || follows || named) && isCredit(here, known)) cuts.push(i)
  }
  for (const cut of cuts) {
    const kept = line.slice(0, cut).trimEnd()
    for (const start of starts) {
      // The comma in "in daylight, M. Vale" belongs to the credit.
      for (const text of cut < line.length && /[,;:]$/.test(kept) ? [kept, kept.slice(0, -1)] : [kept]) {
        if ((start === 0 && cut === line.length) || words(text.slice(start)).length === 0) continue
        out.push({ words: text.slice(start), front: line.slice(0, start).trim(), back: line.slice(cut).trim() })
      }
    }
  }
  return out
}

/** For a line that is not in the book. A list mark goes, and a name after a dash or in brackets once the words have clearly ended. */
export const peelOwn = (line: string, known: string[] = []): Peeled =>
  peel(line, known).findLast((p) => (!p.front || /^(?:[-*•‣◦▪]|\d{1,3}[.)])$/.test(p.front)) && (!p.back || (/[.!?…”"’']$/.test(p.words) && setApart(p.back)))) ?? { words: line, front: '', back: '' }
