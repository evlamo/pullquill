import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { addBook, addLine, addOwnLine, addSample, editBook, editLine, editPiece, keepPiece, linePiece, removeBook, reorderBook, replaceText, setLook } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db } from '../../src/store/db.ts'
import type { Doc } from '../../src/store/model.ts'
import { bookOf, coverBlob, deleteEverything, flush, loadText, note, putCover, putText, redo, reload, saveSettings, start, undo, useStore } from '../../src/store/store.ts'
import { openManuscript, openPasted } from '../../src/text/open.ts'
import { showLine } from '../../src/text/shown.ts'
import { docx, para, run } from '../files.ts'

/** A backup comes back whole or not at all, and no text or cover takes the place of another one without a question. */

const state = () => useStore.getState()
const doc = () => state().doc
const novel = (who: string) => openPasted(Array.from({ length: 6 }, (_, n) => `Chapter ${n + 1}\n\nThe rain had been at the window for days.\n\n${who} counted ${n + 2} lamps that night.`).join('\n\n'))
/** The same number of words and the same marked line, with one other word. */
const wind = (from: string) => openPasted(`Chapter 1\n\nThe rain had been at the window for days.\n\nThe wind came from the ${from} all night.`)
const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); if (s < 0) throw new Error(words); return addLine(id, s, s + words.length) }
const files = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()))
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const answers = (yes: boolean) => { const asked: { titles: string[]; more: string[] }[] = []; return { asked, ask: async (titles: string[], more: string[] = []) => { asked.push({ titles, more }); return yes } } }
const never = async () => { throw new Error('asked') }
const textOf = async (id: string) => (await loadText(id))?.text ?? ''
const jpg = (...b: number[]) => new Blob([new Uint8Array([0xff, 0xd8, ...b])], { type: 'image/jpeg' })
const bytes = async (b: Blob | undefined) => (b ? [...new Uint8Array(await b.arrayBuffer())] : null)
/** A start in a new tab: nothing is left in memory. */
const restart = async (wait = true) => { if (wait) await flush(); vi.resetModules(); const [store, backup] = await Promise.all([import('../../src/store/store.ts'), import('../../src/store/backup.ts')]); await store.reload(); return { ...store, ...backup, text: async (id: string) => (await store.loadText(id))?.text ?? '' } }

/** All that is stored, covers as bytes. */
const disk = async () => {
  const d = await db()
  const out: Record<string, unknown> = {}
  for (const t of ['meta', 'series', 'books', 'lines', 'pieces', 'texts', 'covers'] as const) for (const k of await d.getAllKeys(t)) { const v = await d.get(t, k); out[`${t} ${k}`] = v instanceof Blob ? await bytes(v) : copy(v) }
  return out
}
/** Changes the bytes of one file inside the ZIP and leaves its checksum as it was. */
const spoil = async (b: Blob, name: string, change: (all: Uint8Array, at: number, size: number) => void) => {
  const all = new Uint8Array(await b.arrayBuffer())
  const at = Buffer.from(all).indexOf(name)
  change(all, at + name.length, new DataView(all.buffer).getUint32(at - 30 + 18, true))
  return new Blob([all])
}
/** The same backup, its files not packed, so that a letter can be changed in place. */
const plain = async (b: Blob) => new Blob([zipSync(await files(b), { level: 0 }) as Uint8Array<ArrayBuffer>])
const letter = (from: string, to: string) => (all: Uint8Array, at: number, size: number) => { const i = Buffer.from(all).indexOf(from, at); if (i < 0 || i > at + size) throw new Error(from); all.set(strToU8(to), i) }

const put = IDBObjectStore.prototype.put
/** Refuses write number `n` and every one after it, as a disk that fills up does. */
const refuseFrom = (n: number) => { let k = 0; IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a) { if (++k >= n) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a) }; return () => k }
const makeRoom = () => { IDBObjectStore.prototype.put = put }

const transaction = IDBDatabase.prototype.transaction
/** The tab closes before the browser can answer anything. What was not handed over by then is thrown away. */
const closeAtOnce = async (last: () => void) => {
  const open: IDBTransaction[] = []
  const handed = vi.spyOn(IDBTransaction.prototype, 'commit')
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...a: Parameters<typeof transaction>) { const t = transaction.apply(this, a); open.push(t); return t }
  last()
  for (let n = 0; n < 50; n++) await null
  for (const t of open) if (!handed.mock.contexts.includes(t)) t.abort()
  IDBDatabase.prototype.transaction = function () { throw new DOMException('closed', 'InvalidStateError') }
  await flush()
  handed.mockRestore()
  IDBDatabase.prototype.transaction = transaction
}

beforeEach(async () => { await deleteEverything() })
afterEach(() => { makeRoom(); vi.unstubAllGlobals() })

describe('another manuscript', () => {
  /** One book that two computers changed, each in its own way. Everything but one word is the same. */
  const apart = async () => {
    const id = await addBook(wind('south'))
    editBook(id, { title: 'First Lamp' })
    mark(id, 'The rain had been at the window for days.')
    await replaceText(id, wind('west'))
    const west = await makeBackup()
    undo()
    await replaceText(id, wind('north'))
    await flush()
    return { id, west }
  }
  const OTHER = 'The manuscript of “First Lamp” here is a different one. Going back puts the one from the backup in its place.'

  test('is never put in place without a question that says so', async () => {
    const { id, west } = await apart()
    const before = await disk()
    const no = answers(false)
    expect(await restoreBackup(west, no.ask)).toEqual({ ok: false, says: 'Nothing was changed.' })
    expect(no.asked).toEqual([{ titles: ['First Lamp'], more: [OTHER] }])
    expect(await textOf(id)).toContain('north')
    expect(await disk()).toEqual(before)
  })

  test('comes after a yes, and Undo brings back the one that was here, also after a restart', async () => {
    const { id, west } = await apart()
    expect(await restoreBackup(west, answers(true).ask)).toEqual({ ok: true, books: 1 })
    expect(await (await restart()).text(id)).toContain('west')
    undo()
    expect(await (await restart()).text(id)).toContain('north')
    redo()
    expect(await (await restart()).text(id)).toContain('west')
  })

  test('the same one under another number is no other manuscript', async () => {
    const { id, west } = await apart()
    await replaceText(id, wind('west'))
    expect(await restoreBackup(west, never)).toEqual({ ok: true, books: 1 })
  })

  test('one that cannot be read here is asked about too', async () => {
    const { id, west } = await apart()
    await (await db()).clear('texts')
    const tab = await restart()
    const { asked, ask } = answers(false)
    await tab.restoreBackup(west, ask)
    expect(asked).toEqual([{ titles: ['First Lamp'], more: ['The manuscript of “First Lamp” can’t be read here, so it can’t be compared. Going back puts the one from the backup in its place.'] }])
    expect(await tab.restoreBackup(west, answers(true).ask)).toMatchObject({ ok: true })
    expect(await tab.text(id)).toContain('west')
  })

  test('a line marked since then goes to its words in the other manuscript, and one that is not in it is named', async () => {
    const id = await addBook(openPasted('Chapter 1\n\nTomas lit the lamp.\n\nNobody came home.'))
    editBook(id, { title: 'First Lamp' })
    const old = await makeBackup()
    await replaceText(id, openPasted('Chapter 1\n\nA new beginning stands here now.\n\nTomas lit the lamp.\n\nOnly the sea answered.'))
    const [a, b] = [mark(id, 'Tomas lit the lamp.'), mark(id, 'Only the sea answered.')]
    const { asked, ask } = answers(true)
    const r = await restoreBackup(old, ask)
    const LOST = 'This line you marked since then is not in the manuscript from the backup: “Only the sea answered.”'
    expect(asked[0]!.more.join(' ')).toContain(LOST)
    expect(r).toEqual({ ok: true, books: 1, notes: [`${LOST} Mark it again to use it.`] })
    expect(showLine(doc().lines[a]!, bookOf(id)).text).toContain('Tomas lit the lamp.')
    expect(doc().lines[b]).toMatchObject({ start: 0, end: 0 })
    undo()
    expect(showLine(doc().lines[b]!, bookOf(id)).text).toContain('Only the sea answered.')
  })

  test('another tab that puts one in while the question is open gets a question of its own', async () => {
    const { id, west } = await apart()
    editBook(id, { pen: 'New Name' })
    await replaceText(id, wind('west'))
    const asked: string[][] = []
    const r = await restoreBackup(west, async (_, more) => {
      asked.push(more)
      if (asked.length > 1) return false
      await replaceText(id, wind('north'))
      return true
    })
    expect(asked).toEqual([[], [OTHER]])
    expect(r.ok).toBe(false)
    expect(await textOf(id)).toContain('north')
  })
})

describe('a number that one manuscript had is never given to another', () => {
  test('a restore, a new edition and two times Undo end at the manuscript that was here', async () => {
    const id = await addBook(wind('east'))
    const east = await makeBackup()
    await replaceText(id, wind('west'))
    await restoreBackup(east, answers(true).ask)
    await replaceText(id, wind('south'))
    for (const want of ['south', 'east', 'west']) {
      expect(await textOf(id), want).toContain(want)
      expect(await (await restart()).text(id), want).toContain(want)
      undo()
    }
  })

  test('a new edition after Undo', async () => {
    const id = await addBook(wind('east'))
    await replaceText(id, wind('west'))
    const west = doc().books[id]!.edition
    undo()
    await replaceText(id, wind('south'))
    expect(doc().books[id]!.edition).not.toBe(west)
    expect(await (await restart()).text(id)).toContain('south')
  })

  test('a text that another tab stored under the next number stays', async () => {
    const id = await addBook(wind('east'))
    await flush()
    const d = await db()
    await d.put('texts', wind('north').text, `${id}:2`)
    await replaceText(id, wind('west'))
    await flush()
    expect(JSON.stringify(await d.get('texts', `${id}:2`))).toContain('north')
    expect(await (await restart()).text(id)).toContain('west')
  })

  test('a text that did not fit does not go over one that another tab stored in the meantime', async () => {
    refuseFrom(1)
    const id = await addBook(wind('east'))
    makeRoom()
    const d = await db()
    await d.put('texts', wind('north').text, `${id}:1`)
    editBook(id, { title: 'First Lamp' })
    await flush()
    expect(JSON.stringify(await d.get('texts', `${id}:1`))).toContain('north')
    expect(await textOf(id)).toContain('east')
    expect(await (await restart()).text(id)).toContain('east')
    expect(state().storage).toBe('ok')
  })

  test('another text that is stored under the number by now is shown after a reload, not the one in memory', async () => {
    const id = await addBook(wind('east'))
    await flush()
    await (await db()).put('texts', wind('north').text, `${id}:1`)
    await reload()
    expect(await textOf(id)).toContain('north')
  })

  test('the sample keeps to this too', async () => {
    await addSample().catch(() => undefined)
    await putText('sample-jane', 1, wind('east').text)
    const r = (await putText('sample-jane', 1, wind('west').text)) as unknown as { edition: number }
    expect(r.edition).toBeGreaterThan(1)
  })
})

describe('posts made since the backup', () => {
  test('go as the question says, leave nothing behind, and come back with Undo', async () => {
    const id = await addBook(novel('Ada'))
    const l = mark(id, 'Ada counted 3 lamps that night.')
    const file = await makeBackup()
    const post = keepPiece(linePiece(doc(), doc().lines[l]!))
    const open = 'draft-' + id + '-trope'
    note((d) => ({ ...d, pieces: { ...d.pieces, [open]: { ...post, id: open, kind: 'trope', lineIds: [], hook: 'Still at it' } } }))
    await flush()
    const was = copy(doc())
    const { asked, ask } = answers(true)
    expect((await restoreBackup(file, ask)).ok).toBe(true)
    expect(asked).toHaveLength(1)
    expect(doc().books[id]!.pieceIds).toEqual([])
    // What was still being made is no post yet, and stays.
    expect(Object.keys(doc().pieces)).toEqual([open])
    await flush()
    expect(Object.keys(await disk()).filter((k) => k.startsWith('pieces'))).toEqual([`pieces ${open}`])
    undo()
    await flush()
    expect(doc()).toEqual(was)
    expect((await restart()).useStore.getState().doc).toEqual(was)
  })
})

describe('a damaged backup', () => {
  const two = async () => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'))
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    await putCover('cover-b', jpg(1, 2, 3, 4, 5, 6, 7, 8))
    editBook(b, { cover: 'cover-b', coverColors: ['#102030'] })
    await flush()
    return { a, b, file: await plain(await makeBackup()) }
  }

  test('one changed letter in a manuscript: the one here stays, and an empty browser gets no wrong text', async () => {
    const { b, file } = await two()
    const bad = await spoil(file, `texts/${b}.json`, letter('lamps', 'lumps'))
    const before = await disk()
    expect(await restoreBackup(bad, never)).toEqual({ ok: true, books: 1, notes: ['The manuscript of “Second Lamp” is not whole in this backup, so your copy here was not changed.'] })
    expect(await textOf(b)).toContain('lamps')
    await flush()
    expect(await disk()).toEqual(before)
    await deleteEverything()
    const yes = answers(true)
    expect(await restoreBackup(bad, yes.ask)).toMatchObject({ ok: true, books: 1, notes: [expect.stringContaining('“Second Lamp” is not whole in this backup.')] })
    expect(yes.asked[0]?.more.join()).toContain('Second Lamp')
    expect(doc().books[b]!.hasText).toBe(false)
  })

  test('one changed letter in the list of records: the whole file is refused', async () => {
    const { file } = await two()
    const bad = await spoil(file, 'backup.json', letter('Second Lamp', 'Second Lump'))
    const before = doc()
    for (const empty of [false, true]) {
      if (empty) await deleteEverything()
      expect(await restoreBackup(bad, never)).toEqual({ ok: false, says: 'This backup is damaged, so it was not restored. Nothing was changed. Use another copy of it, or an older backup.' })
      expect(doc().books).toEqual(empty ? {} : before.books)
    }
  })

  const COVER = 'The cover of “Second Lamp” is not whole in this backup, so the cover here was not changed.'
  test.each<[string, (b: Blob) => Promise<Blob>]>([
    ['a changed byte', (b) => spoil(b, 'covers/cover-b', (all, at) => { all[at + 4] = 99 })],
    ['cut short, with a checksum that fits', async (b) => { const f = await files(b); return new Blob([zipSync({ ...f, 'covers/cover-b': f['covers/cover-b']!.slice(0, 4) }) as Uint8Array<ArrayBuffer>]) }],
  ])('a damaged cover never takes the place of the good one: %s', async (_, damage) => {
    // The browser is asked to draw it. A picture of under ten bytes is no picture here.
    vi.stubGlobal('createImageBitmap', async (x: Blob) => { if (x.size < 10) throw new Error('no picture'); return { width: 1, height: 1, close() {} } })
    const { b, file } = await two()
    const good = await bytes(await coverBlob('cover-b'))
    const bad = await damage(file)
    expect(await restoreBackup(bad, never)).toEqual({ ok: true, books: 2, notes: [COVER] })
    expect(doc().books[b]).toMatchObject({ cover: 'cover-b', coverColors: ['#102030'] })
    const tab = await restart()
    expect(await bytes(await tab.coverBlob('cover-b'))).toEqual(good)
    await deleteEverything()
    const yes = answers(true)
    expect(await restoreBackup(bad, yes.ask)).toEqual({ ok: true, books: 2, notes: ['The cover of “Second Lamp” is not whole in this backup. Add it again.'] })
    expect(yes.asked[0]?.more.join()).toContain('The cover of “Second Lamp”')
    expect(doc().books[b]!.cover).toBeUndefined()
  })

  test('a good cover with other bytes under the same key is asked about, and Undo finds the one that was here', async () => {
    const { b, file } = await two()
    const f = await files(file)
    const other = new Blob([zipSync({ ...f, 'covers/cover-b': new Uint8Array([0xff, 0xd8, 9, 9, 9, 9]) }) as Uint8Array<ArrayBuffer>])
    const { asked, ask } = answers(true)
    expect(await restoreBackup(other, ask)).toMatchObject({ ok: true })
    expect(asked[0]!.titles).toEqual(['Second Lamp'])
    expect(await bytes(await coverBlob(doc().books[b]!.cover!))).toEqual([0xff, 0xd8, 9, 9, 9, 9])
    undo()
    const tab = await restart()
    expect(await bytes(await tab.coverBlob(tab.useStore.getState().doc.books[b]!.cover!))).toEqual([0xff, 0xd8, 1, 2, 3, 4, 5, 6, 7, 8])
  })

  test('a Word file with one changed letter is not opened', () => {
    const good = docx(para(run('Chapter One'), 'Ttl1') + para(run('Nothing but moonlight on the water.')))
    const stored = zipSync(unzipSync(good), { level: 0 })
    expect(openManuscript('a.docx', stored).text.paras.at(-1)!.t).toContain('moonlight')
    const bad = Uint8Array.from(stored)
    bad.set(strToU8('b'), Buffer.from(bad).indexOf('moonlight'))
    expect(() => openManuscript('a.docx', bad)).toThrow('This file is damaged')
    expect(() => openManuscript('a.docx', good.slice(0, good.length - 60))).toThrow('This file is damaged')
  })
})

describe('nothing is cut', () => {
  test('whatever the page can store comes back as long as it was', async () => {
    const long = 'Every word of it, from the first to the last. '.repeat(3000)
    const paras = [{ t: 'Chapter One', h: true }, { t: long, i: Array.from({ length: 6000 }, (_, n): [number, number] => [n * 4, n * 4 + 2]) }]
    const id = await addBook({ text: { paras, chapters: [{ id: 'c'.repeat(300), title: long, start: 0, kind: 'story' }] }, notes: [] })
    editBook(id, { title: long, pen: long, note: long, where: long, tags: long, startDate: '12027-01-31', coverColors: Array.from({ length: 12 }, () => '#102030') })
    const l = addOwnLine(id, long)
    const many = Array.from({ length: 7000 }, (_, n) => n + 1)
    editLine(l, { was: long, stress: many })
    const p = keepPiece({ ...linePiece(doc(), doc().lines[l]!), kind: 'trope', hook: long, tropes: Array.from({ length: 9 }, () => long), breaks: { [l]: many }, caption: `${long}end` })
    // A conversation with nobody in it yet, which still holds what the author typed.
    note((d) => ({ ...d, pieces: { ...d.pieces, talk: { ...p, id: 'talk', kind: 'scene', lineIds: [], breaks: {}, caption: 'Typed by hand.', place: 7000 } }, series: { ...d.series, [d.books[id]!.seriesId]: { ...d.series[d.books[id]!.seriesId]!, name: long } } }))
    await saveSettings({ pen: long, website: long, note: long })
    await flush()
    const [before, settings] = [copy(doc()), copy(state().settings)]
    const text = copy(await (await db()).get('texts', `${id}:1`))
    const file = await makeBackup()
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1 })
    await deleteEverything()
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1 })
    expect(copy(doc())).toEqual(before)
    expect(state().settings).toEqual(settings)
    expect(copy(await (await db()).get('texts', `${id}:1`))).toEqual(text)
  })

  test('a caption that differs only after its first 50,000 letters is asked about', async () => {
    const id = await addBook(novel('Ines'))
    const line = mark(id, 'Ines counted 2 lamps that night.')
    const p = keepPiece(linePiece(doc(), doc().lines[line]!))
    editPiece(p.id, { caption: `${'a'.repeat(60_000)}x` })
    const file = await makeBackup()
    editPiece(p.id, { caption: `${'a'.repeat(60_000)}y` }, 'Edit', 'other')
    const { asked, ask } = answers(false)
    await restoreBackup(file, ask)
    expect(asked).toHaveLength(1)
  })

  test('thousands of records all come back', async () => {
    const id = await addBook(novel('Ines'))
    const own = addOwnLine(id, 'One of my own.')
    const l = doc().lines[own]!
    note((d) => ({ ...d, lines: Object.fromEntries(Array.from({ length: 50_010 }, (_, n) => [`l${n}`, { ...l, id: `l${n}` }])) }))
    const file = await makeBackup()
    await deleteEverything()
    await restoreBackup(file)
    expect(Object.keys(doc().lines)).toHaveLength(50_010)
  })
})

describe('all of it or nothing', () => {
  const FULL = 'This browser’s storage is full, so the backup was not restored. Nothing was changed. Free some disk space, then try again.'
  /** A shelf in the backup that differs from the one here in text, marks, cover and settings. */
  const then = async () => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'))
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    mark(a, 'Ines counted 2 lamps that night.')
    await putCover('cover-old', jpg(1))
    editBook(b, { cover: 'cover-old' })
    await saveSettings({ pen: 'Then', credit: true })
    await flush()
    const file = await makeBackup()
    await replaceText(a, novel('Odile'))
    await replaceText(b, novel('Petra'))
    await putCover('cover-new', jpg(2))
    editBook(b, { cover: 'cover-new' })
    mark(b, 'Petra counted 3 lamps that night.')
    await saveSettings({ pen: 'Now', credit: false })
    await flush()
    await (await db()).delete('covers', 'cover-old')
    return { a, b, file }
  }

  test('a browser that refuses any one of the writes leaves everything as it was, here and in storage', async () => {
    const { file } = await then()
    const tab = await restart()
    const before = await disk()
    const [d, s] = [tab.useStore.getState().doc, tab.useStore.getState().settings]
    const count = refuseFrom(Infinity)
    let n = 0
    for (;;) {
      const writes = refuseFrom(++n)
      const r = await tab.restoreBackup(file, answers(true).ask)
      const all = writes() < n
      makeRoom()
      if (all) { expect(r).toMatchObject({ ok: true, books: 2 }); break }
      expect(r, `write ${n}`).toEqual({ ok: false, says: FULL })
      expect(tab.useStore.getState().doc, `write ${n}`).toBe(d)
      expect(tab.useStore.getState().settings, `write ${n}`).toEqual(s)
      expect(tab.useStore.getState().storage, `write ${n}`).toBe('ok')
      expect(tab.useStore.getState().past, `write ${n}`).toEqual([])
      await tab.flush()
      expect(await disk(), `write ${n}`).toEqual(before)
    }
    expect(count()).toBe(0)
    expect(n).toBeGreaterThan(8)
  })

  test('a browser that saved nothing before works in memory, says so, and never stores a part of it', async () => {
    const { a, b, file } = await then()
    const before = await disk()
    refuseFrom(1)
    editBook(a, { pen: 'x' })
    await flush()
    expect(state().storage).toBe('full')
    expect(await restoreBackup(file, answers(true).ask)).toEqual({ ok: true, books: 2, notes: ['This line you marked since then is not in the manuscript from the backup: “Petra counted 3 lamps that night.” Mark it again to use it.', 'This browser is not saving anything right now, so all of this is only in this tab.'] })
    expect(await textOf(a)).toContain('Ines')
    expect(state().storage).toBe('full')
    await flush()
    expect(await disk()).toEqual(before)
    // Room for the records, and not for the manuscripts.
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...x) { if (this.name === 'texts' || this.name === 'covers') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, x) }
    await (await db()).delete('texts', `${b}:1`)
    await flush()
    const held = await disk()
    expect(held[`books ${b}`]).toEqual(before[`books ${b}`])
    makeRoom()
    editBook(a, { pen: 'y' })
    await flush()
    expect(state().storage).toBe('ok')
    expect(await (await restart()).text(b)).toContain('Tomas')
  })

  test('Undo brings back everything as it was, with the settings, and Redo goes forward again', async () => {
    const { file } = await then()
    const before = await disk()
    const { asked, ask } = answers(true)
    await restoreBackup(file, ask)
    expect(asked[0]!.more).toContain('Your settings go back too. Pen name: “Now” here, “Then” in the backup. Credit to Pullquill: off here, on in the backup.')
    expect(state().settings).toMatchObject({ pen: 'Then', credit: true })
    undo()
    expect(state().settings).toMatchObject({ pen: 'Now', credit: false })
    await flush()
    const after = await disk()
    for (const [k, v] of Object.entries(before)) expect(after[k], k).toEqual(v)
    for (const k of Object.keys(after)) if (!/^(?:texts|covers) /.test(k)) expect(before, k).toHaveProperty([k])
    redo()
    await flush()
    expect((await disk())['meta settings']).toMatchObject({ pen: 'Then', credit: true })
  })

  test('settings that differ are asked about, also when the books are the same', async () => {
    await addBook(novel('Ines'))
    await saveSettings({ pen: 'Then' })
    const file = await makeBackup()
    await saveSettings({ pen: 'Now', textSize: 2 })
    const { asked, ask } = answers(false)
    expect(await restoreBackup(file, ask)).toEqual({ ok: false, says: 'Nothing was changed.' })
    expect(asked).toEqual([{ titles: [], more: ['Your settings go back too. Pen name: “Now” here, “Then” in the backup. Text size: large here, medium in the backup.'] }])
    expect(state().settings).toMatchObject({ pen: 'Now', textSize: 2 })
  })

  test('another reading order is asked about', async () => {
    const a = await addBook(novel('Ines'))
    const s = doc().books[a]!.seriesId
    const b = await addBook(novel('Tomas'), s)
    editBook(a, { title: 'First Lamp' })
    editBook(b, { title: 'Second Lamp' })
    const file = await makeBackup()
    reorderBook(s, b, -1)
    const { asked, ask } = answers(false)
    await restoreBackup(file, ask)
    expect(asked).toEqual([{ titles: [], more: ['The reading order goes back too. Here: “Second Lamp”, “First Lamp”. In the backup: “First Lamp”, “Second Lamp”.'] }])
    expect(doc().series[s]!.bookIds).toEqual([b, a])
  })

  test('a new edition that does not fit does not take the place of the one that is stored', async () => {
    const id = await addBook(wind('east'))
    const l = mark(id, 'The wind came from the east all night.')
    await flush()
    const [before, had] = [await disk(), doc()]
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...x) { if (this.name === 'texts') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, x) }
    await expect(replaceText(id, wind('west'))).rejects.toThrow('This browser’s storage is full, so the manuscript was not added. Free some disk space, then try again.')
    expect(doc()).toBe(had)
    await flush()
    expect(await disk()).toEqual(before)
    makeRoom()
    const tab = await restart()
    expect(await tab.text(id)).toContain('east')
    expect(tab.useStore.getState().doc.lines[l]).toMatchObject({ source: 'book' })
  })

  test('an open tab that had cleared away nothing keeps its own book when a restore brings others', async () => {
    const a = await addBook(novel('Ines'))
    const file = await makeBackup()
    removeBook(a)
    const c = await addBook(novel('Odile'))
    setLook(doc().books[c]!.seriesId, { look: 'burn' })
    const own = copy([doc().books[c], doc().series[doc().books[c]!.seriesId]])
    expect(await restoreBackup(file, never)).toEqual({ ok: true, books: 1 })
    const tab = await restart()
    const d: Doc = tab.useStore.getState().doc
    expect(copy([d.books[c], d.series[d.books[c]!.seriesId]])).toEqual(own)
    expect(await tab.text(a)).toContain('Ines')
  })
})

test('the read-me and the records are found under their own names', async () => {
  await addBook(novel('Ines'))
  const f = await files(await makeBackup())
  expect(Object.keys(f).sort().at(0)).toBe('READ-ME.txt')
  expect(JSON.parse(strFromU8(f['backup.json']!))).toMatchObject({ app: 'pullquill-backup', schema: 1 })
})

describe('values of the wrong kind in the list of records', () => {
  const made = async () => {
    const a = await addBook(novel('Ines'))
    const b = await addBook(novel('Tomas'), doc().books[a]!.seriesId)
    const l = mark(a, 'Ines counted 2 lamps that night.')
    const p = keepPiece(linePiece(doc(), doc().lines[l]!)).id
    editPiece(p, { caption: 'Typed by hand.' })
    await flush()
    return { a, b, l, p, s: doc().books[a]!.seriesId }
  }
  type Made = Awaited<ReturnType<typeof made>>
  type Raw = Record<'series' | 'books' | 'lines' | 'pieces', Record<string, Record<string, unknown>>> & { shelf: unknown }

  test.each<[string, string, (d: Raw, m: Made) => void]>([
    ['a caption that is a number', 'the caption', (d, { p }) => { d.pieces[p]!.caption = 7 }],
    ['the words of a line as a number', 'the text', (d, { l }) => { d.lines[l]!.words = 7 }],
    ['a line without its words', 'the text', (d, { l }) => { delete d.lines[l]!.words }],
    ['a number in place of the list of posts', 'the list of posts', (d, { a }) => { d.books[a]!.pieceIds = 3 }],
    ['no list of posts', 'the list of posts', (d, { a }) => { delete d.books[a]!.pieceIds }],
    ['a post that is gone', 'post', (d, { p }) => { delete d.pieces[p] }],
    ['a series twice on the shelf', '', (d, { s }) => { d.shelf = [s, s] }],
    ['a book twice in its series', '', (d, { a, b, s }) => { d.series[s]!.bookIds = [a, b, a] }],
    ['no books at all', 'book', (d) => { d.books = {} }],
    ['a list in place of the books', 'the list of books is missing', (d) => { (d as unknown as { books: unknown }).books = [] }],
    ['a look that does not exist', 'the look', (d, { s }) => { d.series[s]!.look = 'plaid' }],
    ['no order of the shelf', 'the order of the shelf is missing', (d) => { delete d.shelf }],
  ])('%s: keep each readable record', async (name, why, change) => {
    const m = await made()
    const f = await files(await makeBackup())
    const all = JSON.parse(strFromU8(f['backup.json']!)) as { doc: Raw }
    change(all.doc, m)
    const bad = new Blob([zipSync({ ...f, 'backup.json': strToU8(JSON.stringify(all)) }) as Uint8Array<ArrayBuffer>])
    const before = await disk()
    if (why.endsWith('is missing')) {
      const says = { ok: false, says: `Part of this backup is damaged: ${why}. Nothing was changed.` }
      expect(await restoreBackup(bad, never)).toEqual(says)
      expect(await disk()).toEqual(before)
      await deleteEverything()
      expect(await restoreBackup(bad, never)).toEqual(says)
      expect(doc().shelf).toEqual([])
      return
    }
    if (why) {
      const no = answers(false)
      expect(await restoreBackup(bad, no.ask)).toEqual({ ok: false, says: 'Nothing was changed.' })
      expect(no.asked[0]?.more.join()).toContain(why)
      expect(await disk()).toEqual(before)
    } else expect(await restoreBackup(bad, never)).toEqual({ ok: true, books: 2 })
    await deleteEverything()
    const result = await restoreBackup(bad)
    expect(result.ok).toBe(true)
    if (why) expect(result.ok && result.notes?.join()).toContain(why)
    else expect(result).toEqual({ ok: true, books: 2 })
    if (name === 'no books at all') return expect(doc().shelf).toEqual([])
    expect(doc().books[m.b]?.hasText).toBe(true)
    expect(doc().shelf).toEqual([m.s])
    if (why === 'the list of posts') return expect(doc().books[m.a]).toBeUndefined()
    expect(doc().series[m.s]?.bookIds).toEqual([m.a, m.b])
    expect(!!doc().lines[m.l]).toBe(why !== 'the text')
    expect(!!doc().pieces[m.p]).toBe(!why || why === 'the look')
  })

  test('settings of the wrong kind too', async () => {
    await made()
    await saveSettings({ website: 'https://example.com' })
    const f = await files(await makeBackup())
    const all = JSON.parse(strFromU8(f['backup.json']!)) as { settings: Record<string, unknown> }
    all.settings.website = 7
    const yes = answers(true)
    const result = await restoreBackup(new Blob([zipSync({ ...f, 'backup.json': strToU8(JSON.stringify(all)) }) as Uint8Array<ArrayBuffer>]), yes.ask)
    expect(result).toEqual({ ok: true, books: 2, notes: yes.asked[0]!.more })
    expect(yes.asked[0]?.more.join()).toContain('settings')
    expect(state().settings.website).toBe('https://example.com')
  })
})

describe('a deleted book', () => {
  afterEach(() => { IDBDatabase.prototype.transaction = transaction })

  test('is back after Undo also when the tab closes at once', async () => {
    const id = await addBook(wind('east'))
    const l = mark(id, 'The wind came from the east all night.')
    await putCover('cover-one', jpg(1, 2, 3))
    editBook(id, { cover: 'cover-one' })
    await flush()
    removeBook(id)
    await flush()
    expect(Object.keys(await disk()).filter((k) => k.startsWith('books '))).toEqual([])
    await closeAtOnce(undo)
    const tab = await restart(false)
    expect(tab.useStore.getState().doc.books[id]).toMatchObject({ hasText: true, cover: 'cover-one' })
    expect(tab.useStore.getState().doc.lines[l]).toBeDefined()
    expect(await tab.text(id)).toContain('east')
    expect(await bytes(await tab.coverBlob('cover-one'))).toEqual([0xff, 0xd8, 1, 2, 3])
  })

  test('a restore that is undone stays undone when the tab closes at once', async () => {
    await start()
    const id = await addBook(wind('east'))
    mark(id, 'The wind came from the east all night.')
    saveSettings({ pen: 'Then' })
    const old = await makeBackup()
    await replaceText(id, wind('west'))
    saveSettings({ pen: 'Now' })
    await flush()
    const before = await disk()
    expect((await restoreBackup(old, answers(true).ask)).ok).toBe(true)
    expect(await textOf(id)).toContain('east')
    await closeAtOnce(undo)
    const tab = await restart(false)
    expect(await tab.text(id)).toContain('west')
    expect(tab.useStore.getState().settings.pen).toBe('Now')
    expect(await disk()).toEqual(before)
  })

  test('"Delete all work" leaves no file behind', async () => {
    const id = await addBook(wind('east'))
    await flush()
    removeBook(id)
    await flush()
    await deleteEverything()
    expect(await disk()).toEqual({})
  })
})

describe('settings that another tab changed', () => {
  test('are in a backup made here, and are not put back by a change made here', async () => {
    await addBook(novel('Ines'))
    await saveSettings({ website: 'https://example.com/river', pen: 'Then' })
    const other = await restart()
    await other.saveSettings({ website: 'https://example.com/forest' })
    const settings = async () => (JSON.parse(strFromU8((await files(await makeBackup()))['backup.json']!)) as { settings: Record<string, unknown> }).settings
    expect(await settings()).toMatchObject({ website: 'https://example.com/forest', pen: 'Then' })
    await other.saveSettings({ website: 'https://example.com/meadow' })
    await saveSettings({ pen: 'Now' })
    expect(await settings()).toMatchObject({ website: 'https://example.com/meadow', pen: 'Now' })
  })
})
