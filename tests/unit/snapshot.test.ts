import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addBook, addLine, editBook, editPiece, freshPiece, keepPiece, linePiece, moveBook, removeBook, replaceText } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db, setMeta } from '../../src/store/db.ts'
import type { Doc } from '../../src/store/model.ts'
import { bookOf, deleteEverything, flush, putCover, saveSettings, start, undo, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'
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

test.each(['cross', 'missing', 'unlisted', 'swapped', 'edition', 'orphan', 'covers', 'texts', 'offset'])('refuses a broken link: %s', async (kind) => {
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
  expect(await restoreBackup(repack(f))).toMatchObject({ ok: false, says: expect.stringMatching(/Nothing was changed/) })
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
