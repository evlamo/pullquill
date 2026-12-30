import type { Book } from './book.ts'
import { sentencesIn } from './sentences.ts'

/** A simple word pattern, not AI. In our own test about 7 of 20 were worth using, and the app says to expect that. */

const FEEL = new Set('love loved heart kiss kissed hate hated fear afraid dare never always forever nothing everything only die death alive soul want wanted wish hope dream burn fire broken lost alone silence secret truth lie promise forgive regret desire tender cruel pride mad mercy darkness blood ache tears trust leave stay'.split(' '))
const PERSON = new Set('i you me my your he she him her we us'.split(' '))
const CONTRAST = /\b(?:but|yet|never|unless|until|if|than|though|only|not)\b/gi
const WEAK = /^(?:and then|then|so|this|that|these|those|it was|there (?:was|were)|such|which|here|mr|mrs|miss|chapter)\b/i

export interface Suggestion { start: number; end: number; score: number }

export function suggestLines(book: Book, limit = 60): Suggestion[] {
  const freq = new Map<string, number>()
  let total = 0
  for (const m of book.text.toLowerCase().replaceAll('’', "'").matchAll(/[a-z']+/g)) {
    freq.set(m[0], (freq.get(m[0]) ?? 0) + 1)
    total++
  }
  const all: Suggestion[] = []
  const seen = new Set<string>()
  book.chapters.forEach((c, n) => {
    if (c.kind !== 'story') return
    const to = book.chapters[n + 1]?.start ?? book.paras.length
    for (let p = c.start; p < to; p++) {
      const { t, h } = book.paras[p]!
      if (h || t.length < 30) continue
      for (const [a, b] of sentencesIn(t)) {
        const s = t.slice(a, b)
        const score = rate(s, freq, total)
        if (score <= 0 || seen.has(s)) continue
        seen.add(s)
        all.push({ start: book.starts[p]! + a, end: book.starts[p]! + b, score })
      }
    }
  })
  // Spread over the book: take turns between ten stretches of it.
  const bins: Suggestion[][] = Array.from({ length: 10 }, () => [])
  for (const s of all) bins[Math.min(9, Math.floor((s.start / book.text.length) * 10))]!.push(s)
  for (const b of bins) b.sort((x, y) => y.score - x.score)
  const out: Suggestion[] = []
  for (let r = 0; out.length < limit && bins.some((b) => b.length > r); r++) {
    out.push(...bins.map((b) => b[r]).filter((s): s is Suggestion => !!s).sort((x, y) => y.score - x.score))
  }
  return out.slice(0, limit)
}

function rate(s: string, freq: Map<string, number>, total: number): number {
  const w = s.toLowerCase().replaceAll('’', "'").match(/[a-z']+/g) ?? []
  const n = w.length
  if (n < 7 || n > 28 || WEAK.test(s.replace(/^[“‘"']+/, '')) || /[\d[]/.test(s)) return 0
  const names = s.match(/(?<=[a-z,;] )[A-Z][a-z]{2,}/g)?.length ?? 0
  if (names > 1) return 0
  const feel = w.filter((x) => FEEL.has(x)).length
  const rare = w.reduce((sum, x) => sum - Math.log((freq.get(x) ?? 1) / total), 0) / n
  return 2.2 * Math.min(feel, 3) + Math.min(w.filter((x) => PERSON.has(x)).length, 3) + 1.2 * Math.min(s.match(CONTRAST)?.length ?? 0, 2) + 0.25 * rare - 1.5 * names - 0.06 * Math.abs(n - 15)
}
