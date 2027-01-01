import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addBook, addLine, addOwnLine, editBook, editPiece, freshPiece, keepPiece, linePiece, moveBook, removeBook, removeLine, replaceText } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db, setMeta } from '../../src/store/db.ts'
import type { Doc } from '../../src/store/model.ts'
import { bookOf, deleteEverything, flush, putCover, saveSettings, start, undo, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'
import { captionFor } from '../../src/kit/caption.ts'
import { compose, linesIn } from '../../src/scene/compose.ts'
import { tidyDoc } from '../../src/store/mend.ts'
import { showLine } from '../../src/text/shown.ts'

const doc = () => useStore.getState().doc
const wind = (side: string) => openPasted(`Chapter One\n\nThe wind came from the ${side}.\n\nAll the lights were out.`)
const add = async (title: string) => {
  const id = await addBook(wind(title))
  editBook(id, { title })
  const line = addLine(id, 0, bookOf(id)!.text.indexOf('.') + 1)
  const post = keepPiece(linePiece(doc(), doc().lines[line]!, 'graphic')).id
  await flush()
  return { id, line, post }
}
const unzip = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()))
const repack = (f: ReturnType<typeof unzipSync>) => new Blob([zipSync(f) as Uint8Array<ArrayBuffer>])
const main = (f: ReturnType<typeof unzipSync>) => JSON.parse(strFromU8(f['backup.json']!)) as { doc: Doc; covers: string[]; texts: string[] }
const fresh = async () => { vi.resetModules(); const s = await import('../../src/store/store.ts'); await s.reload(); return { ...s, ...await import('../../src/store/actions.ts'), ...await import('../../src/store/backup.ts') } }
beforeEach(async () => { await deleteEverything() })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

test('backup includes a caption saved elsewhere even without a message', async () => {
  const { post } = await add('Lake')
  const other = await add('Brook')
  await (await db()).put('pieces', { ...doc().pieces[other.post]!, caption: 'Brook finished' }, other.post)
  editPiece(post, { caption: 'Lake finished' })
  const copy = main(await unzip(await makeBackup())).doc
  expect(copy.pieces[post]!.caption).toBe('Lake finished')
  expect(copy.pieces[other.post]!.caption).toBe('Brook finished')
})

test('another caption saved during the question needs a new answer', async () => {
  const { post } = await add('Lake')
  const zip = await makeBackup()
  editPiece(post, { caption: 'Here' })
  let asks = 0
  const answer = await restoreBackup(zip, async () => {
    if (++asks > 1) return false
    await (await db()).put('pieces', { ...doc().pieces[post]!, caption: 'Newer' }, post)
    return true
  })
  expect(answer.ok).toBe(false)
  expect(asks).toBe(2)
  expect((await (await db()).get('pieces', post))?.caption).toBe('Newer')
})

test('a download does not write an old caption over a newer one', async () => {
  const { post } = await add('Lake')
  await (await db()).put('pieces', { ...doc().pieces[post]!, caption: 'Newer' }, post)
  editPiece(post, { madeAt: 100 })
  await flush()
  expect((await (await db()).get('pieces', post))?.caption).toBe('Newer')
})

test('a cold Undo cannot claim a manuscript that the old page swept away', async () => {
  const { id } = await add('Lake')
  const tab = await fresh()
  tab.removeBook(id)
  await tab.flush()
  await (await db()).clear('texts')
  tab.undo()
  await tab.flush()
  expect(tab.useStore.getState().toast?.text).toMatch(/manuscript.*Lake/)
  expect(tab.useStore.getState().toast?.text).not.toContain('Undone')
})

test('no claim of Undo before a returning book has been checked', async () => {
  const { id } = await add('Lake')
  removeBook(id)
  await flush()
  undo()
  expect(useStore.getState().toast?.text ?? '').not.toContain('Undone')
  await flush()
  expect(useStore.getState().toast?.text).toContain('Undone')
})

test('a page that heard no other current page still merges settings', async () => {
  vi.stubGlobal('navigator', { locks: { request: (_: string, options: { ifAvailable?: boolean }, f: (lock: object) => Promise<void>) => options.ifAvailable && f({}) } })
  await start()
  await setMeta('settings', { website: 'example.com' })
  await saveSettings({ pen: 'Lake' })
  expect(useStore.getState().settings.website).toBe('example.com')
})

test('a failed first read cannot make an empty safety copy or clear the warning', async () => {
  await add('Lake')
  vi.resetModules()
  const tab = await import('../../src/store/store.ts')
  const backup = await import('../../src/store/backup.ts')
  const get = IDBObjectStore.prototype.getAll
  const broken = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...a) {
    if (this.name === 'books') throw new Error('busy')
    return get.apply(this, a)
  })
  await tab.start()
  await expect(backup.makeBackup()).rejects.toThrow()
  expect(tab.useStore.getState().storage).not.toBe('ok')
  broken.mockRestore()
  expect(main(await unzip(await backup.makeBackup())).texts).toHaveLength(1)
})

test.each(['cross', 'missing', 'unlisted', 'swapped', 'edition', 'orphan', 'covers', 'texts', 'offset'])('keeps the rest and explains a broken link: %s', async (kind) => {
  const a = await add('Lake'), b = await add('Brook')
  const f = await unzip(await makeBackup()), j = main(f)
  const p = j.doc.pieces[a.post]!
  if (kind === 'cross') p.lineIds = [b.line]
  if (kind === 'missing') p.lineIds = ['gone']
  if (kind === 'unlisted') j.doc.books[a.id]!.pieceIds = []
  if (kind === 'swapped') f[`texts/${a.id}.json`] = f[`texts/${b.id}.json`]!
  if (kind === 'edition') j.doc.books[a.id]!.edition++
  if (kind === 'orphan') j.doc.lines[a.line]!.bookId = 'gone'
  if (kind === 'covers') j.covers.push('gone')
  if (kind === 'texts') j.texts.push('gone')
  if (kind === 'offset') j.doc.lines[a.line]!.start++
  f['backup.json'] = strToU8(JSON.stringify(j))
  await deleteEverything()
  let question = ''
  const result = await restoreBackup(repack(f), async (_, more) => { question = more.join(' '); return true })
  expect(result.ok).toBe(true)
  expect(doc().pieces[b.post]).toEqual(j.doc.pieces[b.post])
  expect(doc().books[b.id]?.hasText).toBe(true)
  if (kind === 'covers' || kind === 'texts') {
    // A stale entry in a list of files, with no book or file, costs the author nothing.
    expect(question).toBe('')
    expect(doc().books[a.id]?.hasText).toBe(true)
    return
  }
  expect(question).toContain('Lake')
  expect(result.ok && result.notes?.join(' ')).toContain('Lake')
  if (kind === 'cross' || kind === 'missing' || kind === 'orphan') {
    expect(doc().pieces[a.post]).toBeUndefined()
    expect(doc().books[a.id]?.pieceIds).toEqual([])
  }
  if (kind === 'unlisted') expect(doc().books[a.id]?.pieceIds).toEqual([a.post])
  if (kind === 'offset') expect(doc().lines[a.line]).toMatchObject({ start: 0, end: 0, words: j.doc.lines[a.line]!.words })
  if (kind === 'swapped' || kind === 'edition') expect(doc().books[a.id]?.hasText).toBe(false)
})

test('missing is not damaged', async () => {
  const { id } = await add('Lake')
  await putCover('red', new Blob([new Uint8Array([255, 216, 1])]))
  editBook(id, { cover: 'red' })
  const f = await unzip(await makeBackup())
  delete f['covers/red']
  expect(await restoreBackup(repack(f))).toMatchObject({ ok: true, notes: [expect.stringContaining('missing')] })
})

test('marks found without a manuscript keep their own words and get named before replacement', async () => {
  const id = await addBook(wind('east')), east = await makeBackup()
  await replaceText(id, wind('west'))
  const at = bookOf(id)!.text.indexOf('west')
  const l = addLine(id, at, at + 4)
  const f = await unzip(await makeBackup())
  delete f[`texts/${id}.json`]
  await deleteEverything()
  await restoreBackup(repack(f))
  let question = ''
  await restoreBackup(east, async (_, more) => { question = more.join(' '); return true })
  expect(showLine(doc().lines[l]!, bookOf(id)).text).toBe('west')
  expect(question).toContain('west')
})

test('the first difference in long settings is visible', async () => {
  const base = 'https://example.com/' + 'r'.repeat(130)
  await saveSettings({ website: base + 'one' })
  const zip = await makeBackup()
  await saveSettings({ website: base + 'two' })
  let question = ''
  await restoreBackup(zip, async (_, more) => { question = more.join(' '); return false })
  expect(question).toMatch(/two.*one/)
})

test('a restore puts back a file even if its twin is still open in this tab', async () => {
  const { id } = await add('Lake')
  const zip = await makeBackup()
  await (await db()).clear('texts')
  expect(await restoreBackup(zip)).toEqual({ ok: true, books: 1 })
  expect(await (await db()).get('texts', `${id}:1`)).toEqual(wind('Lake').text)
})

test('Undo of a restore changes only its own settings, even without a tab message', async () => {
  vi.stubGlobal('navigator', { locks: { request: (_: string, options: { ifAvailable?: boolean }, f: (lock: object) => Promise<void>) => options.ifAvailable && f({}) } })
  await start()
  await add('Lake')
  const zip = await makeBackup()
  await saveSettings({ pen: 'Here' })
  await restoreBackup(zip)
  await setMeta('settings', { ...useStore.getState().settings, website: 'example.com' })
  undo()
  await flush()
  expect(await (await db()).get('meta', 'settings')).toMatchObject({ pen: 'Here', website: 'example.com' })
})

test.each(['move', 'delete'])('series posts stop pointing to a former book after %s', async (way) => {
  const a = await add('Lake'), b = await add('Brook')
  moveBook(b.id, doc().books[a.id]!.seriesId)
  const p = keepPiece(freshPiece(doc().books[a.id]!, 'seriesLines', 'carousel', [a.line, b.line]))
  if (way === 'move') moveBook(b.id, null)
  else removeBook(b.id)
  const copy = await makeBackup()
  expect(main(await unzip(copy)).doc.pieces[p.id]!.lineIds).toEqual([a.line])
  expect((await restoreBackup(copy)).ok).toBe(true)
})

test('twenty fresh captions during restore end the questions without a write', async () => {
  const { post } = await add('Lake')
  const zip = await makeBackup()
  editPiece(post, { caption: 'Now' })
  let n = 0
  const result = await restoreBackup(zip, async () => {
    await (await db()).put('pieces', { ...doc().pieces[post]!, caption: String(++n) }, post)
    return true
  })
  expect(result).toMatchObject({ ok: false, says: expect.stringMatching(/keeps changing.*Nothing was changed/) })
  expect((await (await db()).get('pieces', post))?.caption).toBe('20')
})

test('a large file may be a backup, even if it cannot be opened', async () => {
  const file = new Blob()
  Object.defineProperty(file, 'size', { value: 501 * 1024 * 1024 })
  expect(await restoreBackup(file)).toMatchObject({ ok: false, says: expect.stringMatching(/500 MB.*not opened/) })
})

test.each(['deleted', 'moved', 'scene'])('a post keeps its caption and remaining line: %s', async (way) => {
  const a = await add('Lake'), b = await add('Brook')
  const f = await unzip(await makeBackup()), j = main(f)
  Object.assign(j.doc.pieces[a.post]!, { caption: 'Still here', kind: way === 'scene' ? 'scene' : 'seriesLines', lineIds: [a.line, way === 'moved' ? b.line : 'gone'] })
  f['backup.json'] = strToU8(JSON.stringify(j))
  await deleteEverything()
  let question = ''
  const result = await restoreBackup(repack(f), async (_, more) => { question = more.join(' '); return true })
  if (way === 'scene') {
    expect(result).toMatchObject({ ok: true, books: 2, notes: [expect.stringContaining('Lake')] })
    expect(question).toBe(result.ok && result.notes?.join(' '))
  } else {
    // The old series drawing already skipped the missing or moved book.
    expect(result).toEqual({ ok: true, books: 2 })
    expect(question).toBe('')
  }
  expect(doc().pieces[a.post]).toMatchObject({ lineIds: [a.line], caption: 'Still here' })
})

test('on opening an old shelf, an unlisted post comes last, once, with notice', async () => {
  const a = await add('Lake')
  const b = doc().books[a.id]!
  const d = await db()
  await d.put('books', { ...b, pieceIds: [] }, b.id)
  const tab = await fresh()
  expect(tab.useStore.getState().doc.books[b.id]?.pieceIds).toEqual([a.post])
  expect(tab.useStore.getState().toast?.text).toContain('Lake')
  expect((await d.get('books', b.id))?.pieceIds).toEqual([a.post])
  expect(main(await unzip(await tab.makeBackup())).doc.books[b.id]?.pieceIds).toEqual([a.post])
})

test('a bad picture in the finished ZIP is named on the page and inside it', async () => {
  const { id } = await add('Brook')
  await putCover('bad', new Blob(['not a picture']))
  editBook(id, { cover: 'bad' })
  const missing: string[] = []
  const f = await unzip(await makeBackup((x) => missing.push(x)))
  expect(missing).toEqual(['the cover of “Brook”'])
  expect(strFromU8(f['READ-ME.txt']!)).toContain(missing[0])
})

test.each(['marks', 'posts', 'old texts', 'old marks'])('swapped %s never move the words under another title', async (way) => {
  const a = await add('Lake'), b = await add('Brook')
  const f = await unzip(await makeBackup()), j = main(f)
  if (way.startsWith('old')) {
    Reflect.deleteProperty(j, 'checks')
    Reflect.deleteProperty(j, 'owners')
  }
  if (way === 'old texts') {
    const x = `texts/${a.id}.json`, y = `texts/${b.id}.json`
    ;[f[x], f[y]] = [f[y]!, f[x]!]
  } else for (const [x, y] of [[a, b], [b, a]] as const) {
    if (way.endsWith('marks')) j.doc.lines[x.line]!.bookId = y.id
    else j.doc.pieces[x.post]!.bookId = y.id
  }
  f['backup.json'] = strToU8(JSON.stringify(j))
  await deleteEverything()
  const result = await restoreBackup(repack(f))
  expect(result.ok && result.notes?.join(' ')).toMatch(/Lake/)
  expect(result.ok && result.notes?.join(' ')).toMatch(/Brook/)
  for (const x of [a, b]) {
    expect(doc().books[x.id]?.hasText).toBe(way !== 'old texts')
    expect(doc().lines[x.line]?.bookId ?? x.id).toBe(x.id)
    expect(doc().pieces[x.post]?.bookId ?? x.id).toBe(x.id)
  }
})

test('a conversation loses its last line, not the hand-written caption', async () => {
  const a = await add('Brook')
  const f = await unzip(await makeBackup()), j = main(f)
  Object.assign(j.doc.pieces[a.post]!, { kind: 'scene', lineIds: ['gone'], caption: 'A hundred boats.' })
  f['backup.json'] = strToU8(JSON.stringify(j))
  await deleteEverything()
  const result = await restoreBackup(repack(f))
  expect(result.ok && result.notes?.join()).toContain('kept in Lines')
  expect(doc().books[a.id]?.pieceIds).toEqual([])
  expect(Object.values(doc().lines)).toContainEqual(expect.objectContaining({ source: 'own', words: 'A hundred boats.', bookId: a.id }))
  const again = await makeBackup()
  await deleteEverything()
  expect(await restoreBackup(again)).toEqual({ ok: true, books: 1 })
  expect(Object.values(doc().lines).filter((l) => l.words === 'A hundred boats.')).toHaveLength(1)
})

test('one bad caption costs one post, named once, even in the writer’s check', async () => {
  const a = await add('Brook')
  await (await db()).put('pieces', { ...doc().pieces[a.post]!, caption: 7 as unknown as string }, a.post)
  const missing: string[] = []
  const zip = await makeBackup((x) => missing.push(x))
  expect(missing).toEqual(['a post in “Brook”'])
  expect(strFromU8((await unzip(zip))['READ-ME.txt']!)).toContain('a post in “Brook”')
  await deleteEverything()
  const result = await restoreBackup(zip)
  expect(result.ok && result.notes?.join()).toContain('1 thing in this backup')
  expect(doc().books[a.id]?.pieceIds).toEqual([])
  expect(doc().lines[a.line]?.bookId).toBe(a.id)
})

test('opening twice recovers a loose caption only once, including in the next backup', async () => {
  const a = await add('Brook'), d = await db()
  await d.put('books', { ...doc().books[a.id]!, pieceIds: [] }, a.id)
  await d.put('pieces', { ...doc().pieces[a.post]!, lineIds: ['gone'], caption: 'A loose caption.' }, a.post)
  const tab = await fresh()
  expect(tab.useStore.getState().toast?.text).toContain('kept in Lines')
  await tab.reload()
  const missing: string[] = []
  const copy = main(await unzip(await tab.makeBackup((x) => missing.push(x)))).doc
  expect(Object.values(copy.lines).filter((l) => l.words === 'A loose caption.')).toHaveLength(1)
  expect(copy.pieces[a.post]).toBeUndefined()
  expect(missing).toEqual([])
})

test('sharing a first line does not hide a swap of older manuscripts', async () => {
  const a = await add('Lake'), b = await add('Brook')
  for (const x of [a, b]) {
    const text = bookOf(x.id)!.text
    addLine(x.id, 0, text.indexOf('wind') + 4)
  }
  const f = await unzip(await makeBackup()), j = main(f)
  Reflect.deleteProperty(j, 'checks')
  Reflect.deleteProperty(j, 'owners')
  f['backup.json'] = strToU8(JSON.stringify(j))
  const x = `texts/${a.id}.json`, y = `texts/${b.id}.json`
  ;[f[x], f[y]] = [f[y]!, f[x]!]
  await deleteEverything()
  const result = await restoreBackup(repack(f))
  expect(result.ok).toBe(true)
  for (const book of [a, b]) {
    expect(doc().books[book.id]?.hasText).toBe(false)
    expect(doc().lines[book.line]?.bookId).toBe(book.id)
    expect(result.ok && result.notes?.join()).toContain(doc().books[book.id]!.title)
  }
})

test('a pair of swapped cover files costs neither book', async () => {
  const a = await add('Lake'), b = await add('Brook')
  for (const [i, book] of [a, b].entries()) {
    await putCover(book.id, new Blob([new Uint8Array([255, 216, i])]))
    editBook(book.id, { cover: book.id })
  }
  const f = await unzip(await makeBackup())
  const x = `covers/${a.id}`, y = `covers/${b.id}`
  ;[f[x], f[y]] = [f[y]!, f[x]!]
  await deleteEverything()
  const result = await restoreBackup(repack(f))
  expect(result.ok && result.books).toBe(2)
  for (const book of [a, b]) {
    expect(result.ok && result.notes?.join()).toContain(doc().books[book.id]!.title)
    expect(doc().books[book.id]!.cover).toBeUndefined()
  }
})

test.each(['video', 'carousel', 'graphic'] as const)('opening keeps what every post and draft draws: %s', async (format) => {
  const a = await add('Lake'), b = doc().books[a.id]!
  const other = addLine(a.id, 1, 5)
  for (const kind of ['line', 'scene', 'trope', 'seriesOrder', 'seriesLines'] as const) {
    for (const listed of [true, false]) {
      const p = freshPiece(b, kind, format, kind === 'line' ? [a.line] : kind === 'scene' ? [a.line, other] : [])
      if (listed) p.id = 'listed'
      if (kind === 'trope') p.hook = 'One more storm.'
      const before = { ...doc(), pieces: { ...doc().pieces, [p.id]: p }, books: { [a.id]: { ...b, pieceIds: listed ? [p.id, a.post] : [a.post] } } }
      const issues: string[] = [], after = tidyDoc(before, issues)
      expect(after, kind).toEqual(before)
      expect(issues).toEqual([])
      expect(compose(after.pieces[p.id]!, { doc: after, book: bookOf, credit: false })).toEqual(compose(p, { doc: before, book: bookOf, credit: false }))
    }
  }
})

test('a line draws the first usable choice and a conversation draws repeated turns', async () => {
  const a = await add('Lake'), other = addLine(a.id, 1, 5)
  for (const kind of ['line', 'scene'] as const) {
    const p = { ...doc().pieces[a.post]!, kind, lineIds: [a.line, other, a.line] }
    const before = { ...doc(), pieces: { [a.post]: p } }, after = tidyDoc(before)
    expect(after.pieces[a.post]?.lineIds).toEqual(kind === 'line' ? [a.line] : p.lineIds)
    expect(compose(after.pieces[a.post]!, { doc: after, book: bookOf, credit: false })).toEqual(compose(p, { doc: before, book: bookOf, credit: false }))
  }
})

test.each(['move', 'delete', 'unmark'])('a series fills itself in, even after its only choice goes: %s', async (way) => {
  const id = await addBook(wind('east')), b = doc().books[id]!
  const second = await addBook(wind('west'), b.seriesId)
  const p = keepPiece({ ...freshPiece(b, 'seriesLines', 'video', []), pace: 2, caption: 'Two winds.' })
  const auto = keepPiece(freshPiece(b, 'seriesLines', 'carousel', []))
  await flush()
  const tab = await fresh()
  expect(tab.useStore.getState().doc.pieces[p.id]).toEqual(p)
  const other = addLine(second, 0, 8)
  editPiece(p.id, { lineIds: [other] })
  const line = addLine(id, 0, 8)
  if (way === 'move') moveBook(second, null)
  else if (way === 'delete') removeBook(second)
  else removeLine(other)
  expect(doc().pieces[p.id]).toEqual(p)
  undo()
  expect(doc().pieces[p.id]?.lineIds).toEqual([other])
  const missing: string[] = [], file = await makeBackup((s) => missing.push(s))
  expect(missing).toEqual([])
  await deleteEverything()
  expect(await restoreBackup(file)).toEqual({ ok: true, books: 2 })
  const opened = await fresh(), d = opened.useStore.getState().doc
  expect(d.books[id]?.pieceIds).toEqual([p.id, auto.id])
  expect(d.pieces[p.id]).toEqual({ ...p, lineIds: [other] })
  expect(captionFor(d.pieces[p.id]!, d, opened.bookOf)).toBe('Two winds.')
  expect(linesIn(auto, d).map((l) => l.id)).toEqual([line, other])
  for (const l of linesIn(auto, d)) expect(captionFor(auto, d, opened.bookOf)).toContain(showLine(l, opened.bookOf(l.bookId)).text)
})

test('a repair refused at its second write stays in this tab until all of it fits', async () => {
  const a = await add('Lake'), b = await add('Brook'), d = await db()
  for (const x of [a, b]) await d.put('books', { ...doc().books[x.id]!, pieceIds: [] }, x.id)
  const raw = await d.getAll('books'), put = IDBObjectStore.prototype.put
  let n = 0
  const refuse = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    if (this.name === 'books' && ++n % 2 === 0) throw new DOMException('full', 'QuotaExceededError')
    return put.apply(this, args)
  })
  const tab = await fresh()
  expect(tab.useStore.getState().storage).toBe('full')
  for (const x of [a, b]) expect(tab.useStore.getState().doc.books[x.id]?.pieceIds).toEqual([x.post])
  expect(await d.getAll('books')).toEqual(raw)
  await tab.flush()
  expect(await d.getAll('books')).toEqual(raw)
  refuse.mockRestore()
  await tab.flush()
  expect(tab.useStore.getState().storage).toBe('ok')
  for (const x of [a, b]) expect((await d.get('books', x.id))?.pieceIds).toEqual([x.post])
})

test('twenty repairs name each book once and count the posts', async () => {
  const d = await db()
  for (const name of ['Brook', 'Lake']) {
    const a = await add(name)
    for (let i = 0; i < 10; i++) {
      const id = `${name}-${i}`
      await d.put('pieces', { ...doc().pieces[a.post]!, id }, id)
    }
  }
  const tab = await fresh(), note = tab.useStore.getState().toast!.text
  expect(note.length).toBeLessThan(150)
  expect(note).toContain('20 graphics')
  for (const name of ['Brook', 'Lake']) expect(note.split(name)).toHaveLength(2)
})

test('a short opening note points to every repair, including the last', async () => {
  const a = await add('Brook'), d = await db()
  for (let i = 0; i < 20; i++) {
    const id = `mark-${i}`
    await d.put('lines', { ...doc().lines[a.line]!, id, words: `The river at mile ${i}.` }, id)
  }
  const tab = await fresh(), state = tab.useStore.getState()
  expect(state.toast?.text).toContain('Shelf under Backup')
  expect(state.repairNote).toContain('20 lines kept as marked')
  for (let i = 0; i < 20; i++) expect(state.repairNote).toContain(`The river at mile ${i}.`)
})

test.each(['paste', 'old backup'])('a series keeps its first line when two arrive together: %s', async (way) => {
  const id = await addBook(wind('east'))
  const post = keepPiece(freshPiece(doc().books[id]!, 'seriesLines', 'video', []))
  vi.spyOn(Date, 'now').mockReturnValue(1000)
  const first = addOwnLine(id, 'First to the river.'), second = addOwnLine(id, 'Last to the sea.')
  vi.restoreAllMocks()
  const f = await unzip(await makeBackup()), j = main(f)
  if (way === 'old backup') {
    // ZIP order is known, but browser storage will read these in the opposite order.
    j.doc.lines = { zz: { ...j.doc.lines[first]!, id: 'zz', createdAt: 1000 }, aa: { ...j.doc.lines[second]!, id: 'aa', createdAt: 1000 } }
    Reflect.deleteProperty(j, 'owners')
    f['backup.json'] = strToU8(JSON.stringify(j))
  } else expect(j.doc.lines[first]!.createdAt).toBeLessThan(j.doc.lines[second]!.createdAt)
  await deleteEverything()
  expect(await restoreBackup(repack(f))).toEqual({ ok: true, books: 1 })
  const tab = await fresh()
  expect(linesIn(post, tab.useStore.getState().doc)[0]?.words).toBe('First to the river.')
})
