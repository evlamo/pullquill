import type { BookText, Chapter, Para } from './types.ts'

const NUMBER = '(?:\\d{1,3}|[ivxlc]+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|first|second|third|the first|the second|the third|the last)'
const NUMBERED = new RegExp(`^(?:chapter|part|book|volume|act)\\s+${NUMBER}(?:$|[\\s.:,;\\u2014\\u2013-])`, 'i')
const NAMED = /^(?:prologue|epilogue|interlude|preface|foreword|afterword|introduction|dedication|acknowledge?ments?|author[’']s note|about the author|also by\b.*|contents|table of contents|note to the .{3,20} edition)\.?$/i
const BARE = /^(?:\d{1,3}|(?=[IVXLC])(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))\.?$/
/** Front and back matter. Prologues, epilogues and interludes are story. */
const OTHER = /^(?:preface|foreword|afterword|introduction|dedication|acknowledge?ments?|author[’']s note|about the author|also by\b|contents|table of contents|copyright|title page|half title|note to the .{3,20} edition|newsletter|join my|a note from|excerpt|sneak peek|praise for|epigraph|maps?$|glossary|cover$|imprint|colophon)/i

export function looksLikeHeading(t: string): boolean {
  if (t.length > 80) return false
  return NAMED.test(t) || BARE.test(t) || (NUMBERED.test(t) && !/[.!?”"][^.]{12,}/.test(t) && t.split(' ').length <= 12)
}

export const isOther = (title: string): boolean => OTHER.test(title.trim())

/** Groups paragraphs into chapters. Headings are already marked with h. */
export function buildChapters(paras: Para[], pageBreaks: number[] = []): BookText {
  const heads = headingRuns(paras)
  let chapters: Chapter[]
  if (heads.length) {
    chapters = heads.map((h) => ({ id: '', title: h.title, start: h.start, kind: isOther(h.title) ? 'other' : 'story' }))
    if (heads[0]!.start > 0) {
      const words = countWords(paras.slice(0, heads[0]!.start))
      chapters.unshift({ id: '', title: 'Opening pages', start: 0, kind: words < 400 ? 'other' : 'story' })
    }
  } else {
    const breaks = [...new Set(pageBreaks)].filter((b) => b > 0 && b < paras.length)
    const starts = breaks.length ? [0, ...breaks] : [0]
    chapters = starts.map((start, n) => ({ id: '', title: starts.length > 1 ? `Section ${n + 1}` : 'Chapter', start, kind: 'story' }))
  }
  // If everything looked like front matter, count it all as story: a wrong guess must not hide a book.
  if (chapters.every((c) => c.kind === 'other')) for (const c of chapters) c.kind = 'story'
  chapters.forEach((c, n) => { c.id = `c${n + 1}` })
  return { paras, chapters }
}

const BYLINE = /^by\s+(\S.{1,80}?)\.?$/i

/**
 * Takes the name of the book off the top: a heading that names no chapter, right above the first one, perhaps with
 * "by" and a name between them. In a book where every chapter has a name and a heading under it, the first is a chapter too.
 */
export function titlePage(paras: Para[]): { paras: Para[]; title?: string; author?: string } {
  const named = (n: number) => !!paras[n]?.h && !looksLikeHeading(paras[n]!.t) && !isOther(paras[n]!.t)
  const author = BYLINE.exec(paras[1]?.t ?? '')?.[1]
  const next = author ? 2 : 1
  if (!named(0) || !paras[next]?.h || paras.some((_, n) => n > next && named(n) && paras[n + 1]?.h)) return { paras }
  return { paras: paras.slice(next), title: tidy(paras[0]!.t), author }
}

/** Joins headings that follow each other, such as "Chapter 4" and its title. A long run is a contents list, so only its last entry counts. */
function headingRuns(paras: Para[]): { start: number; title: string }[] {
  const out: { start: number; title: string }[] = []
  for (let n = 0; n < paras.length; n++) {
    if (!paras[n]!.h) continue
    let end = n
    while (paras[end + 1]?.h) end++
    const run = paras.slice(n, end + 1).map((p) => p.t)
    if (end < paras.length - 1 || !out.length) {
      out.push(run.length > 3 ? { start: end, title: tidy(run.at(-1)!) } : { start: n, title: tidy(run.join('. ')) })
    }
    n = end
  }
  return out
}

function tidy(title: string): string {
  const t = title.replace(/\.{2,}/g, '.').replace(/\.$/, '')
  if (t !== t.toUpperCase() || !/[A-Z]{4}/.test(t)) return t
  // CHAPTER XII reads better as Chapter XII. Numerals stay as they are.
  return t.replace(/[\p{Lu}'’]+/gu, (w, at: number) => {
    if (NUMERAL.test(w)) return w
    const low = w.toLowerCase()
    const first = at === 0 || /[.:!?] ?["“‘(]?$/.test(t.slice(0, at))
    if (SMALL.test(low) && !first && at + w.length < t.length) return low
    // O’Brien and d’Arcy have a second capital. O’clock does not.
    const [, name = '', rest = ''] = /^([odl]['’])(?!clock)(\p{L}{3,})$/u.exec(low) ?? []
    return name ? name.toUpperCase() + rest[0]!.toUpperCase() + rest.slice(1) : low.replace(/\p{L}/u, (c) => c.toUpperCase())
  })
}

const NUMERAL = /^(?=[CLXVI])C{0,3}(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/
/** Words that stay small inside a title: articles, short joining words and short prepositions. */
const SMALL = /^(?:an?|the|and|but|or|nor|for|of|in|on|at|to|by|as|with|from)$/

export function countWords(paras: Para[]): number {
  let n = 0
  for (const p of paras) n += p.t.split(' ').length
  return n
}
