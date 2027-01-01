import { ended, inMarks, shorten } from '../../kit/caption.ts'
import { matchPasted } from '../../text/match.ts'
import { editLine, namesOf, readFile, replaceText } from '../../store/actions.ts'
import { linesOf } from '../../store/model.ts'
import { bookOf, toast, useStore } from '../../store/store.ts'
import { showLine } from '../../text/shown.ts'
import { sayWhy } from '../common.tsx'

/** Adds a manuscript to a book, or a new edition of it. Returns what the author should know, if anything. */
export async function attachText(bookId: string, f: File): Promise<string | null> {
  const had = useStore.getState().doc.books[bookId]!.hasText
  let lost, notes
  try {
    const opened = await readFile(f)
    lost = await replaceText(bookId, opened)
    notes = opened.notes.join(' ')
  } catch (e) {
    return `${sayWhy(e)} Nothing was changed.`
  }
  const book = bookOf(bookId)!
  let found = 0
  // Lines typed or pasted before the book was here can now be checked.
  for (const l of linesOf(useStore.getState().doc, bookId)) {
    if (l.source !== 'own' || l.note !== 'yours') continue
    const m = matchPasted(l.words, book, namesOf(useStore.getState().doc.books[bookId]!)).match
    if (m.kind !== 'exact') continue
    editLine(l.id, { source: 'book', start: m.start, end: m.end, words: book.text.slice(m.start, m.end), quotes: m.quotes, note: undefined }, 'Check lines against the book')
    found++
  }
  if (found) toast(`${found} ${found === 1 ? 'line matches' : 'lines match'} your book.`)
  if (!had && !lost.length) return notes || null
  if (!lost.length) {
    if (notes) return `New edition in place. ${notes}`
    toast('New edition in place. Every marked line is still in it.')
    return null
  }
  return `The ${had ? 'new edition' : 'manuscript'} is in place. ${lost.length === 1 ? 'This marked line is' : 'These marked lines are'} ${had ? 'no longer' : 'not'} in it: ${ended(lost.map((l) => inMarks(shorten(showLine(l, null).text, 90))).join('; '))} Mark ${lost.length === 1 ? 'it' : 'them'} again to use ${lost.length === 1 ? 'it' : 'them'}.${notes ? ` ${notes}` : ''}`
}
