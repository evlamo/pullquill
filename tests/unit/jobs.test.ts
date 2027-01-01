import 'fake-indexeddb/auto'
import './storage.ts'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Scene } from '../../src/scene/types.ts'

/**
 * What is saved is what the screen shows, and "saved" is said only of that.
 * Node has no canvas, so the drawing is replaced by a file that holds the words of its scene. The browser tests draw for real.
 */
const drawing = vi.hoisted(() => ({ expect: [] as unknown[], started: 0, held: [] as (() => void)[], hold: false }))
vi.mock('../../src/render/make.ts', () => ({
  makePiece: async (scene: Scene, o: { signal: AbortSignal; expect: unknown[] }) => {
    drawing.started++
    drawing.expect = o.expect
    if (drawing.hold) await new Promise<void>((ok) => { drawing.held.push(ok) })
    if (o.signal.aborted) throw new Error('stopped')
    const words = scene.cards.map((c) => (c.kind === 'words' ? c.toks.map((t) => t.text).join(' ') : c.kind)).join(' / ')
    return [{ name: 'graphic.png', blob: new Blob([`${scene.look}: ${words}`]) }]
  },
}))

const { cancel, delivered, makeOne, makeSet, useJobs } = await import('../../src/kit/jobs.ts')
const { savedAsIs } = await import('../../src/kit/ready.ts')
const { addBook, addLine, editBook, editLine, editPiece, keepPiece, linePiece, movePiece, removePiece, setLook } = await import('../../src/store/actions.ts')
const { bookOf, deleteEverything, saveSettings, undo, useStore } = await import('../../src/store/store.ts')
const { openPasted } = await import('../../src/text/open.ts')

const doc = () => useStore.getState().doc
const job = () => useJobs.getState().jobs.at(-1)!
const saved = (id: string) => savedAsIs(doc().pieces[id]!, { doc: doc(), book: bookOf, credit: useStore.getState().settings.credit })
const until = async (ok: () => boolean, what: string) => { for (let n = 0; n < 400; n++) { if (ok()) return; await new Promise((r) => { setTimeout(r, 5) }) } throw new Error(`never: ${what}`) }
/** Lets the drawing that is held go on, once it has begun. */
const go = async () => { await until(() => drawing.held.length > 0, 'a file is being made'); drawing.held.shift()!() }
const files: Blob[] = []
let coarse = false
let refuse = false

/** A book with a graphic from each of these lines in its set. */
async function set(...words: string[]) {
  const id = await addBook(openPasted(`Chapter 1\n\n${words.join('\n\n')}`))
  const text = bookOf(id)!.text
  const lines = words.map((w) => addLine(id, text.indexOf(w), text.indexOf(w) + w.length))
  return { id, lines, posts: lines.map((l) => keepPiece(linePiece(doc(), doc().lines[l]!, 'graphic')).id) }
}
const ONE = 'The first lamp was already lit.'
const TWO = 'The second lamp had been broken.'
const THREE = 'The third lamp was never hers.'
const zipped = async () => { const z = unzipSync(new Uint8Array(await files.at(-1)!.arrayBuffer())); return { names: Object.keys(z).filter((n) => n.endsWith('.png')), read: (n: string) => strFromU8(z[n]!) } }

beforeEach(async () => {
  await deleteEverything()
  useJobs.setState({ jobs: [] })
  Object.assign(drawing, { started: 0, held: [], hold: false })
  files.length = 0
  coarse = false
  refuse = false
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }))
  vi.stubGlobal('document', { createElement: () => ({ click: () => undefined, remove: () => undefined }), body: { append: () => undefined } })
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { if (refuse) throw new Error('no'); files.push(b as Blob); return 'blob:x' })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('a missing manuscript stops a set before drawing', async () => {
  const { id } = await set(ONE)
  editBook(id, { title: 'Lamp', edition: 99 })
  drawing.hold = true
  makeSet(id)
  await until(() => drawing.started > 0 || job().state !== 'running', 'a decision')
  if (drawing.started) { cancel(job().id); await go() }
  expect(drawing.started).toBe(0)
  expect(JSON.stringify(job())).toMatch(/manuscript of .Lamp/)
})

test('no saved label when the cover needed by the file is missing', async () => {
  const { id, posts } = await set(ONE)
  editBook(id, { title: 'Lamp', cover: 'absent' })
  const p = posts[0]!
  editPiece(p, { format: 'carousel' })
  const { stampOf } = await import('../../src/kit/ready.ts')
  const src = { doc: doc(), book: bookOf, credit: false, coverUrls: {} }
  const madeOf = stampOf(doc().pieces[p]!, { ...src, ...{ coverUrls: { absent: 'blob:red' } } })
  expect(madeOf).toBeTruthy()
  expect(savedAsIs({ ...doc().pieces[p]!, madeAt: 5, madeOf }, src)).toBe(false)
})

test('a set stops if each drawing changes before it is packed', async () => {
  const { id } = await set(ONE)
  drawing.hold = true
  makeSet(id)
  for (let n = 0; n < 8; n++) {
    await until(() => !!drawing.held.length || job().state !== 'running', 'a decision')
    if (job().state !== 'running') break
    editBook(id, { title: `Lamp ${n}` })
    await go()
  }
  const stopped = job().state !== 'running'
  if (!stopped) cancel(job().id)
  expect(stopped).toBe(true)
  expect(files).toHaveLength(0)
})

describe('a set', () => {
  test('compares each drawing with the words of the book', async () => {
    const { lines, posts } = await set(ONE)
    makeOne(doc().pieces[posts[0]!]!)
    await until(() => drawing.started === 1, 'a file is being made')
    expect(drawing.expect).toEqual([{ lineId: lines[0], text: ONE }])
  })
  test('has the captions and the order the screen shows when it is packed', async () => {
    const { id, posts } = await set(ONE, TWO, THREE)
    drawing.hold = true
    makeSet(id)
    await go()
    editPiece(posts[1]!, { caption: 'My new caption.' }, 'Edit the caption')
    movePiece(id, posts[2]!, 1)
    await go()
    await go()
    await until(() => job().state === 'done', 'done')
    const z = await zipped()
    expect(z.names.map((n) => /_graphic_(.*)\.png/.exec(n)![1])).toEqual(['the-first-lamp-was-already', 'the-third-lamp-was-never-hers', 'the-second-lamp-had-been'].map((n) => expect.stringContaining(n.slice(0, 12))))
    expect(z.read('captions.txt')).toContain('My new caption.')
    expect(drawing.started).toBe(3)
  })

  test('makes a post again when its words or the look changed after its file was made', async () => {
    const { id, lines } = await set(ONE, TWO)
    drawing.hold = true
    makeSet(id)
    await go()
    await until(() => job().items[0]!.state === 'done', 'the first file')
    editLine(lines[0]!, { source: 'own', words: 'The first lamp was out.', start: 0, end: 0, note: 'retyped' })
    await go()
    await go()
    await until(() => job().state === 'done', 'done')
    expect(drawing.started).toBe(3)
    const z = await zipped()
    expect(z.read(z.names[0]!)).toContain('was out.')
  })

  test('leaves out a post that was removed, and makes one that was added, while the others were made', async () => {
    const { id, posts, lines } = await set(ONE, TWO)
    drawing.hold = true
    makeSet(id)
    await go()
    removePiece(posts[0]!)
    const extra = keepPiece({ ...linePiece(doc(), doc().lines[lines[1]!]!, 'graphic'), id: 'extra', size: 'square' })
    expect(extra.id).toBe('extra')
    await go()
    await go()
    await until(() => job().state === 'done', 'done')
    expect((await zipped()).names).toHaveLength(2)
    expect(job().items.map((i) => i.piece.id)).toEqual(doc().books[id]!.pieceIds)
  })

  test('says so when every post was taken out of it', async () => {
    const { id, posts } = await set(ONE)
    drawing.hold = true
    makeSet(id)
    await until(() => drawing.held.length > 0, 'started')
    removePiece(posts[0]!)
    await go()
    await until(() => job().state === 'stopped', 'stopped')
    expect(job().says).toBe('Its posts were taken out of the set. Nothing was saved.')
    expect(files).toEqual([])
  })
})

describe('"saved"', () => {
  test('is not said when a set is cancelled, though some files were made', async () => {
    const { id, posts } = await set(ONE, TWO)
    drawing.hold = true
    makeSet(id)
    await go()
    await until(() => job().items[0]!.state === 'done', 'the first file')
    cancel(job().id)
    await go()
    expect(posts.map(saved)).toEqual([false, false])
  })

  test('is not said when saving went wrong', async () => {
    const { posts } = await set(ONE)
    refuse = true
    makeOne(doc().pieces[posts[0]!]!)
    await until(() => job().state === 'done', 'done')
    expect(job().out).toBeUndefined()
    expect(saved(posts[0]!)).toBe(false)
  })

  test('is said on a phone once the author has shared or saved it', async () => {
    const { posts } = await set(ONE)
    coarse = true
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true })
    makeOne(doc().pieces[posts[0]!]!)
    await until(() => job().state === 'done', 'done')
    expect(saved(posts[0]!)).toBe(false)
    delivered(job().id)
    expect(saved(posts[0]!)).toBe(true)
  })

  test('goes when the words or the look change, and is back when that is undone', async () => {
    const { posts, lines } = await set(ONE)
    makeOne(doc().pieces[posts[0]!]!)
    await until(() => job().state === 'done', 'done')
    expect(saved(posts[0]!)).toBe(true)
    editLine(lines[0]!, { source: 'own', words: 'The first lamp was out.', start: 0, end: 0, note: 'retyped' })
    expect(saved(posts[0]!)).toBe(false)
    undo()
    expect(saved(posts[0]!)).toBe(true)
    setLook(Object.keys(doc().series)[0]!, { look: 'thorn' })
    expect(saved(posts[0]!)).toBe(false)
    undo()
    // A caption is no part of the file.
    editPiece(posts[0]!, { caption: 'Another caption.' }, 'Edit the caption')
    expect(saved(posts[0]!)).toBe(true)
  })

  test('goes when anything else that is drawn changes: the credit, the title, the pen name', async () => {
    const { id, posts } = await set(ONE)
    editBook(id, { title: 'Lamps', pen: 'Ada Vale' })
    makeOne(doc().pieces[posts[0]!]!)
    await until(() => job().state === 'done', 'done')
    expect(saved(posts[0]!)).toBe(true)
    await saveSettings({ credit: true })
    expect(saved(posts[0]!)).toBe(false)
    await saveSettings({ credit: false })
    expect(saved(posts[0]!)).toBe(true)
    for (const change of [{ title: 'Lanterns' }, { pen: 'Ada Vole' }]) {
      editBook(id, change, `${Object.keys(change).join()}`)
      expect(saved(posts[0]!)).toBe(false)
      undo()
      expect(saved(posts[0]!)).toBe(true)
    }
    // No picture shows these.
    await saveSettings({ textSize: 2, overlay: true })
    expect(saved(posts[0]!)).toBe(true)
  })

  test('is not claimed for a post saved with a version that did not keep what the file showed', async () => {
    const { posts } = await set(ONE)
    editPiece(posts[0]!, { madeAt: 5 }, 'x')
    expect(saved(posts[0]!)).toBe(false)
  })
})
