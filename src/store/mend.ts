import type { BookText } from '../text/types.ts'
import { DEFAULT_LOOK, titleOf, type BookRec, type Doc, type Line } from './model.ts'

export const brief = (s: string): string => s.length > 40 ? `${s.slice(0, 39)}…` : s
export const title = (b: BookRec): string => `“${brief(titleOf(b))}”`

/** One rule for opening storage, reading a file and combining shelves. Do not edit Undo's records in place. */
export function tidyDoc(d: Doc, issues: string[] = [], texts?: Map<string, BookText>, spent?: Set<string>): Doc {
  const series = { ...d.series }, books = { ...d.books }, lines = { ...d.lines }, pieces = { ...d.pieces }
  for (const s of Object.values(series)) {
    const bookIds = [...new Set(s.bookIds)].filter((id) => books[id]?.seriesId === s.id)
    if (bookIds.length !== s.bookIds.length) series[s.id] = { ...s, bookIds }
  }
  for (const b of Object.values(books)) {
    const s = series[b.seriesId]
    if (!s) {
      series[b.seriesId] = { id: b.seriesId, name: '', look: 'marked', settings: { ...DEFAULT_LOOK }, endCard: true, bookIds: [b.id] }
      issues.push(`the series of ${title(b)} (default look used)`)
    } else if (!s.bookIds.includes(b.id)) series[s.id] = { ...s, bookIds: [...s.bookIds, b.id] }
  }
  const shelf = [...new Set([...d.shelf, ...Object.keys(series)])].filter((id) => series[id])
  const pages = new Map<string, string>()
  for (const l of Object.values(lines)) {
    const b = books[l.bookId]
    if (!b || (l.source === 'book' && !l.words)) {
      issues.push(`a mark ${b ? `in ${title(b)}` : `“${brief(l.words)}”`} (left out)`)
      delete lines[l.id]
      continue
    }
    const t = texts?.get(b.id)
    if (!t || l.source !== 'book' || l.was || l.end <= l.start) continue
    if (!pages.has(b.id)) pages.set(b.id, t.paras.map((p) => p.t).join('\n'))
    if (pages.get(b.id)!.slice(l.start, l.end) !== l.words) {
      lines[l.id] = { ...l, near: l.near ?? l.start, start: 0, end: 0 }
      issues.push(`“${brief(l.words)}” in ${title(b)} (kept as marked)`)
    }
  }
  const conflicts = new Set<string>()
  for (const b of Object.values(books)) {
    const pieceIds = [...new Set(b.pieceIds)].filter((id) => {
      if (pieces[id]?.bookId === b.id) return true
      if (pieces[id]) conflicts.add(id)
      issues.push(`a post in ${title(b)} (left out)`)
      return false
    })
    if (pieceIds.length !== b.pieceIds.length) books[b.id] = { ...b, pieceIds }
  }
  for (const p of Object.values(pieces)) {
    const b = books[p.bookId]
    if (!b || (conflicts.has(p.id) && !b.pieceIds.includes(p.id) && !p.lineIds.some((id) => lines[id]?.bookId === b.id))) {
      if (!b) issues.push('a post without a book (left out)')
      delete pieces[p.id]
      continue
    }
    // A repeated turn is drawn twice. A single-line post draws only its first choice.
    const usable = (p.kind === 'scene' ? p.lineIds : [...new Set(p.lineIds)]).filter((id) => {
      const l = lines[id]
      return l && (l.bookId === b.id || (p.kind === 'seriesLines' && books[l.bookId]?.seriesId === b.seriesId))
    })
    const lineIds = p.kind === 'line' ? usable.slice(0, 1) : usable
    const listed = b.pieceIds.includes(p.id)
    const draft = !listed && (p.id.startsWith('draft-') || p.place !== undefined)
    const name = `a ${p.format} in ${title(b)}`
    // Series cards stand on their own. linesIn chooses a line for each book as marks arrive.
    if (!lineIds.length && (p.kind === 'line' || (!draft && p.kind === 'scene'))) {
      delete pieces[p.id]
      if (listed) books[b.id] = { ...b, pieceIds: b.pieceIds.filter((id) => id !== p.id) }
      // A post cannot stand without its quotation. Its author may still need the caption.
      const saved = [p.caption, p.hook, ...(p.tropes ?? [])].filter((s): s is string => !!s)
      for (const [i, words] of saved.entries()) {
        const base = `saved-${i}-${p.id}`.slice(0, 65)
        let id = base, n = 0
        while (lines[id]) id = `${base}-${++n}`
        lines[id] = { id, words, bookId: b.id, source: 'own', start: 0, end: 0, quotes: 'auto', createdAt: p.madeAt ?? 0 }
      }
      spent?.add(p.id)
      issues.push(`${name} (left out${saved.length ? ', written words kept in Lines' : ''})`)
      continue
    }
    if (lineIds.length !== p.lineIds.length) {
      pieces[p.id] = { ...p, lineIds }
      if (p.kind === 'scene' && lineIds.length < p.lineIds.length) issues.push(`a line from ${name} (left out)`)
    }
    if (!listed && !draft) {
      books[b.id] = { ...b, pieceIds: [...b.pieceIds, p.id] }
      issues.push(`${name} (added at the end of the set)`)
    }
  }
  return { series, books, lines, pieces, shelf }
}

/** Old files have no edition check. Look for positive evidence of another book, not just a stale mark. */
export function checkLegacy(doc: Doc, texts: Map<string, BookText>, issues: string[]): void {
  const pages = new Map([...texts].map(([id, t]) => [id, t.paras.map((p) => p.t).join('\n')]))
  const fits = (l: Line, text: string) => text.slice(l.start, l.end) === l.words
  // A post and the manuscript agree on a different owner for the mark. Do not
  // mistake two switched mark ids for two switched manuscripts.
  for (const p of Object.values(doc.pieces)) {
    if (p.kind === 'seriesLines') continue
    const book = doc.books[p.bookId]
    if (!book || !book.pieceIds.includes(p.id)) continue
    for (const id of p.lineIds) {
      const l = doc.lines[id]
      if (!l || l.source !== 'book' || l.bookId === p.bookId) continue
      if (fits(l, pages.get(p.bookId) ?? '') && !fits(l, pages.get(l.bookId) ?? '')) {
        issues.push(`a mark in ${title(book)} (left out)`)
        delete doc.lines[id]
      }
    }
  }
  const marks = Object.values(doc.lines).filter((l) => l.source === 'book' && !l.was && l.end > l.start)
  for (const [id, text] of pages) {
    // Shared words say nothing about which book this is. Look for the marks
    // unique to each side of a swap, or a second copy of the other text.
    const missing = marks.filter((l) => l.bookId === id && !fits(l, text))
    if (!missing.length) continue
    for (const [other, page] of pages) {
      if (id === other) continue
      const copy = text === page
      if (!copy && !missing.some((l) => fits(l, page))) continue
      if (marks.some((l) => l.bookId === other && fits(l, text) && (copy || !fits(l, page)))) {
        texts.delete(id)
        break
      }
    }
  }
}
