import 'fake-indexeddb/auto'
import './storage.ts'
import { beforeEach, describe, expect, test } from 'vitest'
import { captionFor } from '../../src/kit/caption.ts'
import { fillSet, lateLines, lineIsLate, pieceIsLate } from '../../src/kit/fill.ts'
import { expected } from '../../src/kit/jobs.ts'
import { compose } from '../../src/scene/compose.ts'
import { addBook, addEmptyBook, addLine, addOwnLine, editBook, editLine, keepPiece, pieceFor, replaceText } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { bookOf, deleteEverything, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'

/** The question about late lines holds through a retyped line, a new edition and a series that grows. */

const doc = () => useStore.getState().doc
const chapters = (count: number, who = 'Ines', extra = '') => openPasted(Array.from({ length: count }, (_, n) => `Chapter ${n + 1}\n\n${`The rain had been at the window for days, and nobody in the house said so${extra}. `.repeat(20)}\n\n${who} counted ${n + 2} lamps that night, and said nothing.`).join('\n\n'))
const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); if (s < 0) throw new Error(words); return addLine(id, s, s + words.length) }
const late = (id: string) => { const l = doc().lines[id]!; return lineIsLate(l, doc().books[l.bookId]!, bookOf(l.bookId)) }

beforeEach(async () => { await deleteEverything() })

describe('late lines', () => {
  test('a line whose words changed in a new edition is still late when it is retyped', async () => {
    const id = await addBook(chapters(8))
    const l = mark(id, 'Ines counted 9 lamps that night')
    expect(late(l)).toBe(true)
    const text = chapters(8)
    text.text = { ...text.text, paras: text.text.paras.map((p) => ({ ...p, t: p.t.replace('9 lamps', 'nine lamps') })) }
    expect((await replaceText(id, text)).map((x) => x.id)).toEqual([l])
    const { near } = doc().lines[l]!
    expect(near).toBeGreaterThan(0)
    editLine(l, { source: 'own', words: 'Ines counted all the lamps', start: 0, end: 0, note: 'retyped' })
    expect(late(l)).toBe(true)
  })

  test('a retyped line keeps its place through a new edition and a backup', async () => {
    const id = await addBook(chapters(8))
    const from = bookOf(id)!.text.indexOf('Ines counted 9 lamps')
    const [far, close] = [addOwnLine(id, 'Ines had counted 9 lamps that night', 'retyped', from), addOwnLine(id, 'Ines had counted 2 lamps that night', 'retyped', bookOf(id)!.text.indexOf('Ines counted 2'))]
    expect([late(far), late(close)]).toEqual([true, false])
    await replaceText(id, chapters(8, 'Ines', ', not once'))
    expect([late(far), late(close)]).toEqual([true, false])
    expect(Math.abs(doc().lines[far]!.near! - bookOf(id)!.text.indexOf('Ines counted 9'))).toBeLessThan(40)
    const file = await makeBackup()
    await deleteEverything()
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 1 })
    expect([late(far), late(close)]).toEqual([true, false])
  })

  test('a line retyped before places were kept is looked up in the book', async () => {
    const id = await addBook(chapters(8))
    expect(late(addOwnLine(id, 'Ines had counted 9 lamps that night, and said nothing', 'retyped'))).toBe(true)
    expect(late(addOwnLine(id, 'Ines had counted 2 lamps that night, and said nothing', 'retyped'))).toBe(false)
    expect(late(addOwnLine(id, 'Read it before the film comes out', 'yours'))).toBe(false)
  })

  test('the posts of a late line go last in the set after a retype, a new edition and with a second book in the series', async () => {
    const first = await addBook(chapters(8))
    const second = await addBook(chapters(8, 'Tomas'), doc().books[first]!.seriesId)
    for (const [id, who] of [[first, 'Ines'], [second, 'Tomas']] as const) {
      const l = mark(id, `${who} counted 9 lamps that night`)
      mark(id, `${who} counted 2 lamps that night`)
      mark(id, `${who} counted 3 lamps that night`)
      const order = () => {
        const set = fillSet(doc(), doc().books[id]!, Object.values(doc().lines).filter((x) => x.bookId === id), bookOf(id))
        return set.map((p) => (p.lineIds[0] === l && pieceIsLate(p, doc(), bookOf) ? 'late' : 'early'))
      }
      const lateLast = (o: string[]) => { expect(o).toContain('late'); expect(o.indexOf('late')).toBeGreaterThan(o.lastIndexOf('early')) }
      lateLast(order())
      editLine(l, { source: 'own', words: `${who} had counted 9 lamps that night`, start: 0, end: 0, note: 'retyped', near: doc().lines[l]!.start })
      lateLast(order())
      await replaceText(id, chapters(8, who, ', not once'))
      lateLast(order())
    }
  })

  test('a new edition keeps the author’s answer to whether the file is the whole book', async () => {
    const id = await addBook(chapters(3))
    expect(doc().books[id]!.scope).toBe('chapter')
    editBook(id, { scope: 'whole' })
    const l = mark(id, 'Ines counted 4 lamps that night')
    expect(late(l)).toBe(true)
    await replaceText(id, chapters(3, 'Ines', ', not once'))
    expect(doc().books[id]!.scope).toBe('whole')
    expect(late(l)).toBe(true)
    // Six chapters look like a whole book. The author said they are not.
    const part = await addBook(chapters(6))
    editBook(part, { scope: 'chapter' })
    await replaceText(part, chapters(6, 'Ines', ', not once'))
    expect(doc().books[part]!.scope).toBe('chapter')
  })

  test('a first file, and a chapter that grows into a book, are still guessed', async () => {
    const empty = addEmptyBook()
    await replaceText(empty, chapters(6))
    expect(doc().books[empty]!.scope).toBe('whole')
    const grows = await addBook(chapters(1))
    await replaceText(grows, chapters(8))
    expect(doc().books[grows]!.scope).toBe('whole')
  })

  test('a post with a line from each book asks about, checks and captions the line of a book that joined later', async () => {
    const first = await addBook(chapters(8))
    const { seriesId } = doc().books[first]!
    const second = await addBook(chapters(8, 'Tomas'), seriesId)
    mark(first, 'Ines counted 2 lamps that night')
    mark(second, 'Tomas counted 2 lamps that night')
    const post = keepPiece(pieceFor(doc(), doc().books[first]!, 'seriesLines', 'carousel')!)
    expect(lateLines(post, doc(), bookOf)).toEqual([])
    const third = await addBook(chapters(8, 'Odile'), seriesId)
    const l = mark(third, 'Odile counted 9 lamps that night')
    // The drawing shows it, as it always did.
    const drawn = compose(post, { doc: doc(), book: bookOf, credit: false }).cards.flatMap((c) => (c.kind === 'words' ? [c.lineId] : []))
    expect(new Set(drawn).size).toBe(3)
    expect(drawn).toContain(l)
    expect(lateLines(post, doc(), bookOf).map((x) => x.id)).toEqual([l])
    expect(new Set(expected(post, doc()).map((x) => x.lineId))).toEqual(new Set(drawn))
    expect(captionFor(post, doc(), bookOf)).toContain('Odile counted 9 lamps that night')
  })
})
