import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { savedAsIs, stampOf } from '../../src/kit/ready.ts'
import type { LookSettings } from '../../src/scene/types.ts'
import { addBook, addEmptyBook, addLine, addOwnLine, editBook, editLine, editPiece, editSeries, keepPiece, linePiece, markMade, moveBook, removeBook, replaceText, reorderBook, setLook } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db } from '../../src/store/db.ts'
import { EMPTY, type BookRec, type Doc, type Line, type Mix, type Piece, type Series, type Settings } from '../../src/store/model.ts'
import { bookOf, commit, coverBlob, deleteEverything, flush, loadText, note, putCover, putText, reload, saveSettings, start, textKey, undo, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'
import type { BookText } from '../../src/text/types.ts'

/** What a backup holds comes back the same, and what it does not hold never takes anything away here. */

const doc = () => useStore.getState().doc
const novel = (who: string) => openPasted(Array.from({ length: 6 }, (_, n) => `Chapter ${n + 1}\n\nThe rain had been at the window for days.\n\n${who} counted ${n + 2} lamps that night.`).join('\n\n'))
const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); if (s < 0) throw new Error(words); return addLine(id, s, s + words.length) }
const files = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()))
const zipOf = (f: Record<string, Uint8Array>) => new Blob([zipSync(f) as Uint8Array<ArrayBuffer>])
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
/** The same backup with its list of records changed by hand. */
const edited = async (b: Blob, change: (d: Doc) => void) => { const f = await files(b); const j = JSON.parse(strFromU8(f['backup.json']!)) as { doc: Doc }; change(j.doc); return zipOf({ ...f, 'backup.json': strToU8(JSON.stringify(j)) }) }
const damaged = async (b: Blob, id: string) => zipOf({ ...(await files(b)), [`texts/${id}.json`]: strToU8('{"par') })
/** Answers the question, and keeps what was asked. */
const answers = (yes: boolean) => { const asked: { titles: string[]; more: string[] }[] = []; return { asked, ask: async (titles: string[], more: string[] = []) => { asked.push({ titles, more }); return yes } } }
const never = async () => { throw new Error('asked') }

beforeEach(async () => { await deleteEverything() })

describe('breaks set by hand', () => {
  const post = async (breaks: number[]) => {
    const id = await addBook(novel('Ines'))
    const l = mark(id, 'Ines counted 2 lamps that night.')
    const p = keepPiece(linePiece(doc(), doc().lines[l]!))
    editPiece(p.id, { breaks: { [l]: breaks } }, 'Move a break')
    return { id, l, p: p.id }
  }

  test.each([['moved', [4]], ['split', [2, 4]], ['all removed', []]])('a backup brings them back: %s', async (_, breaks) => {
    const { l, p } = await post(breaks)
    const file = await makeBackup()
    await deleteEverything()
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 1 })
    await reload()
    expect(doc().pieces[p]!.breaks).toEqual({ [l]: breaks })
  })

  test('a backup made by version 1.1.1 with moved and removed breaks brings them back', async () => {
    let want: Record<string, Record<string, number[]>> = {}
    const file = await edited(new Blob([readFileSync('tests/fixtures/backup-1.1.1.zip')]), (d) => {
      const posts = Object.values(d.pieces).filter((p) => p.lineIds.length)
      expect(posts.length).toBeGreaterThan(1)
      posts.forEach((p, n) => { p.breaks = { [p.lineIds[0]!]: n % 2 ? [] : [3] } })
      want = Object.fromEntries(Object.values(d.pieces).map((p) => [p.id, p.breaks]))
    })
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 2 })
    expect(Object.fromEntries(Object.values(doc().pieces).map((p) => [p.id, p.breaks]))).toEqual(want)
  })

  test('an older backup goes over a shelf that holds a moved break, and Undo brings the break back', async () => {
    const { l, p } = await post([4])
    editPiece(p, { breaks: {} }, 'Back to natural breaks')
    const old = await makeBackup()
    editPiece(p, { breaks: { [l]: [2] } }, 'Move a break')
    const { asked, ask } = answers(true)
    expect(await restoreBackup(old, ask)).toEqual({ ok: true, books: 1 })
    expect(asked).toHaveLength(1)
    expect(doc().pieces[p]!.breaks).toEqual({})
    undo()
    expect(doc().pieces[p]!.breaks).toEqual({ [l]: [2] })
  })

  test('breaks that make no sense cost only that post, with the reason', async () => {
    const { l, p } = await post([4])
    const good = await makeBackup()
    const before = copy(doc())
    const tries: [string, unknown][] = [
      ['odd places', { [l]: [3, 0, -2, 1.5, '4', null, 5] }], ['no list', { [l]: { 0: 4 } }], ['a word', { [l]: 'four' }],
      ['an odd name beside a good one', { '../x': [1], [l]: [4] }], ['a list in place of the table', [4]], ['a number in place of the table', 7], ['missing', undefined],
    ]
    for (const [name, breaks] of tries) {
      const file = await edited(good, (d) => { (d.pieces[p] as unknown as Record<string, unknown>).breaks = breaks })
      const no = answers(false)
      expect(await restoreBackup(file, no.ask), name).toEqual({ ok: false, says: 'Nothing was changed.' })
      expect(no.asked[0]?.more.join()).toContain('the breaks')
      expect(copy(doc()), name).toEqual(before)
      await deleteEverything()
      expect(await restoreBackup(file)).toMatchObject({ ok: true, books: 1, notes: no.asked[0]!.more })
      expect(doc().pieces[p]).toBeUndefined()
      expect(doc().lines[l]).toEqual(before.lines[l])
      await restoreBackup(good)
    }
  })

  test('any number of breaks comes back', async () => {
    const many = Array.from({ length: 150 }, (_, n) => n + 1)
    const { l, p } = await post(many)
    const file = await makeBackup()
    await deleteEverything()
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1 })
    expect(doc().pieces[p]!.breaks).toEqual({ [l]: many })
  })
})

describe('a backup holds every field', () => {
  // Required: a new field in the model does not compile here until it has a value. The list read from the source below says it too.
  const settings: Required<LookSettings> = { lettering: 2, pace: 0, place: 'lower', ground: 2, varied: true }
  const mix: Required<Mix> = { ground: 1, place: 2, placed: true }
  const long = 'A long sentence about the sea. '.repeat(1500).trim()
  const series: Required<Series> = { id: 'series-one', name: 'The Lamp Books', look: 'thorn', settings, endCard: false, same: true, bookIds: ['book-two', 'book-one'], sample: true }
  const book = (id: string): Required<BookRec> => ({
    id, seriesId: 'series-one', title: `T${id}`.padEnd(200, 't'), pen: 'P'.repeat(120), accent: '#a1b2c3', cover: `cover-${id}`, coverColors: ['#a1b2c3', '#102030'], note: 'N'.repeat(60), where: 'W'.repeat(200), tags: '#'.repeat(400),
    scope: 'whole', words: 12, edition: 3, hasText: true, pieceIds: [], startDate: '2027-02-03', everyDays: 5, sample: 'heights', named: true, whereAsked: true,
  })
  const line: Required<Line> = { id: 'line-one', bookId: 'book-one', source: 'own', start: 3, end: 9, words: long, was: `“${long}”`, quotes: 'close', capitals: true, mood: 'danger', lateCleared: true, note: 'retyped', near: 41, stress: [0, 2], aside: true, createdAt: 1_790_000_000_123 }
  const piece: Required<Piece> = {
    id: 'piece-one', bookId: 'book-one', kind: 'scene', format: 'carousel', size: 'square', lineIds: ['line-two', 'line-one'], breaks: { 'line-one': [2, 5], 'line-two': [] }, swapped: ['line-two'], hook: 'H'.repeat(160), tropes: ['Enemies', 'One bed', 't'.repeat(60)], pace: 2, mix,
    seed: 2 ** 31 - 1, caption: long, madeAt: 1_790_000_000_456, madeOf: 'abc-123xyz', place: 4,
  }
  const own: Required<Settings> = { id: 'settings', pen: 'S'.repeat(120), website: 'V'.repeat(200), note: 'E'.repeat(60), textSize: 2, overlay: true, credit: true }
  const full: Required<Doc> = {
    series: { 'series-one': series, 'series-two': { ...series, id: 'series-two', look: 'signal', bookIds: ['book-three'] } },
    books: {
      'book-one': { ...book('book-one'), pieceIds: ['piece-two', 'piece-one'] }, 'book-two': { ...book('book-two'), sample: 'jane' },
      'book-three': { ...book('book-three'), seriesId: 'series-two' },
    },
    lines: { 'line-one': line, 'line-two': { ...line, id: 'line-two', source: 'book', mood: 'swoon', note: 'yours', quotes: 'printed', stress: [] } },
    pieces: {
      'piece-one': piece, 'piece-two': { ...piece, id: 'piece-two', kind: 'trope', format: 'graphic', size: 'wide', lineIds: [] },
      'piece-three': { ...piece, id: 'piece-three', kind: 'seriesLines', size: 'feed' }, 'piece-four': { ...piece, id: 'piece-four', kind: 'seriesOrder', lineIds: [] },
    },
    shelf: ['series-two', 'series-one'],
  }
  const text: Required<BookText> = {
    paras: [{ t: 'Chapter One', h: true, i: [[0, 7]] }, { t: 'The rain had been at the window for days.', i: [[4, 8], [9, 12]] }],
    chapters: [{ id: 'ch-1', title: 'Chapter One', start: 0, kind: 'story' }, { id: 'ch-2', title: 'Thanks', start: 1, kind: 'other' }],
  }

  /** The fields of a record as its source names them. */
  const fieldsOf = (file: string, name: string): string[] => {
    const body = new RegExp(`export interface ${name}(?: extends \\w+)? \\{\\n([\\s\\S]*?)\\n\\}`).exec(readFileSync(file, 'utf8'))![1]!
    return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!)
  }

  test('no field of the model is left out of this test', () => {
    const model = 'src/store/model.ts'
    const all: [string, string[], object][] = [
      ['Series', fieldsOf(model, 'Series'), series], ['BookRec', fieldsOf(model, 'BookRec'), book('x')], ['Line', [...fieldsOf(model, 'Line'), ...fieldsOf('src/text/shown.ts', 'LineRef')], line],
      ['Mix', fieldsOf(model, 'Mix'), mix], ['Piece', fieldsOf(model, 'Piece'), piece], ['Settings', fieldsOf(model, 'Settings'), own], ['Doc', fieldsOf(model, 'Doc'), full], ['LookSettings', fieldsOf('src/scene/types.ts', 'LookSettings'), settings],
      ['BookText', fieldsOf('src/text/types.ts', 'BookText'), text], ['Para', fieldsOf('src/text/types.ts', 'Para'), text.paras[0]!], ['Chapter', fieldsOf('src/text/types.ts', 'Chapter'), text.chapters[0]!],
    ]
    for (const [name, fields, record] of all) {
      expect(fields.length, name).toBeGreaterThan(1)
      expect(Object.keys(record).sort(), name).toEqual([...fields].sort())
    }
    // Every record type of the model is in the list above.
    const records = [...readFileSync(model, 'utf8').matchAll(/^export interface (\w+)/gm)].map((m) => m[1]!)
    expect(records.filter((r) => !all.some(([name]) => name === r))).toEqual([])
  })

  test('each one comes back in an empty browser as it was', async () => {
    const picture = { 'cover-book-one': [0x89, 0x50, 1, 2, 3], 'cover-book-two': [0xff, 0xd8, 4, 5], 'cover-book-three': [0xff, 0xd8, 6] }
    for (const id of Object.keys(full.books)) await putText(id, 3, text)
    for (const [key, bytes] of Object.entries(picture)) await putCover(key, new Blob([new Uint8Array(bytes)], { type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }))
    note(() => copy(full))
    await saveSettings(own)
    await flush()
    const file = await makeBackup()
    await deleteEverything()
    expect(doc()).toEqual(EMPTY)
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 3 })
    await reload()
    const now = useStore.getState()
    expect(now.doc).toEqual(full)
    expect(now.settings).toEqual(own)
    for (const id of Object.keys(full.books)) expect(await (await db()).get('texts', textKey(id, 3)), id).toEqual(text)
    for (const [key, bytes] of Object.entries(picture)) {
      const b = (await coverBlob(key))!
      expect([...new Uint8Array(await b.arrayBuffer())], key).toEqual(bytes)
      expect(b.type, key).toBe(bytes[0] === 0x89 ? 'image/png' : 'image/jpeg')
    }
    // And the same backup once more changes nothing, so nothing is asked.
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 3 })
    expect(useStore.getState().doc).toEqual(full)
  })
})

describe('one manuscript in the backup is damaged and the book is here', () => {
  /** Everything about one book: its record, its series, its lines and posts, and its place on the shelf. */
  const all = (id: string, d = doc()) => copy([d.books[id], d.series[d.books[id]!.seriesId], Object.values(d.lines).filter((l) => l.bookId === id), Object.values(d.pieces).filter((p) => p.bookId === id)])
  const two = async (together: boolean) => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'), together ? doc().books[a]!.seriesId : undefined)
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    mark(a, 'Ines counted 2 lamps that night.')
    const l = mark(b, 'Tomas counted 3 lamps that night.')
    await putCover('cover-b', new Blob([new Uint8Array([0xff, 0xd8, 1])]))
    editBook(b, { cover: 'cover-b' })
    const p = keepPiece(linePiece(doc(), doc().lines[l]!, 'graphic')).id
    return { a, b, l, p }
  }
  const KEPT = 'The manuscript of “Second Lamp” is not whole in this backup, so your copy here was not changed.'
  /** Other work on the book since the backup, in every part of it. */
  const work = async ({ b, l, p }: { b: string; l: string; p: string }) => {
    const s = doc().books[b]!.seriesId
    setLook(s, { look: 'burn', settings: { lettering: 2, pace: 0, place: 'lower', ground: 1 }, endCard: false })
    editSeries(s, { name: 'Lamps', same: true })
    editLine(l, { mood: 'heat' })
    editPiece(p, { caption: 'By hand' })
    await putCover('cover-new', new Blob([new Uint8Array([0xff, 0xd8, 2])]))
    editBook(b, { cover: 'cover-new', accent: '#112233' })
  }

  test('in a series of its own, nothing about it changes, and nothing is asked', async () => {
    const w = await two(false)
    const file = await damaged(await makeBackup(), w.b)
    await work(w)
    await saveSettings({ credit: true })
    const [before, shelf] = [all(w.b), doc().shelf]
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1, notes: [KEPT, 'Your settings stay as they are here, because a book stays as it is. Credit to Pullquill: on here, off in the backup.'] })
    expect(all(w.b)).toEqual(before)
    expect(doc().shelf).toEqual(shelf)
    // The credit is drawn on its posts too, so the settings stay with the book.
    expect(useStore.getState().settings.credit).toBe(true)
    await flush()
    await reload()
    expect(all(w.b)).toEqual(before)
  })

  test('the order of the shelf stays', async () => {
    const w = await two(false)
    const file = await damaged(await makeBackup(), w.b)
    commit('x', (d) => ({ ...d, shelf: [...d.shelf].reverse() }))
    const { shelf } = doc()
    await restoreBackup(file, never)
    expect(doc().shelf).toEqual(shelf)
  })

  test('another book of its series goes back without the series, and the question and the note say so', async () => {
    const w = await two(true)
    editBook(w.a, { pen: 'Old Name' })
    const file = await damaged(await makeBackup(), w.b)
    await work(w)
    reorderBook(doc().books[w.b]!.seriesId, w.b, -1)
    editBook(w.a, { pen: 'New Name' })
    const before = all(w.b)
    const SHARED = '“First Lamp” shares a series with “Second Lamp”, so the series stays as it is here, with its look and order.'
    const no = answers(false)
    expect(await restoreBackup(file, no.ask)).toEqual({ ok: false, says: 'Nothing was changed.' })
    expect(no.asked).toEqual([{ titles: ['First Lamp'], more: ['“Second Lamp” stays as it is here, because its manuscript is not whole in this backup.', SHARED] }])
    expect(await restoreBackup(file, answers(true).ask)).toEqual({ ok: true, books: 1, notes: [KEPT, SHARED] })
    expect(all(w.b)).toEqual(before)
    expect(doc().books[w.a]!.pen).toBe('Old Name')
    undo()
    expect(doc().books[w.a]!.pen).toBe('New Name')
    expect(all(w.b)).toEqual(before)
  })

  test('a book of its series that differs only in the look of the series has nothing to ask about', async () => {
    const w = await two(true)
    editBook(w.a, { named: false })
    const file = await damaged(await makeBackup(), w.b)
    setLook(doc().books[w.b]!.seriesId, { look: 'cold' })
    const before = doc()
    expect(await restoreBackup(file, never)).toMatchObject({ ok: true, books: 1 })
    expect(copy(doc())).toEqual(copy(before))
  })

  test('a book of its series that is not here comes back beside it, in a series of its own', async () => {
    const w = await two(true)
    editSeries(doc().books[w.b]!.seriesId, { name: 'Lamps' })
    setLook(doc().books[w.b]!.seriesId, { look: 'porch' })
    const file = await damaged(await makeBackup(), w.b)
    removeBook(w.a)
    setLook(doc().books[w.b]!.seriesId, { look: 'cold' })
    const before = all(w.b)
    const r = await restoreBackup(file, never)
    expect(r).toEqual({ ok: true, books: 1, notes: [KEPT, '“First Lamp” was in a series with “Second Lamp”. It stands by itself now, so that “Second Lamp” stays as it is here.'] })
    expect(all(w.b)).toEqual(before)
    const s = doc().series[doc().books[w.a]!.seriesId]!
    expect(s).toMatchObject({ look: 'porch', name: '', bookIds: [w.a] })
    expect(doc().shelf).toContain(s.id)
    expect(Object.keys(doc().series)).toHaveLength(2)
    // Once more: it has its place now, so nothing moves and nothing is asked.
    const then = copy(doc())
    expect(await restoreBackup(file, never)).toMatchObject({ ok: true, books: 1 })
    expect(copy(doc())).toEqual(then)
  })

  test('moved to another series since then, it stays there, and the old series does not come back empty', async () => {
    const w = await two(true)
    const file = await damaged(await makeBackup(), w.b)
    moveBook(w.b, null)
    setLook(doc().books[w.b]!.seriesId, { look: 'signal' })
    removeBook(w.a)
    const before = all(w.b)
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1, notes: [KEPT] })
    expect(all(w.b)).toEqual(before)
    expect(doc().series[doc().books[w.a]!.seriesId]!.bookIds).toEqual([w.a])
    removeBook(w.a)
    const alone = await addBook(novel('Odile'))
    removeBook(alone)
    for (const s of Object.values(doc().series)) expect(s.bookIds.length).toBeGreaterThan(0)
  })

  test('a whole backup brings that book back to its series, and leaves no empty series behind', async () => {
    const w = await two(true)
    const good = await makeBackup()
    removeBook(w.a)
    await restoreBackup(await damaged(good, w.b), never)
    expect(doc().shelf).toHaveLength(2)
    const s = doc().books[w.b]!.seriesId
    expect(await restoreBackup(good, answers(true).ask)).toEqual({ ok: true, books: 2 })
    expect(Object.keys(doc().series)).toEqual([s])
    expect(doc().shelf).toEqual([s])
    expect(doc().series[s]!.bookIds).toEqual([w.a, w.b])
  })

  test('two books of its series that are not here come back in one series of their own', async () => {
    const w = await two(true)
    const old = doc().books[w.b]!.seriesId
    const c = await addBook(novel('Odile'), old)
    editBook(c, { title: 'Third Lamp' })
    editSeries(old, { name: 'Lamps' })
    const file = await damaged(await makeBackup(), w.b)
    removeBook(w.a)
    removeBook(c)
    const before = all(w.b)
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 2, notes: [KEPT, '“First Lamp” and “Third Lamp” were in a series with “Second Lamp”. They have a series of their own now, so that “Second Lamp” stays as it is here.'] })
    expect(all(w.b)).toEqual(before)
    expect(doc().series[doc().books[w.a]!.seriesId]).toMatchObject({ name: 'Lamps', bookIds: [w.a, c] })
  })

  test('a book that is in another series here by now stays in that one', async () => {
    const w = await two(true)
    const file = await damaged(await makeBackup(), w.b)
    moveBook(w.a, null)
    editBook(w.a, { pen: 'New Name' })
    const [before, home] = [all(w.b), copy(doc().series[doc().books[w.a]!.seriesId])]
    const SAYS = '“First Lamp” stays in the series it is in here, with its look.'
    const { asked, ask } = answers(true)
    expect(await restoreBackup(file, ask)).toEqual({ ok: true, books: 1, notes: [KEPT, SAYS] })
    expect(asked[0]!.more).toContain(SAYS)
    expect(all(w.b)).toEqual(before)
    expect(doc().series[doc().books[w.a]!.seriesId]).toEqual(home)
    expect(doc().books[w.a]!.pen).not.toBe('New Name')
  })

  test('a post of it about the whole series shows the other book, so that is said too', async () => {
    const w = await two(true)
    const post: Piece = { ...linePiece(doc(), doc().lines[w.l]!, 'carousel'), id: 'series-post', kind: 'seriesLines', lineIds: [w.l] }
    keepPiece(post)
    const file = await damaged(await makeBackup(), w.b)
    const { asked, ask } = answers(true)
    // Nothing is different, so there is nothing to say about it.
    expect((await restoreBackup(file, never) as { notes: string[] }).notes.join()).not.toContain('Posts about')
    editBook(w.a, { pen: 'New Name' })
    const r = await restoreBackup(file, ask)
    const SAYS = 'Posts about the whole series show “First Lamp” as in the backup.'
    expect(asked[0]!.more.join()).toContain(SAYS)
    expect((r as { notes: string[] }).notes.join()).toContain(SAYS)
  })

  test('when it is the only book, nothing at all is changed', async () => {
    const w = await two(false)
    removeBook(w.a)
    await saveSettings({ pen: 'Then' })
    const file = await damaged(await makeBackup(), w.b)
    await work(w)
    await saveSettings({ pen: 'Now' })
    const before = doc()
    expect(await restoreBackup(file, never)).toEqual({ ok: false, says: KEPT })
    expect(doc()).toBe(before)
    expect(useStore.getState().settings.pen).toBe('Now')
  })
})

test('a book that is not in the backup but shares a series with one that is, is named in the question', async () => {
  const a = await addBook(novel('Ines'))
  editBook(a, { title: 'First Lamp' })
  const s = doc().books[a]!.seriesId
  const file = await makeBackup()
  const b = await addBook(novel('Tomas'), s)
  editBook(b, { title: 'Second Lamp' })
  setLook(s, { look: 'burn' })
  const MORE = '“Second Lamp” is in the same series as a book in this backup, so the look, name and order of its series go back too.'
  const no = answers(false)
  await restoreBackup(file, no.ask)
  expect(no.asked).toEqual([{ titles: ['First Lamp'], more: [MORE] }])
  expect(doc().series[s]!.look).toBe('burn')
  // Also when the book of the backup is no longer here.
  removeBook(a)
  const again = answers(false)
  await restoreBackup(file, again.ask)
  expect(again.asked).toEqual([{ titles: [], more: [MORE] }])
  expect(doc().series[s]!.look).toBe('burn')
})

describe('the browser no longer has a manuscript', () => {
  const LOST = 'The manuscript of “Second Lamp” is not in this backup. Its marks and captions are back. Open the book and add the file again.'
  const lose = async () => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'))
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    const l = mark(b, 'Tomas counted 3 lamps that night.')
    await flush()
    const whole = await makeBackup()
    // The text never fit, and the tab was closed: only its record is left at the next start.
    await deleteEverything()
    await restoreBackup(whole)
    await (await db()).delete('texts', textKey(b, 1))
    // The start before this one still counts as another open tab here, and only a tab by itself looks for what is gone.
    const alone = vi.spyOn(navigator.locks, 'request').mockImplementation((async (_: string, __: LockOptions, run: LockGrantedCallback<unknown>) => run({ name: '', mode: 'shared' })) as never)
    void start()
    await vi.waitFor(() => expect(doc().books[b]!.hasText).toBe(false))
    alone.mockRestore()
    const missing: string[] = []
    const file = await makeBackup((what) => missing.push(what))
    return { a, b, l, whole, missing, file }
  }

  test('the backup names it, when it is made and in the file', async () => {
    const { missing, file } = await lose()
    expect(missing).toEqual(['the manuscript of “Second Lamp”'])
    expect(strFromU8((await files(file))['READ-ME.txt']!)).toContain('Not in this backup: the manuscript of “Second Lamp”.')
  })

  test('restoring it in an empty browser names it, and a backup made there does too', async () => {
    const { a, b, l, file } = await lose()
    await deleteEverything()
    const yes = answers(true)
    expect(await restoreBackup(file, yes.ask)).toEqual({ ok: true, books: 1, notes: [LOST] })
    expect(yes.asked[0]?.more.join()).toContain('Second Lamp')
    expect((await loadText(a))!.text).toContain('Ines counted')
    expect(doc().lines[l]!.words).toBe('Tomas counted 3 lamps that night.')
    expect(doc().books[b]!.hasText).toBe(false)
    const missing: string[] = []
    await makeBackup((what) => missing.push(what))
    expect(missing).toEqual(['the manuscript of “Second Lamp”'])
  })

  test('it never takes the place of a whole book here, and the question and the note say that', async () => {
    const { a, b, l, whole, file } = await lose()
    await deleteEverything()
    await restoreBackup(whole)
    editLine(l, { mood: 'ache' })
    const before = copy([doc().books[b], doc().lines[l]])
    const KEPT = 'The manuscript of “Second Lamp” is not in this backup, so your copy here was not changed.'
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1, notes: [KEPT] })
    editBook(a, { pen: 'New Name' })
    const { asked, ask } = answers(true)
    expect(await restoreBackup(file, ask)).toEqual({ ok: true, books: 1, notes: [KEPT] })
    expect(asked).toEqual([{ titles: ['First Lamp'], more: ['“Second Lamp” stays as it is here, because its manuscript is not in this backup.'] }])
    expect(copy([doc().books[b], doc().lines[l]])).toEqual(before)
    await flush()
    await reload()
    expect((await loadText(b))!.text).toContain('Tomas counted')
    undo()
  })

  test('a backup of only pasted lines does not take away the manuscript that was added later', async () => {
    const id = addEmptyBook()
    editBook(id, { title: 'Second Lamp' })
    addOwnLine(id, 'Tomas counted 3 lamps that night.')
    const missing: string[] = []
    const file = await makeBackup((what) => missing.push(what))
    // It never had one, so nothing is missing.
    expect(missing).toEqual([])
    await replaceText(id, novel('Tomas'))
    expect(await restoreBackup(file, never)).toEqual({ ok: false, says: 'The manuscript of “Second Lamp” is not in this backup, so your copy here was not changed.' })
    expect(bookOf(id)).not.toBeNull()
    await deleteEverything()
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1 })
  })

  test('a whole backup still brings the manuscript back, after a question', async () => {
    const { b, whole } = await lose()
    const { asked, ask } = answers(true)
    expect(await restoreBackup(whole, ask)).toEqual({ ok: true, books: 2 })
    expect(asked).toEqual([{ titles: ['Second Lamp'], more: [] }])
    expect((await loadText(b))!.text).toContain('Tomas counted')
  })
})

describe('"saved" on a post', () => {
  const source = () => ({ doc: doc(), book: bookOf, credit: useStore.getState().settings.credit })
  /** A post whose file was handed over. Version 1.1.1 did not note what the file showed. */
  const made = async (noted = true) => {
    const id = await addBook(novel('Ines'))
    editBook(id, { title: 'First Lamp' })
    const l = mark(id, 'Ines counted 2 lamps that night.')
    const p = keepPiece(linePiece(doc(), doc().lines[l]!, 'graphic')).id
    if (noted) markMade([{ id: p, of: stampOf(doc().pieces[p]!, source()) }])
    else editPiece(p, { madeAt: 5 }, 'x')
    await flush()
    await reload()
    return { id, l, p, s: doc().books[id]!.seriesId, saved: () => savedAsIs(doc().pieces[p]!, source()) }
  }

  test('is never claimed when nobody noted what the file showed, also not after a backup', async () => {
    const { l, p, saved } = await made(false)
    expect(doc().pieces[p]).not.toHaveProperty('madeOf')
    expect(saved()).toBe(false)
    editLine(l, { source: 'own', words: 'Entirely other words.' })
    const file = await makeBackup()
    await deleteEverything()
    expect(await restoreBackup(file, never)).toMatchObject({ ok: true })
    expect(doc().pieces[p]!.madeAt).toBe(5)
    expect(saved()).toBe(false)
    markMade([{ id: p, of: stampOf(doc().pieces[p]!, source()) }])
    expect(saved()).toBe(true)
  })

  test('stays while the picture would be the same', async () => {
    const { id, l, p, saved } = await made()
    expect(saved()).toBe(true)
    editPiece(p, { caption: 'Another caption.' }, 'Edit a caption')
    editBook(id, { tags: '#lamps' })
    editLine(l, { mood: 'ache' })
    await addBook(novel('Tomas'))
    expect(saved()).toBe(true)
    await flush()
    await reload()
    expect(saved()).toBe(true)
  })

  test('goes when the words change, comes back with Undo, and comes back with a backup', async () => {
    const { l, saved } = await made()
    const file = await makeBackup()
    editLine(l, { source: 'own', words: 'Entirely other words.' })
    expect(saved()).toBe(false)
    undo()
    expect(saved()).toBe(true)
    editLine(l, { source: 'own', words: 'Some other words.' })
    await flush()
    await reload()
    expect(saved()).toBe(false)
    expect(await restoreBackup(file, answers(true).ask)).toMatchObject({ ok: true })
    expect(saved()).toBe(true)
  })

  test.each<[string, (x: { id: string; l: string; p: string; s: string }) => unknown]>([
    ['the look', ({ s }) => setLook(s, { look: 'thorn' })], ['the lettering', ({ s }) => setLook(s, { settings: { lettering: 2 } })], ['the title on it', ({ id }) => editBook(id, { title: 'Another Lamp' })],
    ['its size', ({ p }) => editPiece(p, { size: 'square' })], ['a stressed word', ({ l }) => editLine(l, { stress: [1] })], ['the credit', () => saveSettings({ credit: true })],
    ['the pen name', ({ id }) => editBook(id, { pen: 'Odile Made Up' })], ['the color', ({ id }) => editBook(id, { accent: '#123456' })],
  ])('goes when this changes: %s', async (_, change) => {
    const o = await made()
    expect(o.saved()).toBe(true)
    await change(o)
    expect(o.saved()).toBe(false)
  })

  test('a post that comes back into a series with another look is not called saved', async () => {
    const { id, p, s, saved } = await made()
    const b = await addBook(novel('Tomas'), s)
    const file = await damaged(await makeBackup(), b)
    setLook(s, { look: 'thorn' })
    expect(saved()).toBe(false)
    expect(await restoreBackup(file, answers(true).ask)).toMatchObject({ ok: true })
    expect(doc().books[id]!.seriesId).toBe(s)
    expect(doc().pieces[p]!.madeAt).toBeGreaterThan(5)
    expect(saved()).toBe(false)
  })
})
