import 'fake-indexeddb/auto'
import './storage.ts'
import { existsSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, test } from 'vitest'
import * as caption from '../../src/kit/caption.ts'
import { addBook, addLine, addPieces, editBook, editPiece, linePiece, pasteLines } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { db, getMeta } from '../../src/store/db.ts'
import { newId } from '../../src/store/model.ts'
import { bookOf, deleteEverything, flush, saveSettings, undo, useStore } from '../../src/store/store.ts'
import { openPasted } from '../../src/text/open.ts'

/** What the app says to the author, or asks first. */

const doc = () => useStore.getState().doc
const novel = (who: string) => openPasted(Array.from({ length: 6 }, (_, n) => `Chapter ${n + 1}\n\nThe rain had been at the window for days.\n\n${who} counted ${n + 2} lamps that night.`).join('\n\n'))
const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); if (s < 0) throw new Error(words); return addLine(id, s, s + words.length) }

beforeEach(async () => { await deleteEverything() })

describe('restoring over newer work', () => {
  const twoTimes = async () => {
    const id = await addBook(novel('Ines'))
    editBook(id, { title: 'First Lamp' })
    mark(id, 'Ines counted 2 lamps that night.')
    const old = await makeBackup()
    const l = mark(id, 'Ines counted 3 lamps that night.')
    addPieces(id, [{ ...linePiece(doc(), doc().lines[l]!), id: newId() }], (ids) => ids)
    editPiece(doc().books[id]!.pieceIds[0]!, { caption: 'By hand' })
    return { id, old }
  }
  test('asks first, and changes nothing when the author says no', async () => {
    const { old } = await twoTimes()
    const before = doc()
    const asked: string[][] = []
    const r = await restoreBackup(old, async (names) => { asked.push(names); return false })
    expect(asked).toEqual([['First Lamp']])
    expect(r).toEqual({ ok: false, says: 'Nothing was changed.' })
    expect(doc()).toBe(before)
  })
  test('goes back when the author says yes, and one Undo brings the newer work back', async () => {
    const { id, old } = await twoTimes()
    let asked = 0
    expect(await restoreBackup(old, async () => { asked++; return true })).toMatchObject({ ok: true, books: 1 })
    expect(asked).toBe(1)
    expect(doc().books[id]!.pieceIds).toEqual([])
    undo()
    expect(doc().pieces[doc().books[id]!.pieceIds[0]!]!.caption).toBe('By hand')
  })
  test('does not ask when the book here is the same, or is not here', async () => {
    const id = await addBook(novel('Ines'))
    mark(id, 'Ines counted 2 lamps that night.')
    const now = await makeBackup()
    const never = async () => { throw new Error('asked') }
    expect(await restoreBackup(now, never)).toMatchObject({ ok: true })
    await deleteEverything()
    expect(await restoreBackup(now, never)).toMatchObject({ ok: true })
  })
})

test('pasted lines over the limit are counted, not dropped without a word', async () => {
  const id = await addBook(novel('Ines'))
  const r = pasteLines(id, Array.from({ length: 230 }, (_, n) => `A line of my own, number ${n + 1}, about the sea.`).join('\n'))
  expect(r).toMatchObject({ over: 30 })
  expect(pasteLines(id, 'One more of my own about the sea.')).toMatchObject({ over: 0 })
})

test('a setting saved here leaves the ones another tab saved', async () => {
  await saveSettings({ textSize: 2 })
  // Another tab saves a pen name. This one still holds the settings it read before.
  await (await db()).put('meta', { ...(await getMeta<object>('settings')), pen: 'Ada Vale' }, 'settings')
  await saveSettings({ website: 'adavale.example' })
  await flush()
  expect(await getMeta('settings')).toMatchObject({ pen: 'Ada Vale', website: 'adavale.example', textSize: 2 })
  expect(useStore.getState().settings).toMatchObject({ pen: 'Ada Vale', website: 'adavale.example' })
})

test('quick typing in a setting ends with the last letters', async () => {
  await Promise.all(['A', 'Ad', 'Ada'].map((pen) => saveSettings({ pen })))
  expect(await getMeta('settings')).toMatchObject({ pen: 'Ada' })
})

test('posts that share a caption are found', async () => {
  const { repeats } = caption
  const id = await addBook(novel('Ines'))
  const a = mark(id, 'Ines counted 2 lamps that night.')
  const b = mark(id, 'Ines counted 3 lamps that night.')
  const post = (l: string, format: 'video' | 'graphic') => ({ ...linePiece(doc(), doc().lines[l]!, format), id: `${l}-${format}` })
  addPieces(id, [post(a, 'video'), post(b, 'video'), post(a, 'graphic')], (ids) => ids)
  const list = () => doc().books[id]!.pieceIds.map((p) => doc().pieces[p]!)
  expect(repeats(list(), doc(), bookOf)).toEqual([false, false, true])
  editPiece(`${a}-graphic`, { caption: 'Another one' })
  expect(repeats(list(), doc(), bookOf)).toEqual([false, false, false])
})

test('only a browser built on WebKit is told about the seven days', async () => {
  const { clearsAfterAWeek } = await import('../../src/ui/engine.ts')
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.0.0 Mobile/15E148 Safari/604.1'
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36'
  const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
  expect([mac, phone, chrome, `${chrome} Edg/138.0.0.0`, firefox].map(clearsAfterAWeek)).toEqual([true, true, false, false, false])
})

test('a shared link has a title, a sentence and a picture that is there', () => {
  const page = readFileSync('index.html', 'utf8')
  const tag = (name: string) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`).exec(page)?.[1]
  expect(tag('og:title')).toContain('Pullquill')
  expect(tag('og:description')).toBeTruthy()
  expect(tag('twitter:card')).toBe('summary_large_image')
  const home = (JSON.parse(readFileSync('package.json', 'utf8')) as { homepage: string }).homepage
  const picture = tag('og:image')!
  expect(picture.startsWith(home)).toBe(true)
  const file = `public/${picture.slice(home.length)}`
  expect(existsSync(file)).toBe(true)
  // Read from the picture itself: the frame header of a JPEG holds its height and width.
  const b = readFileSync(file)
  let at = 2
  while (![0xc0, 0xc2].includes(b[at + 1]!)) at += 2 + b.readUInt16BE(at + 2)
  expect([tag('og:image:width'), tag('og:image:height')]).toEqual([String(b.readUInt16BE(at + 7)), String(b.readUInt16BE(at + 5))])
})
