import { paraAt, type Book } from './book.ts'

const ABBREVIATION = /(?:^|[\s(“‘"'])(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Hon|Capt|Col|Gen|Lt|Sgt|Messrs|Mme|Mlle|Jr|Sr|vs|etc|No|[A-Z])\.\s*$/
const LOWER = /^[“‘"'(\s]*\p{Ll}/u
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })

/** Sentence ranges in one paragraph. "Mr." does not end one, and neither does speech followed by "he said". */
export function sentencesIn(t: string): [number, number][] {
  const out: [number, number][] = []
  for (const s of segmenter.segment(t)) {
    const last = out.at(-1)
    const start = s.index
    const end = start + s.segment.length
    const before = last ? t.slice(last[0], last[1]) : ''
    const joins = last && (ABBREVIATION.test(before) || LOWER.test(s.segment) || !/[\p{L}\p{N}]/u.test(s.segment) || /[,;:—]["”’']?\s*$/.test(before))
    if (joins) last[1] = end
    else out.push([start, end])
  }
  return out.map(([a, b]) => {
    while (b > a && /\s/.test(t[b - 1]!)) b--
    return [a, b] as [number, number]
  }).filter(([a, b]) => b > a)
}

/** Widens a range to whole sentences. */
export function widenToSentence(b: Book, start: number, end: number): [number, number] {
  const p1 = paraAt(b, start)
  const p2 = paraAt(b, Math.max(start, end - 1))
  const base1 = b.starts[p1]!
  const base2 = b.starts[p2]!
  const first = sentencesIn(b.paras[p1]!.t).find(([, e]) => e > start - base1)
  const last = sentencesIn(b.paras[p2]!.t).findLast(([s]) => s < end - base2)
  return [Math.min(start, base1 + (first?.[0] ?? start - base1)), Math.max(end, base2 + (last?.[1] ?? end - base2))]
}
