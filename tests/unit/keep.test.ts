import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { stopOf } from '../../src/kit/ready.ts'
import { addBook, addLine, editBook, editLine, editPiece, keepPiece, linePiece, removeBook, replaceText } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db } from '../../src/store/db.ts'
import { bookOf, deleteEverything, flush, loadText, putCover, reload, textKey, undo, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'

/** Work is never lost without a word: storage that fills up, a second tab, and backups with a part missing. */

const doc = () => useStore.getState().doc
const novel = (who: string) => openPasted(Array.from({ length: 6 }, (_, n) => `Chapter ${n + 1}\n\nThe rain had been at the window for days.\n\n${who} counted ${n + 2} lamps that night.`).join('\n\n'))
const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); if (s < 0) throw new Error(words); return addLine(id, s, s + words.length) }
const stored = async (id: string) => (await db()).get('texts', textKey(id, doc().books[id]!.edition))
const files = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()))
const zipOf = (f: Record<string, Uint8Array>) => new Blob([zipSync(f) as Uint8Array<ArrayBuffer>])

beforeEach(async () => { await deleteEverything() })

/** Refuses to store anything in one table, as a full disk does. */
const put = IDBObjectStore.prototype.put
const fillUp = (table: string) => { IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a) { if (this.name === table) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a) } }
const makeRoom = () => { IDBObjectStore.prototype.put = put }
afterEach(makeRoom)

describe('storage', () => {
  test('the warning stays until the manuscript that did not fit is stored', async () => {
    fillUp('texts')
    const id = await addBook(novel('Ines'))
    expect(useStore.getState().storage).toBe('full')
    const l = mark(id, 'Ines counted 2 lamps that night.')
    await flush()
    expect(useStore.getState().storage).toBe('full')
    expect(await stored(id)).toBeUndefined()
    makeRoom()
    editLine(l, { mood: 'ache' })
    await flush()
    expect(useStore.getState().storage).toBe('ok')
    expect(await stored(id)).toBeDefined()
  })

  test('the warning goes when the book that did not fit is deleted, and comes back with it', async () => {
    fillUp('texts')
    const id = await addBook(novel('Ines'))
    removeBook(id)
    await flush()
    expect(useStore.getState().storage).toBe('ok')
    undo()
    await flush()
    expect(useStore.getState().storage).toBe('full')
    makeRoom()
    editBook(id, { title: 'First Lamp' })
    await flush()
    expect(useStore.getState().storage).toBe('ok')
    expect(await stored(id)).toBeDefined()
  })

  test('undo stores the manuscript and the cover again when another tab has cleared them away', async () => {
    const id = await addBook(novel('Ines'))
    await putCover('cover-one', new Blob(['x']))
    editBook(id, { cover: 'cover-one' })
    removeBook(id)
    await flush()
    await (await db()).clear('texts')
    await (await db()).clear('covers')
    undo()
    await flush()
    expect(await stored(id)).toBeDefined()
    expect(await (await db()).get('covers', 'cover-one')).toBeDefined()
    expect(useStore.getState().storage).toBe('ok')
  })
})

describe('backups', () => {
  const two = async () => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'))
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    const la = mark(a, 'Ines counted 2 lamps that night.')
    const lb = mark(b, 'Tomas counted 7 lamps that night.')
    const p = keepPiece(linePiece(doc(), doc().lines[lb]!, 'graphic'))
    editPiece(p.id, { caption: 'My own words.' })
    await flush()
    return { a, b, la, lb, p: p.id }
  }

  test('a backup says which manuscript is not in it', async () => {
    const { b } = await two()
    await (await db()).delete('texts', textKey(b, 1))
    // An edition that is neither stored nor in memory, as after a new start.
    editBook(b, { edition: 5 })
    const missing: string[] = []
    await makeBackup((what) => missing.push(what))
    expect(missing).toEqual(['the manuscript of “Second Lamp”'])
  })

  test('a backup with one manuscript missing or damaged brings back every whole book, and the marks and captions of the other', async () => {
    const { a, b, la, lb, p } = await two()
    const good = await files(await makeBackup())
    const without = { ...good }
    delete without[`texts/${b}.json`]
    for (const [name, file] of [['missing', zipOf(without)], ['damaged', zipOf({ ...good, [`texts/${b}.json`]: strToU8('{"paras": 3}') })], ['cut off', zipOf({ ...good, [`texts/${b}.json`]: strToU8('{"par') })]] as const) {
      await deleteEverything()
      expect(await restoreBackup(file), name).toEqual({ ok: true, books: 1, notes: ['The manuscript of “Second Lamp” is not whole in this backup. Its marks and captions are back. Open the book and add the file again.'] })
      await reload()
      expect((await loadText(a))!.text, name).toContain('Ines counted 2 lamps')
      expect(doc().lines[la]!.words, name).toBe('Ines counted 2 lamps that night.')
      expect(doc().books[b], name).toMatchObject({ title: 'Second Lamp', hasText: false, scope: 'whole' })
      expect(doc().lines[lb]!.words, name).toBe('Tomas counted 7 lamps that night.')
      expect(doc().pieces[p]!.caption, name).toBe('My own words.')
    }
  })

  test('a book that is here is never changed for one whose manuscript is missing from the backup', async () => {
    const { b, lb } = await two()
    const good = await files(await makeBackup())
    delete good[`texts/${b}.json`]
    editLine(lb, { mood: 'ache' })
    editBook(b, { title: 'New Title' })
    expect(await restoreBackup(zipOf(good))).toEqual({ ok: true, books: 1, notes: ['The manuscript of “Second Lamp” is not whole in this backup, so your copy here was not changed.'] })
    expect(doc().books[b]).toMatchObject({ title: 'New Title', hasText: true })
    expect(doc().lines[lb]!.mood).toBe('ache')
    expect(bookOf(b)).not.toBeNull()
  })

  test('a damaged part inside the ZIP takes only its own book along', async () => {
    const { a, b } = await two()
    const bytes = new Uint8Array(await (await makeBackup()).arrayBuffer())
    await deleteEverything()
    // The packed bytes of one manuscript follow its name. The first name stands before them, the second in the list at the end.
    const at = Buffer.from(bytes).indexOf(`texts/${b}.json`) + `texts/${b}.json`.length
    bytes.fill(0xff, at, at + 60)
    expect(await restoreBackup(new Blob([bytes]))).toMatchObject({ ok: true, books: 1 })
    expect((await loadText(a))!.text).toContain('Ines counted 2 lamps')
    expect(doc().books[b]!.hasText).toBe(false)
  })

  test('restoring never writes over another manuscript, so undo finds it', async () => {
    const id = await addBook(novel('Ines'))
    await replaceText(id, novel('Tomas'))
    const file = await makeBackup()
    undo()
    await replaceText(id, novel('Odile'))
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 1 })
    expect((await loadText(id))!.text).toContain('Tomas')
    undo()
    await flush()
    await reload()
    expect(((await (await db()).get('texts', textKey(id, doc().books[id]!.edition)))!).paras.map((p) => p.t).join()).toContain('Odile')
  })

  test('a backup made by version 1.1.1 restores fully', async () => {
    const file = new Blob([readFileSync('tests/fixtures/backup-1.1.1.zip')])
    const raw = JSON.parse(strFromU8((await files(file))['backup.json']!))
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 2 })
    await reload()
    const now = useStore.getState()
    expect(now.doc.series).toEqual(raw.doc.series)
    expect(now.doc.books).toEqual(raw.doc.books)
    expect(now.doc.lines).toEqual(raw.doc.lines)
    expect(now.doc.pieces).toEqual(raw.doc.pieces)
    expect(now.doc.shelf).toEqual(raw.doc.shelf)
    expect(now.settings).toEqual(raw.settings)
    expect(Object.keys(now.coverUrls)).toContain('cover-one')
    for (const b of Object.values(now.doc.books)) expect((await loadText(b.id))!.words).toBe(b.words)
    for (const p of Object.values(now.doc.pieces)) expect(stopOf(p, now.doc, bookOf, 'mp4')).toBeNull()
  })
})
