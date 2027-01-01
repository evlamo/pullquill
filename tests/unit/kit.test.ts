import 'fake-indexeddb/auto'
import './storage.ts'
import * as fc from 'fast-check'
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, test } from 'vitest'
import { captionFor, pieceLabel, tidyTags, typeName } from '../../src/kit/caption.ts'
import { cell, postDate, safeName, today, zipSet } from '../../src/kit/export.ts'
import { fillSet, lateLast, lateLines, linesOutside, missingMoods, mixSet, pieceIsLate } from '../../src/kit/fill.ts'
import { leftOut, stopOf } from '../../src/kit/ready.ts'
import { contrast, coverColors, fromLch, hexToRgb, secondColor, toLch, tone } from '../../src/looks/color.ts'
import fonts from '../../src/generated/fonts.json' with { type: 'json' }
import { LOOK_LIST } from '../../src/looks/index.ts'
import { makeSample, SAMPLE_HEIGHTS, SAMPLE_JANE } from '../../src/samples/index.ts'
import { bestLine, breaksFor, breaksIn, compose, lineToks, settingsFor } from '../../src/scene/compose.ts'
import { groupsIn, SEAM } from '../../src/scene/grammar.ts'
import { naturalStress } from '../../src/scene/stress.ts'
import { setTitle } from '../../src/scene/layout.ts'
import { faceWith, hasLetters } from '../../src/looks/fonts.ts'
import { borrowed } from '../../src/render/draw.ts'
import type { Shown } from '../../src/text/shown.ts'
import { cardMs, countToks, joinToks, naturalBreaks, phrases, slideBreaks, splitAt, stopCost, tokenize, turnBreaks, videoBreaks } from '../../src/scene/words.ts'
import { addBook, addLine, addPieces, changePiece, clearLate, editBook, editLine, keepPiece, linePiece, markMade, movedBook, moveBook, moveToPlace, pasteLines, pieceFor, removeBook, removeLine, removePiece, replaceText, varySet, whereElse } from '../../src/store/actions.ts'
import { makeBackup, restoreBackup } from '../../src/store/backup.ts'
import { closeDb } from '../../src/store/db.ts'
import { DEFAULT_LOOK, isLost, linesOf, linesShown, MAX_SERIES, type BookRec, type Doc, type Line, type Piece } from '../../src/store/model.ts'
import { bookOf, clearToast, commit, deleteEverything, flush, redo, reload, saveSettings, undo, useStore } from '../../src/store/store.ts'
import { chapterRange, indexBook } from '../../src/text/book.ts'
import { openPasted } from '../../src/text/open.ts'
import { showLine } from '../../src/text/shown.ts'

const novel = readFileSync('tests/fixtures/jane-eyre.txt', 'utf8')
const jane = indexBook(openPasted(novel).text)
const rec: BookRec = { id: 'b1', seriesId: 's1', title: 'Jane Eyre', pen: 'Charlotte Brontë', accent: null, note: '', where: 'example.com', tags: 'janeeyre #books', scope: 'whole', words: 1, edition: 1, hasText: true, pieceIds: [], everyDays: 2 }
const two: BookRec = { ...rec, id: 'b2', title: 'Second' }
const base: Doc = { series: { s1: { id: 's1', name: 'The Series', look: 'marked', settings: { ...DEFAULT_LOOK }, endCard: true, bookIds: ['b1', 'b2'] } }, books: { b1: rec, b2: two }, lines: {}, pieces: {}, shelf: ['s1'] }
const book = () => jane
const at = (id: string, words: string, more: Partial<Line> = {}): Line => { const start = jane.text.indexOf(words); if (start < 0) throw new Error(words); return { id, bookId: 'b1', source: 'book', start, end: start + words.length, words, quotes: 'auto', createdAt: 1, ...more } }
const piece = (more: Partial<Piece>): Piece => ({ id: 'p', bookId: 'b1', kind: 'line', format: 'video', size: 'story', lineIds: [], breaks: {}, seed: 1, ...more })

describe('what can be made', () => {
  const l1 = at('l1', 'I am no bird; and no net ensnares me;')
  const [c5] = chapterRange(jane, 5)
  const l2: Line = { ...l1, id: 'l2', start: c5 + 200, end: c5 + 260, words: jane.text.slice(c5 + 200, c5 + 260) }
  const doc: Doc = { ...base, lines: { l1, l2 } }

  test('every kind of piece, in every format, from any chapter, with the credit only when it is asked for', () => {
    const kinds = ['line', 'scene', 'trope', 'seriesOrder', 'seriesLines'] as const
    fc.assert(fc.property(fc.constantFrom(...kinds), fc.constantFrom('video', 'carousel', 'graphic'), fc.subarray(['l1', 'l2'], { minLength: 1 }), fc.boolean(), (kind, format, lineIds, credit) => {
      const p = piece({ kind, format, lineIds, size: format === 'video' ? 'story' : 'feed', tropes: ['Slow burn'] })
      expect(stopOf(p, doc, book, 'mp4')?.lost).toBeUndefined()
      const scene = compose(p, { doc, book, credit })
      expect(scene.cards.length).toBeGreaterThan(0)
      expect(scene.credit).toBe(credit)
    }))
  })

  test('the credit is off until the author turns it on', async () => {
    await deleteEverything()
    expect(useStore.getState().settings.credit).toBe(false)
    await saveSettings({ credit: true })
    const file = await makeBackup()
    await deleteEverything()
    expect(useStore.getState().settings.credit).toBe(false)
    await restoreBackup(file)
    expect(useStore.getState().settings.credit).toBe(true)
    await deleteEverything()
  })

  test('the sample can be made like any other book', () => {
    const s = makeSample()
    const books = Object.fromEntries(Object.entries(s.texts).map(([id, t]) => [id, indexBook(t)]))
    const all = Object.values(s.doc.pieces)
    expect(all.length).toBeGreaterThan(0)
    for (const p of all) expect(stopOf(p, s.doc, (id) => books[id] ?? null, 'mp4')).toBeNull()
  })
})

describe('time and breaks', () => {
  test('reading time follows the stated rule', () => {
    expect(cardMs(1, 1)).toBe(2400)
    expect(cardMs(10, 1)).toBe(4200)
    expect(cardMs(10, 0)).toBe(5250)
    expect(cardMs(10, 2)).toBe(3360)
  })

  test('breaks can never lose, add or change a word', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: jane.text.length - 900 }), fc.integer({ min: 5, max: 800 }), fc.array(fc.integer({ min: -5, max: 200 })), (from, len, cuts) => {
      const text = jane.text.slice(from, from + len).replace(/\s+/g, ' ').trim()
      if (!text) return
      const toks = tokenize(text)
      expect(splitAt(toks, cuts).map((c, n) => (n && c[0]!.space ? ' ' : '') + joinToks(c)).join('')).toBe(text)
    }))
  })

  test('no break leaves one short word alone', () => {
    let alone = 0
    let cards = 0
    for (let k = 0; k < 300; k++) {
      const p = jane.paras[200 + k * 11]
      if (!p || p.h || p.t.split(' ').length < 12 || p.t.split(' ').length > 90) continue
      const toks = tokenize(p.t)
      const parts = splitAt(toks, naturalBreaks(toks, 9, 17))
      cards += parts.length
      alone += parts.filter((c) => countToks(c) === 1 && joinToks(c).length < 8).length
    }
    expect(cards).toBeGreaterThan(200)
    expect(alone / cards).toBeLessThan(0.01)
  })

  test('stopping after punctuation is always cheaper than in the middle of a phrase', () => {
    const [a, b] = tokenize('done. The')
    const [c, d] = tokenize('the house')
    expect(stopCost(a!, b!)).toBeLessThan(stopCost(c!, d!))
  })

  test('a conversation alternates sides, and a swap turns one round', () => {
    const start = jane.text.indexOf('“My bride! What bride?')
    const p0 = jane.starts.indexOf(start)
    const lines = Object.fromEntries([0, 1, 2].map((n) => { const s = jane.starts[p0 + n]!; const t = jane.paras[p0 + n]!.t; return [`t${n}`, { ...at('x', 'I am no bird'), id: `t${n}`, start: s, end: s + t.length, words: t }] }))
    const doc = { ...base, lines }
    const sides = (swapped?: string[]) => compose(piece({ kind: 'scene', lineIds: ['t0', 't1', 't2'], swapped }), { doc, book, credit: false }).cards.flatMap((c) => (c.kind === 'words' ? [`${c.lineId}${c.side}`] : [])).filter((x, n, all) => all.indexOf(x) === n)
    expect(sides()).toEqual(['t0left', 't1right', 't2left'])
    expect(sides(['t1'])).toEqual(['t0left', 't1left', 't2left'])
  })

  test('slides end where a sentence or clause ends, all through a novel', () => {
    let [lines, breaks] = [0, 0]
    for (let k = 40; k < jane.paras.length; k += 5) {
      const text = jane.paras[k]!.t
      const n = text.split(' ').length
      if (jane.paras[k]!.h || n < 6 || n > 150) continue
      lines++
      const parts = splitAt(tokenize(text), slideBreaks({ text, paragraphs: [] } as unknown as Shown, tokenize(text)))
      const all = parts.reduce((sum, c) => sum + countToks(c), 0)
      parts.forEach((c, i) => {
        const end = joinToks(c)
        if (i === parts.length - 1) return
        breaks++
        // A pause at the least, and never after "Mr."
        expect(end, text).toMatch(/[.!?…,;:—–-][”’"')]*$|[”’"')]$/)
        expect(end, text).not.toMatch(/\b(?:Mr|Mrs|Dr|St)\.$/)
        // A slide that is not well filled needs a real end on both sides, unless the two together are more than one slide holds.
        if (countToks(c) + countToks(parts[i + 1]!) > 45) return
        for (const [slide, edge] of [[c, end], [parts[i + 1]!, end]] as const) if (countToks(slide) * 3 < all) expect(edge, text).toMatch(/[.!?…;:—][”’"')]*$/)
      })
    }
    expect(lines).toBeGreaterThan(300)
    expect(breaks).toBeGreaterThan(300)
  })

  test('a line with no natural stop stays whole, and every slide after it says something new', () => {
    const kinds = (words: string, more: Partial<Doc['books'][string]> = {}) => {
      const l: Line = { ...at('x', 'I am no bird'), id: 'c', source: 'own', words }
      const doc = { ...base, lines: { c: l }, books: { ...base.books, b1: { ...base.books.b1!, where: '', ...more } } }
      return compose(piece({ format: 'carousel', size: 'feed', lineIds: ['c'] }), { doc, book, credit: false }).cards.map((c) => (c.kind === 'words' ? joinToks(c.toks) : c.title))
    }
    for (const words of ['Leaving him was mostly a matter of getting tired.', 'He walked through the rooms like a man paying off a debt he had never agreed to owe anyone.']) {
      expect(kinds(words, { cover: 'c1' })).toEqual([words, 'Jane Eyre'])
      expect(kinds(words)).toEqual([words, 'Jane Eyre'])
      expect(kinds(words, { cover: 'c1', where: 'example.com' })).toEqual([words, 'Jane Eyre', 'example.com'])
      expect(kinds(words, { title: '', pen: '' })).toEqual([words])
    }
  })

  test('no carousel ever shows the same title, cover or words twice', () => {
    for (let k = 60; k < jane.paras.length; k += 90) for (const where of ['', 'example.com']) for (const cover of [undefined, 'c1']) {
      const words = jane.paras[k]!.t
      if (words.split(' ').length > 200) continue
      const l: Line = { ...at('x', 'I am no bird'), id: 'c', source: 'own', words }
      const { cards } = compose(piece({ format: 'carousel', size: 'feed', lineIds: ['c'] }), { doc: { ...base, lines: { c: l }, books: { ...base.books, b1: { ...rec, where, cover } } }, book, credit: false })
      expect(cards.filter((c) => c.kind === 'end' && c.title === 'Jane Eyre').length).toBeLessThanOrEqual(1)
      expect(cards.flatMap((c) => (c.kind === 'words' ? [joinToks(c.toks)] : [])).join(' ').replace(/\s+/g, '')).toBe(words.replace(/\s+/g, ''))
    }
  })

  test('a carousel holds three to ten slides, with every word on it', () => {
    for (const words of ['Stay', 'I am no bird; and no net ensnares me;', jane.paras.filter((p) => p.t.split(' ').length > 190 && p.t.split(' ').length < 220)[0]!.t]) {
      const start = jane.text.indexOf(words)
      const l: Line = start < 0 ? { ...at('x', 'I am no bird'), id: 'c', source: 'own', words } : { ...at('x', 'I am no bird'), id: 'c', start, end: start + words.length, words }
      const p = piece({ format: 'carousel', size: 'feed', lineIds: ['c'] })
      const scene = compose(p, { doc: { ...base, lines: { c: l } }, book, credit: true })
      expect(scene.cards.length).toBeGreaterThanOrEqual(3)
      expect(scene.cards.length).toBeLessThanOrEqual(10)
      expect(breaksFor(p, l, jane).every((b) => b > 0)).toBe(true)
    }
  })
})

test('a few words stay whole on a slide, unless they already stop in the middle', () => {
  const slides = (words: string) => {
    const l: Line = { ...at('x', 'I am no bird'), id: 'c', source: 'own', words }
    return compose(piece({ format: 'carousel', size: 'feed', lineIds: ['c'] }), { doc: { ...base, lines: { c: l } }, book, credit: false }).cards.map((c) => (c.kind === 'words' ? joinToks(c.toks) : c.kind))
  }
  expect(slides('Then I must go')[0]).toBe('Then I must go')
  expect(slides('I never left. I only stopped knocking.').slice(0, 2)).toEqual(['I never left.', 'I only stopped knocking.'])
})

describe('the set', () => {
  const picks = ['I am no bird; and no net ensnares me;', 'There was no possibility of taking a walk that day', 'Reader, I married him.', 'I grieve to leave Thornfield', 'I care for myself when necessary.']
  const moods = ['swoon', 'ache', 'heat', 'danger', undefined] as const
  const lines = picks.map((w, n) => at(`l${n}`, w, { mood: moods[n] }))
  const doc: Doc = { ...base, lines: Object.fromEntries(lines.map((l) => [l.id, l])) }

  test('Fill my set makes twelve, mixes types, never repeats a line in a row and ends with the late ones', () => {
    const made = fillSet(doc, rec, lines, jane)
    expect(made).toHaveLength(12)
    expect(new Set(made.map((p) => p.format)).size).toBe(3)
    expect(new Set(made.map((p) => `${p.lineIds[0]}${p.format}`)).size).toBe(12)
    made.forEach((p, n) => { if (n) expect(p.lineIds[0]).not.toBe(made[n - 1]!.lineIds[0]) })
    const all: Doc = { ...doc, pieces: Object.fromEntries(made.map((p) => [p.id, p])) }
    const late = lateLast(made.map((p) => p.id), all, () => jane).map((id) => pieceIsLate(all.pieces[id]!, all, () => jane))
    expect(late).toContain(true)
    expect(late.indexOf(true)).toBeGreaterThan(late.lastIndexOf(false))
  })

  /** Any mix of lines, late ones, conversations and pieces already there. */
  const anySet = fc.record({
    picks: fc.array(fc.record({ late: fc.boolean(), aside: fc.boolean(), mood: fc.constantFrom(...moods), words: fc.constantFrom(3, 12, 80) }), { minLength: 1, maxLength: 20 }),
    have: fc.array(fc.record({ line: fc.nat(19), format: fc.constantFrom('video' as const, 'carousel' as const, 'graphic' as const), scene: fc.boolean() }), { maxLength: 6 }),
  }).map(({ picks, have }) => {
    const [a, z] = [jane.starts[40]!, jane.starts[jane.paras.length - 60]!]
    const ls = picks.map((p, n): Line => { const start = (p.late ? z : a) + n * 40; return { id: `x${n}`, bookId: 'b1', source: 'book', start, end: start + 9, words: Array(p.words).fill('word').join(' '), quotes: 'auto', createdAt: n, mood: p.mood, ...(p.aside ? { aside: true } : {}) } })
    const seen = new Set<string>()
    const old = have.flatMap((h, n) => { const id = `x${h.line % ls.length}`; const key = `${id}${h.format}`; if (seen.has(key)) return []; seen.add(key); return [piece({ id: `h${n}`, kind: h.scene ? 'scene' : 'line', format: h.format, lineIds: h.scene ? [id, `x${(h.line + 1) % ls.length}`] : [id] })] })
    const r = { ...rec, pieceIds: old.map((p) => p.id) }
    const d: Doc = { ...base, books: { ...base.books, b1: r }, lines: Object.fromEntries(ls.map((l) => [l.id, l])), pieces: Object.fromEntries(old.map((p) => [p.id, p])) }
    const made = fillSet(d, r, ls, jane)
    const all: Doc = { ...d, pieces: { ...d.pieces, ...Object.fromEntries(made.map((p) => [p.id, p])) } }
    const ids = lateLast([...r.pieceIds, ...made.map((p) => p.id)], all, () => jane)
    return { ls, r, d, made, old, all: { ...all, books: { ...all.books, b1: { ...r, pieceIds: ids } } }, order: ids.map((id) => all.pieces[id]!) }
  })

  test('every chosen line comes once before any comes again, late ones included, and what is left out is known', () => {
    fc.assert(fc.property(anySet, ({ ls, made, old, all }) => {
      const uses = (l: Line, list: Piece[]) => list.filter((p) => p.lineIds.includes(l.id)).length
      const out = linesOutside(all, all.books.b1!, ls)
      for (const l of ls) expect(out.includes(l), l.id).toBe(!l.aside && !uses(l, [...old, ...made]))
      // Nothing is repeated while a chosen line waits.
      const chosen = ls.filter((l) => !l.aside)
      if (out.length) for (const l of ls) expect(uses(l, made), l.id).toBeLessThanOrEqual(uses(l, old) ? 0 : 1)
      // Lines that came along with a conversation wait until the chosen ones are used up.
      if (made.some((p) => ls.find((l) => l.id === p.lineIds[0])!.aside)) for (const l of chosen) expect(new Set([...old.filter((p) => p.kind === 'line'), ...made].filter((p) => p.lineIds[0] === l.id).map((p) => p.format)).size).toBe(3)
      expect(old.length + made.length).toBeLessThanOrEqual(Math.max(12, old.length))
    }), { numRuns: 400 })
  })

  test('no more than two of one kind come in a row when another is possible', () => {
    fc.assert(fc.property(anySet, ({ ls, d, old, made, order }) => {
      const mine = new Set(made.map((p) => p.id))
      const done = new Set(old.filter((p) => p.kind === 'line').map((p) => `${p.lineIds[0]}${p.format}`))
      order.forEach((p, n) => {
        if (!mine.has(p.id)) return
        const two = order.slice(Math.max(0, n - 2), n)
        if (two.length === 2 && two.every((x) => x.format === p.format)) {
          // Only then: the lines that could come here had nothing else left.
          const late = pieceIsLate(p, d, () => jane)
          const aside = !!ls.find((l) => l.id === p.lineIds[0])!.aside
          const could = ls.filter((l) => !!l.aside === aside && pieceIsLate(piece({ lineIds: [l.id] }), d, () => jane) === late && !two[1]!.lineIds.includes(l.id))
          for (const l of could) for (const f of ['video', 'carousel', 'graphic']) if (f !== p.format) expect(done.has(`${l.id}${f}`), `${l.id} ${f}`).toBe(true)
        }
        done.add(`${p.lineIds[0]}${p.format}`)
      })
    }), { numRuns: 400 })
  })

  test('the reviewer’s set: a conversation, tropes and a late line', () => {
    const talk = [0, 1, 2].map((n) => at(`t${n}`, 'I grieve to leave Thornfield', { id: `t${n}`, start: 9000 + n * 50, end: 9020 + n * 50, words: 'short reply', ...(n ? { aside: true } : {}) }))
    const all = [...lines, ...talk]
    const old = [piece({ id: 'a', kind: 'scene', lineIds: ['t0', 't1', 't2'] }), piece({ id: 'b', kind: 'trope', hook: 'x' }), piece({ id: 'c', kind: 'trope', format: 'graphic', hook: 'x' })]
    const r = { ...rec, pieceIds: ['a', 'b', 'c'] }
    const d: Doc = { ...doc, books: { ...doc.books, b1: r }, lines: Object.fromEntries(all.map((l) => [l.id, l])), pieces: Object.fromEntries(old.map((p) => [p.id, p])) }
    const made = fillSet(d, r, all, jane)
    expect(made).toHaveLength(9)
    for (const l of lines) expect(made.some((p) => p.lineIds[0] === l.id), l.words).toBe(true)
    expect(made.some((p) => ['t1', 't2'].includes(p.lineIds[0]!))).toBe(false)
    expect(made.slice(-2).map((p) => p.lineIds[0]).sort()).toEqual(['l2', 'l4'])
  })

  test('neighbors in a set get different versions of one look, and it can be turned off', () => {
    fc.assert(fc.property(anySet, ({ order }) => {
      const mix = mixSet(order)
      const ground = (p: Piece) => (mix[p.id] ?? p.mix)!.ground
      order.forEach((p, n) => { if (n) expect(ground(p)).not.toBe(ground(order[n - 1]!)) })
      // Half of them, or more, keep the background the author chose.
      expect(order.filter((p) => ground(p) === 0).length).toBeGreaterThanOrEqual(Math.floor(order.length / 2))
    }))
    // What was made or chosen by hand stays.
    const kept = [piece({ id: 'a', madeAt: 1 }), piece({ id: 'b' }), piece({ id: 'c', mix: { ground: 1, place: 0 } })]
    expect(mixSet(kept)).toEqual({ b: { ground: 2, place: 1 } })
    const s = base.series.s1!
    const p = piece({ mix: { ground: 2, place: 1 } })
    expect(settingsFor(p, s)).toMatchObject({ ground: 2, place: 'lower' })
    expect(settingsFor(p, { ...s, settings: { ...s.settings, ground: 2, place: 'lower' } })).toMatchObject({ ground: 1, place: 'upper' })
    expect(settingsFor(p, { ...s, same: true })).toEqual(s.settings)
    // Only a place the app chose is held near the middle, never one the author chose.
    expect(settingsFor(p, s).varied).toBe(true)
    for (const mix of [undefined, { ground: 2, place: 0 }, { ground: 2, place: 1, placed: true }] as Piece['mix'][]) expect(settingsFor(piece({ mix }), s).varied).toBeUndefined()
  })

  test('lists tell a conversation, tropes and series pieces from a single line', () => {
    const p = (more: Partial<Piece>) => { const x = piece(more); return `${typeName(x)}. ${pieceLabel(x, doc, book)}` }
    expect(p({ lineIds: ['l2'] })).toBe('Video. Reader, I married him.')
    expect(p({ kind: 'scene', lineIds: ['l2', 'l1'] })).toBe('Conversation, video. 2 lines, from “Reader, I married him.”')
    expect(p({ kind: 'trope', format: 'graphic', hook: 'She stayed.', tropes: ['Slow burn'] })).toBe('Tropes, graphic, tall. She stayed. Slow burn')
    expect(p({ kind: 'trope', format: 'graphic', hook: '“Would you stay?”', tropes: ['Second chance', 'Slow burn'] })).toBe('Tropes, graphic, tall. “Would you stay?” Second chance, Slow burn')
    expect(p({ kind: 'trope', format: 'graphic', hook: 'One bed', tropes: ['Slow burn'] })).toBe('Tropes, graphic, tall. One bed, Slow burn')
    expect(p({ kind: 'seriesOrder', format: 'carousel' })).toBe('Series in order, carousel, tall. Jane Eyre, Second')
  })

  test('two sizes of one kind of picture have two names', () => {
    const name = (more: Partial<Piece>) => typeName(piece(more))
    expect((['feed', 'square', 'story', 'wide'] as const).map((size) => name({ format: 'graphic', size }))).toEqual(['Graphic, feed', 'Graphic, square', 'Graphic, tall', 'Graphic, newsletter'])
    expect(name({ format: 'carousel', size: 'feed' })).toBe('Carousel')
    expect(name({ format: 'carousel', size: 'story' })).toBe('Carousel, tall')
    // No two posts of a full set about the same line go by the same name.
    const made = fillSet(doc, rec, lines, jane)
    const names = made.map((p) => `${typeName(p)}. ${pieceLabel(p, doc, book)}`)
    expect(new Set(names).size).toBe(names.length)
  })

  test('a browser that can’t make video gets a set of graphics and carousels only', () => {
    for (const ls of [lines, lines.slice(0, 1)]) {
      const made = fillSet(doc, rec, ls, jane, 12, false)
      expect(made.length).toBe(ls.length * 2)
      expect(made.filter((p) => p.format === 'video')).toEqual([])
      expect(new Set(made.map((p) => p.lineIds[0])).size).toBe(ls.length)
    }
  })

  test('one line gives three pieces, and a full set gets no more', () => {
    expect(fillSet(doc, rec, lines.slice(0, 1), jane)).toHaveLength(3)
    const made = fillSet(doc, rec, lines, jane)
    expect(fillSet({ ...doc, pieces: Object.fromEntries(made.map((p) => [p.id, p])) }, { ...rec, pieceIds: made.map((p) => p.id) }, lines, jane)).toHaveLength(0)
  })

  test('a line that fills only two slides gets a tall graphic in the set instead of a carousel', () => {
    const own = (id: string, words: string): Line => ({ ...at('x', 'I am no bird'), id, source: 'own', words })
    const two = [own('a', 'Leaving him was mostly a matter of getting tired.'), own('b', 'I never left. I only stopped knocking.')]
    const make = (where: string) => { const r = { ...rec, where, cover: 'c1' }; const d: Doc = { ...base, books: { ...base.books, b1: r }, lines: Object.fromEntries(two.map((l) => [l.id, l])) }; return { d, r, made: fillSet(d, r, two, jane) } }
    const kinds = (made: Piece[], id: string) => made.filter((p) => p.lineIds[0] === id).map((p) => `${p.format} ${p.size}`).sort()
    const { d, r, made } = make('')
    expect(kinds(made, 'a')).toEqual(['graphic feed', 'graphic story', 'video story'])
    expect(kinds(made, 'b')).toEqual(['carousel feed', 'graphic feed', 'video story'])
    for (const p of made.filter((p) => p.format === 'carousel')) expect(compose(p, { doc: d, book, credit: false }).cards.length).toBeGreaterThanOrEqual(3)
    // Filling again finds nothing left to make.
    const full = { ...r, pieceIds: made.map((p) => p.id) }
    expect(fillSet({ ...d, books: { ...d.books, b1: full }, pieces: Object.fromEntries(made.map((p) => [p.id, p])) }, full, two, jane)).toEqual([])
    // With somewhere to send the reader there is a third slide.
    expect(kinds(make('example.com').made, 'a')).toEqual(['carousel feed', 'graphic feed', 'video story'])
  })

  test('names the moods that no post in the set has, whatever the lines have', () => {
    const missing = (made: Piece[]) => missingMoods({ ...doc, pieces: Object.fromEntries(made.map((p) => [p.id, p])) }, { ...rec, pieceIds: made.map((p) => p.id) }).map((m) => m.name)
    expect(missing(fillSet(doc, rec, lines, jane))).toEqual(['Banter'])
    expect(missing(fillSet(doc, rec, lines.slice(0, 1), jane))).toEqual(['Banter', 'Ache', 'Danger', 'Heat'])
    expect(missing([])).toHaveLength(5)
  })

  /** A set of twelve from this many lines, early ones unless they are named late, with these moods. */
  const withMoods = (count: number, moods: Record<number, Line['mood']>, late: number[] = []) => {
    const [a, z] = [jane.starts[40]!, jane.starts[jane.paras.length - 60]!]
    const ls = Array.from({ length: count }, (_, n): Line => { const start = (late.includes(n) ? z : a) + n * 60; return { id: `m${n}`, bookId: 'b1', source: 'book', start, end: start + 40, words: 'a line of eight words from this book', quotes: 'auto', createdAt: n, mood: moods[n] } })
    const made = fillSet({ ...base, lines: Object.fromEntries(ls.map((l) => [l.id, l])) }, rec, ls, jane)
    return made.map((p) => ls.find((l) => l.id === p.lineIds[0])!)
  }
  test.each([
    ['16 lines, five with a mood', 16, { 0: 'swoon', 1: 'ache', 2: 'danger', 3: 'swoon', 4: 'banter' }],
    ['18 lines, four with a mood', 18, { 0: 'swoon', 4: 'heat', 9: 'ache', 13: 'danger' }],
  ] as [string, number, Record<number, Line['mood']>][])('with more lines than places, every line with a mood is in, spread over the set: %s', (_, count, moods) => {
    const set = withMoods(count, moods)
    expect(set).toHaveLength(12)
    expect(new Set(set).size).toBe(12)
    const at = set.flatMap((l, n) => (l.mood ? [n] : []))
    expect(at).toHaveLength(Object.keys(moods).length)
    // No long stretch without one, at the start, in the middle or at the end.
    for (const [n, k] of [...at, 12].entries()) expect(k - (at[n - 1] ?? -1), at.join(' ')).toBeLessThanOrEqual(4)
    expect(at.some((k, n) => n > 0 && set[k]!.mood === set[at[n - 1]!]!.mood)).toBe(false)
  })
  test('with more lines with a mood than places, each mood still gets its turn, a rare one and a late one too', () => {
    const set = withMoods(20, { ...Object.fromEntries(Array.from({ length: 18 }, (_, n) => [n, 'swoon'])), 18: 'ache', 19: 'heat' } as Record<number, Line['mood']>, [19])
    expect(set).toHaveLength(12)
    expect(set.filter((l) => l.mood === 'ache')).toHaveLength(1)
    expect(set.at(-1)!.mood).toBe('heat')
  })
  test('whatever the lines are, a mood the author used is in the set when it has room for it', () => {
    fc.assert(fc.property(anySet, ({ ls, d, r, made, all }) => {
      const before = new Set(r.pieceIds.flatMap((id) => d.pieces[id]!.lineIds.map((x) => d.lines[x]!.mood)))
      const wants = new Set(ls.filter((l) => !l.aside && l.mood && !before.has(l.mood)).map((l) => l.mood))
      const missing = missingMoods(all, all.books.b1!).map((m) => m.id)
      if (made.length >= wants.size) for (const m of wants) expect(missing).not.toContain(m)
    }), { numRuns: 400 })
  })

  test('a book without a title is never called one, in a caption, a file name or the plan', async () => {
    const d: Doc = { ...doc, books: { b1: { ...rec, title: '', cover: 'c1' }, b2: { ...two, title: '' } } }
    const ps = [piece({ id: 'p1', lineIds: ['l0'] }), piece({ id: 'p2', kind: 'seriesOrder' }), piece({ id: 'p3', kind: 'seriesLines', lineIds: ['l0'] })]
    expect(captionFor(ps[0]!, d, book)).toContain('\n\nCharlotte Brontë\n\n')
    const z = unzipSync(new Uint8Array(await (await zipSet({ ...d.books.b1!, pieceIds: [] }, ps.map((p) => ({ piece: p, files: [{ name: 'video.mp4', blob: new Blob(['v']) }] })), d, book)).arrayBuffer()))
    expect([...Object.keys(z), ...['captions.txt', 'what-to-post.txt', 'what-to-post.csv'].map((n) => strFromU8(z[n]!))].join('\n')).not.toMatch(/untitled/i)
    expect(Object.keys(z)[0]).toMatch(/^01_book_video_/)
    // One book of a series with a title keeps its number in the list.
    expect(captionFor(ps[1]!, { ...d, books: { ...d.books, b2: two } }, book)).toBe('The Series\n\n2. Second\n\nCharlotte Brontë\n\nexample.com\n\n#janeeyre #books')
  })

  test('a caption uses only the author’s own words', () => {
    const p = piece({ lineIds: ['l0'] })
    // Both marks are missing here, so none is added. The line offers them instead.
    expect(captionFor(p, doc, book)).toBe('I am no bird; and no net ensnares me;\n\nJane Eyre, Charlotte Brontë\n\nexample.com\n\n#janeeyre #books')
    expect(captionFor({ ...p, caption: '' }, doc, book)).toBe('')
    expect(tidyTags('Romance, #romance  ##dark')).toBe('#Romance #dark')
    expect(tidyTags('#Fantasy;love;#slowburn#booktok')).toBe('#Fantasy #love #slowburn #booktok')
  })

  test('file names are fit for every system', () => {
    expect(safeName('L’été: “Où?” / <b>')).toBe('lete-ou-b')
    expect(safeName('CON')).toBe('con-book')
    expect(safeName('***')).toBe('untitled')
    fc.assert(fc.property(fc.string({ unit: 'grapheme', maxLength: 300 }), (t) => { expect(safeName(t)).toMatch(/^[^<>:"/\\|?*\x00-\x1f. ]{1,50}$/) }))
    expect(postDate('2027-02-27', 2, 1)).toBe('2027-03-01')
    expect(postDate(undefined, 2, 1)).toBeNull()
    // Late in the evening it is still today on the author's own clock.
    expect(today(new Date(2026, 11, 23, 23, 42))).toBe('2026-12-23')
    expect(today(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01')
  })

  test('what keeps a post out of the download is known before it starts, and said', () => {
    const none: BookRec = { ...rec, title: '', pen: '', where: '' }
    const long: Line = { ...at('long', 'I am no bird'), source: 'own', words: 'word '.repeat(200).trim() }
    const lost: Line = { ...at('lost', 'I am no bird; and no net ensnares me;'), start: 0, end: 0 }
    const d: Doc = { ...doc, lines: { ...doc.lines, long, lost } }
    const bare: Doc = { ...d, books: { ...d.books, b1: none } }
    const why = (p: Piece, x = d, video: 'mp4' | 'webm' | 'none' = 'mp4') => stopOf(p, x, book, video)?.tag
    const slides = piece({ format: 'carousel', size: 'feed', lineIds: ['l2'] })
    expect(why(slides)).toBeUndefined()
    expect(why(slides, bare)).toBe('Only one slide')
    expect(why(slides, { ...bare, books: { ...bare.books, b1: { ...none, cover: 'c1' } } })).toBeUndefined()
    expect(why({ ...slides, format: 'graphic' }, bare)).toBeUndefined()
    expect(why({ ...slides, kind: 'trope', lineIds: [], hook: 'Only a hook.' }, bare)).toBe('Only one slide')
    expect(why(piece({ format: 'carousel', kind: 'scene', lineIds: ['long', 'long', 'long', 'long', 'long', 'long'] }))).toBe('Over ten slides')
    expect(why(piece({ lineIds: ['long'] }))).toBe('Over a minute')
    expect(why(piece({ lineIds: ['l0'] }), d, 'none')).toBe('Needs another browser')
    expect(why(piece({ lineIds: ['l0'] }), d, 'webm')).toBeUndefined()
    for (const format of ['video', 'graphic'] as const) expect(why(piece({ format, lineIds: ['lost'] }), d, 'none')).toBe('Words changed')
    expect(why(piece({ kind: 'scene', lineIds: ['l0', 'lost'] }))).toBe('Words changed')
    const stops = [piece({ lineIds: ['lost'] }), piece({ lineIds: ['lost'], format: 'graphic' }), piece({ lineIds: ['l0'] }), piece({ lineIds: ['l0'], format: 'graphic' })].map((p) => stopOf(p, d, book, 'none'))
    expect(leftOut(stops)).toBe('3 of 4 posts will be left out of the download: 2 have words that changed in the new edition; 1 is a video, and this browser can’t make video.')
    expect(leftOut(stops.slice(1))).toBe('2 of 3 posts will be left out of the download: 1 has words that changed in the new edition; 1 is a video, and this browser can’t make video.')
    expect(leftOut(stops.slice(2))).toBe('1 of 2 posts will be left out of the download, because it is a video, and this browser can’t make video.')
    expect(leftOut([null, null])).toBe('')
  })

  test('the ZIP has every piece, the captions and the plan, and a formula is made harmless', async () => {
    expect(cell('=1+1')).toBe('"\'=1+1"')
    const made = fillSet(doc, rec, lines, jane).slice(0, 3)
    const all: Doc = { ...doc, pieces: Object.fromEntries(made.map((p) => [p.id, { ...p, caption: '=HYPERLINK("x")' }])) }
    const blob = (t: string) => new Blob([t])
    const z = unzipSync(new Uint8Array(await (await zipSet({ ...rec, startDate: '2027-01-01' }, [
      { piece: all.pieces[made[0]!.id]!, files: [{ name: 'video.mp4', blob: blob('v') }] },
      { piece: all.pieces[made[1]!.id]!, files: [{ name: '01.png', blob: blob('a') }, { name: '02.png', blob: blob('b') }] },
      { piece: all.pieces[made[2]!.id]!, files: null },
    ], all, book)).arrayBuffer()))
    const names = Object.keys(z)
    expect(names).toHaveLength(6)
    expect(names[0]).toMatch(/^01_2027-01-01_jane-eyre_.*\.mp4$/)
    expect(names[1]).toMatch(/^02_2027-01-03_.*\/02_.*_01\.png$/)
    expect(strFromU8(z['what-to-post.csv']!)).toContain('"\'=HYPERLINK(""x"")"')
    expect(strFromU8(z['what-to-post.txt']!)).toContain('Not made')
    expect(strFromU8(z['captions.txt']!)).toContain('Jan 5')
  })
})

describe('the sample', () => {
  test('both books have three exact lines and three pieces', () => {
    const s = makeSample()
    for (const id of [SAMPLE_JANE, SAMPLE_HEIGHTS]) {
      const b = indexBook(s.texts[id]!)
      const l = linesOf(s.doc, id)
      expect(l).toHaveLength(3)
      for (const x of l) expect(b.text.slice(x.start, x.end)).toBe(x.words)
      const looks = s.doc.books[id]!.pieceIds.map((p) => s.doc.pieces[p]!.mix!.ground)
      expect(looks).toHaveLength(3)
      expect(looks.every((g, n) => n === 0 || g !== looks[n - 1]), 'neighbors differ').toBe(true)
    }
    expect(JSON.stringify(s.texts)).not.toMatch(/gutenberg/i)
  })
})

describe('colors', () => {
  test('every pair in the app is readable', () => {
    const on: [string, string, number][] = [['#1B1F5E', '#FFFFFF', 4.5], ['#1B1F5E', '#ECECF6', 4.5], ['#565A86', '#FFFFFF', 4.5], ['#565A86', '#ECECF6', 4.5], ['#7B7FA8', '#FFFFFF', 3], ['#7B7FA8', '#ECECF6', 3], ['#FFFFFF', '#14132B', 4.5], ['#B9BBDC', '#14132B', 4.5], ['#7F82B4', '#14132B', 3], ['#FF8FBE', '#14132B', 3], ['#FFB4A9', '#14132B', 4.5], ['#B3261E', '#FFFFFF', 4.5], ['#B3261E', '#ECECF6', 4.5], ...['#FF8FBE', '#FFC53D', '#6BB8FF', '#3CCFA4', '#FF7A66', '#FFD3E4'].map((c): [string, string, number] => ['#1B1F5E', c, 4.5])]
    for (const [a, b, least] of on) expect(contrast(a, b), `${a} on ${b}`).toBeGreaterThanOrEqual(least)
  })

  test('every look stays readable on every ground, with ten hard cover colors', () => {
    const hard = [null, '#ffffff', '#000000', '#ffff00', '#ff0000', '#00ff00', '#0000ff', '#808080', '#fff8e7', '#1a0a2e', '#ff69b4']
    for (const look of LOOK_LIST) for (const g of [0, 1, 2]) for (const c of hard) {
      const p = look.palette(g, c)
      const worst = Math.min(...p.grounds.map((x) => contrast(p.ink, x)))
      // Cold Open sets each block in its own ink, so it is measured on real pixels in the browser tests.
      if (look.id !== 'cold') expect(worst, `${look.id} ${g} ${c}`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('warm covers', () => {
  const warm = { yellow: '#f2c230', gold: '#b8892b', orange: '#e8762c' }
  /** Olive is a dark or middling yellow or yellow-green with some strength to it. */
  const olive = (hex: string) => { const c = toLch(hex); return c.c > 0.045 && c.l < 0.6 && c.h > 84 && c.h < 135 }

  test('a yellow that is darkened goes to amber, and never to olive', () => {
    expect(olive(fromLch({ ...toLch(warm.yellow), l: 0.4 })), 'what it would be without help').toBe(true)
    for (const hex of Object.values(warm)) for (let l = 0.15; l < 0.6; l += 0.05) expect(olive(tone(toLch(hex), { l })), `${hex} at ${l.toFixed(2)}`).toBe(false)
  })
  test('no ground, shape or lettering in any look turns olive for a yellow, gold or orange cover', () => {
    for (const look of LOOK_LIST) for (const g of [0, 1, 2]) for (const [name, hex] of Object.entries(warm))
      for (const [part, v] of Object.entries(look.palette(g, hex)).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x] as const) : [[k, v] as const])))
        // The leaves in Thorn are leaves, and may be green.
        if (typeof v === 'string' && part !== 'leaf' && /^#[0-9a-f]{6}$/i.test(v)) expect(olive(v), `${look.id} ${g} ${name} ${part} ${v}`).toBe(false)
  })
  test('red stays red, and other hues keep their own', () => {
    for (const hex of ['#c4262e', '#2458c4', '#1f8a4c', '#8a3fb0']) for (const l of [0.25, 0.4, 0.8]) {
      const [a, b] = [toLch(hex).h, toLch(tone(toLch(hex), { l })).h]
      expect(Math.abs(((a - b + 540) % 360) - 180), `${hex} at ${l}`).toBeLessThan(6)
    }
    const slow = LOOK_LIST.find((l) => l.id === 'burn')!
    for (const x of slow.palette(2, '#c4262e').grounds) expect(Math.abs(toLch(x).h - toLch('#c4262e').h), x).toBeLessThan(8)
  })
  const far = (a: string, b: string) => Math.abs(((toLch(a).h - toLch(b).h + 540) % 360) - 180)
  test('Meet Cute uses only the hue of the cover, or another color that is really on it', () => {
    const meet = LOOK_LIST.find((l) => l.id === 'meet')!
    for (const hex of ['#f2c230', '#b8892b', '#fff1cf', '#c4262e', '#1f8a4c', '#2458c4']) for (const g of [0, 1, 2]) {
      const p = meet.palette(g, hex)
      // A yellow may turn to amber as it darkens, as dye does.
      for (const x of [...p.grounds, p.band as string]) if (toLch(x).c > 0.02) expect(far(x, hex), `${hex} ${g} ${x}`).toBeLessThan(36)
      const with2 = meet.palette(g, hex, '#7a2fb0')
      expect(with2.grounds).toEqual(p.grounds)
      expect(far(with2.band as string, '#7a2fb0')).toBeLessThan(12)
    }
    for (const gray of ['#808080', '#ffffff', '#111111']) for (const g of [0, 1, 2]) for (const x of meet.palette(g, gray).grounds) expect(toLch(x).c, `${gray} ${g} ${x}`).toBeLessThan(0.02)
  })
  test('the second color is one of the cover’s own, and clearly another', () => {
    expect(secondColor('#b8892b', ['#b8892b', '#d9a441', '#1d2a5c'])).toBe('#1d2a5c')
    expect(secondColor('#b8892b', ['#b8892b', '#d9a441', '#eeeeee'])).toBeUndefined()
    expect(secondColor('#808080', ['#808080', '#c4262e'])).toBe('#c4262e')
    expect(secondColor(null, ['#c4262e'])).toBeUndefined()
  })
  test('the shades where two cover colors meet are not offered', () => {
    const [a, b] = [hexToRgb('#f2c230'), hexToRgb('#1d2a5c')]
    const px: number[] = []
    for (let n = 0; n < 10_000; n++) {
      const t = n < 6000 ? 0 : n < 9000 ? 1 : ((n % 5) + 1) / 6
      px.push(...a.map((v, k) => Math.round(v + (b[k]! - v) * t)), 255)
    }
    const got = coverColors(new Uint8ClampedArray(px))
    expect(got.slice().sort()).toEqual(['#1d2a5c', '#f2c230'])
  })
})

test('in Thorn every capital of a stressed word comes from the plain face, and the small letters from the old one', () => {
  const files = (fonts as unknown as Record<string, { files: { url: string; unicodeRange: string }[] }>)['grenze-gotisch']!.files
  const has = (range: string, code: number) => range.split(',').some((r) => { const [a, b] = r.trim().replace('U+', '').split('-').map((x) => parseInt(x, 16)); return code >= a! && code <= (b ?? a!) })
  const from = (c: number) => [...new Set(files.filter((f) => has(f.unicodeRange, c)).map((f) => f.url.split('/')[1]))]
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZÉÖŁ') expect(from(c.charCodeAt(0)), c).toEqual(['grenze'])
  for (const c of 'abcdefghijklmnopqrstuvwxyzéöł') expect(from(c.charCodeAt(0)), c).toEqual(['grenze-gotisch'])
})

describe('stressed words', () => {
  const l = at('l1', 'I am no bird; and no net ensnares me;')
  const other = at('l2', 'I am a free human being')
  const scene = (look: 'thorn' | 'cold' | 'marked', more: Partial<Piece>, lines: Line[]) => compose(piece({ lineIds: lines.map((x) => x.id), ...more }), { doc: { ...base, series: { s1: { ...base.series.s1!, look } }, lines: Object.fromEntries(lines.map((x) => [x.id, x])) }, book, credit: false })
  const marked = (toks: { key?: boolean }[]) => toks.flatMap((t, n) => (t.key ? [n] : []))
  /** The stressed words of a scene, line by line, as the looks draw them. */
  const stressIn = (s: ReturnType<typeof compose>, lines: Line[]) => {
    const all = s.cards.flatMap((c) => (c.kind === 'words' ? c.toks : []))
    let from = 0
    return lines.map((l) => { const count = lineToks(l, jane, s.look).length; return marked(all.slice(from, (from += count))) })
  }

  test.each([
    ['“I will never forgive you,” she whispered.', '“I will never forgive you,”'],
    ['“You burned the rice,” Teo said.', '“You burned the rice,”'],
    ['“You burned the rice,” said Teo.', '“You burned the rice,”'],
    ['“Stay,” he said.', '“Stay,”'],
    ['“Don’t,” she said. “Don’t you dare be kind to me now.”', 'kind to me now.”'],
    ['She smiled. “You always were a terrible liar.”', '“You always were a terrible liar.”'],
    ['‘I will never forgive you,’ she whispered.', '‘I will never forgive you,’'],
    ['"You burned the rice," Teo said.', '"You burned the rice,"'],
    ['never forgive you,” she whispered', 'never forgive you,”'],
    ['I will never forgive you, she whispered.', 'I will never forgive you,'],
    ['Would you stay? asked the duke.', 'Would you stay?'],
    ['“Watch me,” she said, and she turned the key.', '“Watch me,”'],
    ['There was nothing left to say, and we said it anyway.', 'and we said it anyway.'],
    ['Then I must go', 'must go'],
    ['Stay.', ''],
    ['“I left you.”', ''],
    // The turn comes last, and it is never the setup that is stressed.
    ['He lied. I let him.', 'I let him.'],
    ['“I hated you,” she said, “until I didn’t.”', '“until I didn’t.”'],
    ['I didn’t fall for him. I was pushed.', 'I was pushed.'],
    ['We were happy. It was a Tuesday.', 'It was a Tuesday.'],
    ['“Don’t go.” He went.', 'He went.'],
    ['“You’re late,” he said. “You’re dead,” I said.', '“You’re dead,”'],
    // A few words beside "he growled" are stressed whole, whatever they are.
    ['“Mine,” he growled.', '“Mine,”'],
    ['“You should be,” he said.', '“You should be,”'],
    ['“It is,” said the duke.', '“It is,”'],
  ])('left alone, %s stresses %s', (line, words) => {
    const toks = tokenize(line)
    const on = naturalStress(toks)
    expect(joinToks(on.map((n) => toks[n]!))).toBe(words)
    expect(on).toEqual(on.map((_, k) => on[0]! + k))
  })
  test('no speech tag is ever stressed, all through a novel', () => {
    let [n, after] = [0, 0]
    for (const p of jane.paras) {
      if (p.h || !p.t.startsWith('“') || p.t.length > 400) continue
      const toks = tokenize(p.t)
      const on = naturalStress(toks)
      if (!on.length) continue
      n++
      // In a few words, the turn may be what happens after the speech, as in “Don’t go.” He went. Then nobody speaks in it.
      const words = joinToks(toks.slice(on[0]!))
      if (p.t.split(' ').length <= 12 && p.t.slice(p.t.lastIndexOf('”') + 1).includes(words)) {
        expect(words, p.t).not.toMatch(/\b(?:said|asked|cried|replied|answered|exclaimed|returned|murmured|whispered|inquired|continued|added)\b/)
        after++
        continue
      }
      // Counted here from the marks alone: the first and the last stressed word both stand inside speech.
      for (const k of [on[0]!, on.at(-1)!]) {
        const before = joinToks(toks.slice(0, k + 1))
        const open = before.lastIndexOf('“')
        expect(open, p.t).toBeGreaterThanOrEqual(0)
        expect(before.slice(open), p.t).not.toMatch(/”[^—–-]/)
      }
    }
    expect(n).toBeGreaterThan(800)
    expect(after).toBeLessThan(20)
  })
  test('what the look picks is the same in a video, a carousel and a graphic, and in Pieces', () => {
    const lines = ['“Watch me,” she said, and she turned the key.', '“I will never forgive you,” she whispered.', '“You burned the rice,” Teo said.', 'We were always kinder in daylight. The house was quiet after that. Nobody came down the stairs until the lamps were lit.'].map((words, n): Line => ({ ...l, id: `o${n}`, source: 'own', words }))
    for (const look of ['thorn', 'cold'] as const) for (const x of lines) for (const format of ['video', 'carousel', 'graphic'] as const) for (const breaks of [{}, { [x.id]: [3, 6] }] as Record<string, number[]>[])
      expect(stressIn(scene(look, { format, breaks }, [x]), [x]), `${look} ${format} ${x.words}`).toEqual([marked(lineToks(x, null, look))])
    expect(marked(compose(piece({ kind: 'trope', format: 'graphic', hook: '“You burned the rice,” Teo said.', tropes: ['Slow burn'] }), { doc: { ...base, series: { s1: { ...base.series.s1!, look: 'cold' } } }, book, credit: false }).cards.flatMap((c) => (c.kind === 'words' ? c.toks : [])))).toEqual([0, 1, 2, 3])
  })

  test('the chosen words are the same in a video, a carousel and a graphic, however the cards break', () => {
    const mine = { ...l, stress: [3, 7] }
    for (const look of ['thorn', 'cold', 'marked'] as const) for (const format of ['video', 'carousel', 'graphic'] as const) for (const breaks of [{}, { l1: [2, 5] }] as Record<string, number[]>[])
      expect(stressIn(scene(look, { format, breaks }, [mine]), [mine]), `${look} ${format}`).toEqual([[3, 7]])
    for (const format of ['video', 'carousel', 'graphic'] as const) expect(stressIn(scene('thorn', { format, kind: 'scene' }, [mine, other]), [mine, other])[0], format).toEqual([3, 7])
  })
  test('choosing none leaves none, and a line left alone shows what the look picks', () => {
    const none = { ...l, stress: [] }
    for (const look of ['thorn', 'cold'] as const) {
      expect(stressIn(scene(look, {}, [none]), [none])).toEqual([[]])
      const natural = stressIn(scene(look, { format: 'graphic' }, [l]), [l])[0]!
      expect(natural.length).toBeGreaterThan(0)
      expect(natural.at(-1)).toBe(lineToks(l, jane, look).length - 1)
    }
    expect(stressIn(scene('marked', {}, [l]), [l])).toEqual([[]])
  })
})

describe('words that belong together', () => {
  const cards = (text: string) => { const toks = tokenize(text); return splitAt(toks, videoBreaks({ text, paragraphs: [] } as unknown as Shown, toks)).map(joinToks) }
  const sentences = () => jane.paras.filter((p) => !p.h).flatMap((p) => p.t.match(/[^.!?]+[.!?]+[”"’]?/g) ?? []).map((s) => s.trim())
  // The small words the reviewer counted by. They are kept apart from the lists the app uses.
  const SMALL = new Set('of it on to for in at by with from up out off that this there here her him me you us them his my your its the a an and or but was is are be been did do had has have he she i we they as so if one all'.split(' '))
  const small = (w: string) => SMALL.has(w.toLowerCase().replace(/[^\p{L}]/gu, ''))

  test.each([
    ['He had promised himself he would never again fall in love with a woman who could outshoot him.', []],
    ['She put the lamp down between them so that he would have to look at it and not at her, and he looked at her anyway.', ['She put the lamp down between them', 'so that he would have to look at it and not at her,', 'and he looked at her anyway.']],
    ['He was the kind of man who apologized to furniture and he had never once apologized to me.', ['He was the kind of man who apologized to furniture', 'and he had never once apologized to me.']],
    ['I wanted to tell him that I had loved him since the summer the river took the bridge.', ['I wanted to tell him that I had loved him', 'since the summer the river took the bridge.']],
    ['He kissed her as if the world were ending and he had been the one to end it.', ['He kissed her as if the world were ending', 'and he had been the one to end it.']],
  ])('a video cuts no phrase in two: %s', (text, want) => {
    expect(cards(text)).toEqual(want.length ? want : [text])
  })
  test('without a mark, a card of a video stops only before a word that begins a clause, all through a novel', () => {
    const CLAUSE = /^(?:and|but|or|nor|yet|that|which|who|whom|whose|what|when|whenever|where|wherever|while|if|though|although|because|since|until|till|unless|before|after|as|so|than|for|like)$/i
    const bad: string[] = []
    let [stops, long, all] = [0, 0, 0]
    for (const s of sentences()) {
      const n = s.split(' ').length
      if (n < 5 || n > 40) continue
      const parts = cards(s)
      all += parts.length
      long += parts.filter((c) => c.split(' ').length > 17).length
      parts.slice(1).forEach((c, k) => {
        stops++
        if (!/[^\p{L}\p{N}]$/u.test(parts[k]!) && !CLAUSE.test(c.split(' ')[0]!) && !/^[“"‘(]/.test(c)) bad.push(`${parts[k]} || ${c}`)
      })
    }
    expect(stops).toBeGreaterThan(3000)
    expect(bad).toEqual([])
    // A longer card is the price. Few of them are really long.
    expect(long / all).toBeLessThan(0.03)
  })
  test('a turn in a conversation and a long hook follow the same rule', () => {
    const words = 'He had promised himself he would never again fall in love with a woman who could outshoot him.'
    const l: Line = { ...at('x', 'I am no bird'), id: 'o', source: 'own', words }
    const parts = (more: Partial<Piece>) => compose(piece(more), { doc: { ...base, lines: { o: l, o2: { ...l, id: 'o2' } } }, book, credit: false }).cards.flatMap((c) => (c.kind === 'words' ? [joinToks(c.toks)] : []))
    for (const got of [parts({ kind: 'scene', lineIds: ['o', 'o2'] }), parts({ kind: 'trope', hook: words, tropes: ['Slow burn'] })]) {
      expect(got.length).toBeGreaterThan(1)
      for (const c of got) expect(c).not.toMatch(/^(?:in|with|to|at|of) /)
    }
  })

  test.each([
    ['I had been brave for nine years, and I was so tired of it.', 'so tired of it.'],
    ['“I’m not afraid of you.”', 'not afraid of you.”'],
    // Three lines that once broke badly, and more of the same kind.
    ['I was not the first wife. I was not even the first this year.', 'not even the first this year.'],
    ['She had three rules, and he was all of them.', 'he was all of them.'],
    ['“You ought to come, for the light is long and dawn is early this time of year.”', 'early this time of year.”'],
    ['I hardly knew him.', 'hardly knew him.'],
    ['It was not entirely his own blood.', 'not entirely his own blood.'],
    ['She wanted to hate him for it.', 'to hate him for it.'],
    ['He looked at me like I was the last good thing in the world.', 'the last good thing in the world.'],
    ['“I would burn it all down for you.”', 'burn it all down for you.”'],
    ['“I beg your pardon?”', 'beg your pardon?”'],
    ['“I love you, and I am so sick of it.”', 'so sick of it.”'],
    ['She had spent eleven years learning how to live without him and he undid it with one word.', 'undid it with one word.'],
    // Two lines that once broke badly, and more of the same kind: what two sentences share is not the point, and a "not" is never left behind.
    ['It was not love at first sight. It was not even polite at first sight.', 'not even polite at first sight.'],
    ['Nobody in our family dies quietly, and my sister was not going to be the first.', 'not going to be the first.'],
    ['I was afraid of the sea. He was married to the sea.', 'He was married to the sea.'],
    ['I loved him. God help me, I loved him.', 'God help me, I loved him.'],
    ['He was never going to love me back.', 'never going to love me back.'],
    ['The king was dead, and I was not about to weep.', 'not about to weep.'],
    ['She wasn’t going to cry.', 'wasn’t going to cry.'],
    ['She had never once asked him to stay.', 'never once asked him to stay.'],
    ['He was not the man I married.', 'not the man I married.'],
    // Nothing here stands out, so nothing is stressed.
    ['“You don’t get to do that to me.”', ''],
    ['“I do.”', ''],
  ])('a stress goes back to the word that means something: %s', (text, words) => {
    const toks = tokenize(text)
    expect(joinToks(naturalStress(toks).map((n) => toks[n]!))).toBe(words)
  })
  test('small words are never stressed by themselves, all through a novel', () => {
    let [n, none] = [0, 0]
    const bad: string[] = []
    for (const s of sentences()) {
      const count = s.split(' ').length
      if (count < 5 || count > 40) continue
      const toks = tokenize(s)
      const at = naturalStress(toks)
      const on = at.map((k) => toks[k]!.text)
      n++
      if (!on.length) none++
      // A whole speech of one to three words is stressed as it is.
      else if (on.every(small) && !(on.length < 4 && (at[0] === 0 || /^[“‘]/.test(on[0]!)) && /[”’]$/.test(on.at(-1)!))) bad.push(`${on.join(' ')} in ${s}`)
    }
    expect(n).toBeGreaterThan(6000)
    expect(bad).toEqual([])
    // Leaving a line plain is right for "I did." It is no way out for the rest.
    expect(none / n).toBeLessThan(0.02)
  })

  test('a stress never begins just after "not even", "never" or "only", and in a line of one sentence it is not most of it, all through a novel', () => {
    let [n, over] = [0, 0]
    const bad: string[] = []
    for (const s of sentences()) {
      const toks = tokenize(s)
      const [first, ...more] = naturalStress(toks)
      if (first === undefined) continue
      const on = joinToks([first, ...more].map((k) => toks[k]!))
      if (first && /^(?:not|even|never|only|hardly|barely)$|n’t$/i.test(toks[first - 1]!.text)) bad.push(`${on} in ${s}`)
      const [part, whole] = [on, s].map((t) => t.split(' ').length) as [number, number]
      if (whole <= 8) continue
      n++
      if (part * 2 > whole + 1) over++
      if (part * 3 > whole * 2 + 1) bad.push(`${on} is most of ${s}`)
    }
    expect(bad).toEqual([])
    expect(n).toBeGreaterThan(4000)
    // Now and then there is no shorter ending that means anything.
    expect(over / n).toBeLessThan(0.01)
  })

  test('a row of a title does not run past a colon or a comma to stop a word or two later', () => {
    const width = (t: string, size: number) => t.length * size * 0.5
    for (const w of [200, 260, 320, 420]) for (const title of ['The Harbor Wall: A Novel of Salt', 'Salt and Cinder: A Harbor Romance', 'Come Home, Marisol Vane, Before Dark']) {
      const { rows } = setTitle(title, width, { w, h: 200 }, { max: 40, min: 12, rows: 4, lead: 1.1 })
      expect(rows.join(' ')).toBe(title)
      for (const r of rows.slice(0, -1)) expect(r, `${w}: ${rows.join(' / ')}`).not.toMatch(/[,:] \S+(?: [^\s,]+)?$/)
    }
  })

  test('a title never leaves "the" alone between two rows, or at the end of one', () => {
    const width = (t: string, size: number) => t.length * size * 0.5
    for (const w of [120, 160, 200, 260, 320, 420]) for (const title of ['After the Door', 'The House at the Edge', 'Before a Storm', 'Queen of the Salt Road', 'A Court of Salt and Smoke']) {
      const { rows } = setTitle(title, width, { w, h: 200 }, { max: 40, min: 12, rows: 4, lead: 1.1 })
      expect(rows.join(' ')).toBe(title)
      rows.forEach((r, n) => { if (n < rows.length - 1) expect(r, `${w}: ${rows.join(' / ')}`).not.toMatch(/(?:^| )(?:a|the|of)$/i) })
    }
  })
})

describe('letters a look does not have', () => {
  const own = (words: string, look: 'meet' | 'burn' | 'signal' | 'thorn', more: Partial<BookRec> = {}) => borrowed(compose(piece({ format: 'graphic', lineIds: ['c'] }), { doc: { ...base, series: { s1: { ...base.series.s1!, look } }, books: { ...base.books, b1: { ...rec, ...more } }, lines: { c: { ...at('x', 'I am no bird'), id: 'c', source: 'own', words } } }, book, credit: false }))
  test('only the word that needs it leaves the lettering of the look', () => {
    expect(own('“Łukasz, wait,” she said.', 'meet')).toEqual(['Łukasz'])
    expect(own('“Łukasz, wait,” she said.', 'thorn')).toEqual([])
    expect(own('Nothing odd here.', 'meet', { pen: 'Zoë Śliwa' })).toEqual(['Śliwa'])
    expect(faceWith({ family: 'caprasimo', weight: 400 }, 'wait')).toEqual({ family: 'caprasimo', weight: 400 })
    expect(faceWith({ family: 'caprasimo', weight: 400 }, 'Łukasz')).toEqual({ family: 'literata', weight: 900 })
  })
  test('an emoji changes no lettering at all', () => {
    for (const e of ['💀', '❤️', '👩🏽‍🚀', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '🇵🇱', '1️⃣']) for (const look of ['meet', 'burn', 'signal', 'thorn'] as const) expect(own(`She texted him ${e} and slept.`, look), `${look} ${e}`).toEqual([])
    for (const l of LOOK_LIST) expect(hasLetters(l.face.family, 'one word 💀 and'), l.id).toBe(true)
  })
})

describe('saved work', () => {
  beforeEach(async () => { await deleteEverything() })
  const chapter = (more = '') => openPasted(`Chapter One\n\n“You came back,” she said.\n\n“I never left. I only stopped knocking.”\n\nThe rain had been at the window all night.${more}`)
  const mark = (id: string, words: string) => { const b = bookOf(id)!; const s = b.text.indexOf(words); return addLine(id, s, s + words.length) }

  test('books, marks and order survive a reload', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    await flush()
    await reload()
    const { doc } = useStore.getState()
    expect(doc.lines[l]!.words).toBe('I never left.')
    expect(doc.books[id]!.hasText).toBe(true)
    expect(doc.shelf).toHaveLength(1)
  })

  test('undo goes back more than fifty steps, and forward again', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const before = useStore.getState().doc
    for (let n = 0; n < 60; n++) editLine(l, { mood: n % 2 ? 'ache' : 'heat' })
    for (let n = 0; n < 60; n++) undo()
    expect(useStore.getState().doc).toBe(before)
    for (let n = 0; n < 60; n++) redo()
    expect(useStore.getState().doc.lines[l]!.mood).toBe('ache')
  })

  test('a late line in a series piece is asked about whichever book it is from, and clearing it is one step', async () => {
    const novel = openPasted(Array.from({ length: 6 }, (_, n) => `Chapter ${n + 1}\n\nThe rain had been at the window for days.\n\nShe counted ${n + 2} lamps that night.`).join('\n\n'))
    const first = await addBook(chapter())
    const second = await addBook(novel, useStore.getState().doc.books[first]!.seriesId)
    const [early, late] = [mark(first, 'I never left.'), mark(second, 'She counted 7 lamps that night.')]
    const quotes = piece({ kind: 'seriesLines', bookId: first, lineIds: [early, late] })
    expect(lateLines(quotes, useStore.getState().doc, bookOf).map((l) => l.id)).toEqual([late])
    clearLate([late])
    expect(pieceIsLate(quotes, useStore.getState().doc, bookOf)).toBe(false)
    undo()
    expect(pieceIsLate(quotes, useStore.getState().doc, bookOf)).toBe(true)
  })

  test('undo ends at the book as it was opened, and never takes a book away', async () => {
    const first = await addBook(chapter())
    const l = mark(first, 'I never left.')
    // A second book joins the series of the first, and a third stands alone, with steps on both sides of them.
    const second = await addBook(chapter(), useStore.getState().doc.books[first]!.seriesId)
    const other = mark(second, 'You came back')
    undo()
    const third = await addBook(chapter())
    redo()
    for (let n = 0; n < 9; n++) undo()
    const { doc } = useStore.getState()
    expect(Object.keys(doc.books).sort()).toEqual([first, second, third].sort())
    expect(doc.lines[l]).toBeUndefined()
    expect(doc.lines[other]).toBeUndefined()
    expect(doc.series[doc.books[second]!.seriesId]!.bookIds).toEqual([first, second])
    expect(doc.shelf).toHaveLength(2)
    for (let n = 0; n < 9; n++) redo()
    expect(useStore.getState().doc.lines[l]).toBeDefined()
    expect(useStore.getState().doc.lines[other]).toBeDefined()
    // Deleted, brought back, deleted again and brought back again.
    removeBook(second)
    undo()
    redo()
    expect(useStore.getState().doc.books[second]).toBeUndefined()
    undo()
    expect(useStore.getState().doc.lines[other]).toBeDefined()
  })

  test('a book opened in a series that was fuller a few steps ago keeps a place of its own there', async () => {
    const first = await addBook(chapter())
    const { seriesId } = useStore.getState().doc.books[first]!
    for (let n = 1; n < MAX_SERIES; n++) await addBook(chapter(), seriesId)
    moveBook(first, null)
    const last = await addBook(chapter(), seriesId)
    expect(useStore.getState().doc.books[last]!.seriesId).toBe(seriesId)
    undo()
    const { doc } = useStore.getState()
    expect(doc.series[seriesId]!.bookIds).toHaveLength(MAX_SERIES)
    expect(doc.series[doc.books[last]!.seriesId]!.bookIds).toEqual([last])
    redo()
    expect(useStore.getState().doc.books[last]!.seriesId).toBe(seriesId)
  })

  test('the note after Undo names the book when there are several, because another one may be on the screen', async () => {
    const said = () => useStore.getState().toast!.text
    const first = await addBook(chapter())
    editBook(first, { title: 'Tide' })
    mark(first, 'I never left.')
    undo()
    expect(said()).toBe('Undone: mark a line')
    await addBook(chapter())
    redo()
    expect(said()).toBe('Redone in Tide: mark a line')
    undo()
    expect(said()).toBe('Undone in Tide: mark a line')
  })

  test('deleting a book and undoing brings back its text and marks', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    removeBook(id)
    expect(useStore.getState().doc.books[id]).toBeUndefined()
    undo()
    expect(useStore.getState().doc.lines[l]).toBeDefined()
    expect(bookOf(id)!.text).toContain('knocking')
  })

  test('removing a line takes its pieces out of the set, and undo puts both back', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const p = { ...linePiece(useStore.getState().doc, useStore.getState().doc.lines[l]!), id: 'p1' }
    commit('x', (d) => ({ ...d, pieces: { p1: p }, books: { ...d.books, [id]: { ...d.books[id]!, pieceIds: ['p1'] } } }))
    removeLine(l)
    expect(useStore.getState().doc.books[id]!.pieceIds).toEqual([])
    undo()
    expect(useStore.getState().doc.books[id]!.pieceIds).toEqual(['p1'])
  })

  test('removing a line or a book says what went with it', async () => {
    const said = () => useStore.getState().toast!.text
    const id = await addBook(chapter())
    const [l, other, third, none] = ['I never left.', 'You came back', 'I only stopped knocking.', 'The rain had been'].map((x) => mark(id, x)) as [string, string, string, string]
    const { doc: d } = useStore.getState()
    const one = linePiece(d, d.lines[l]!)
    const pieces: Piece[] = [{ ...one, id: 'p1', caption: 'My own words.' }, { ...one, id: 'p2', format: 'graphic' }, { ...one, id: 'p3', kind: 'scene', lineIds: [l, other] }, { ...one, id: 'p4', kind: 'scene', lineIds: [l, other, third] }]
    commit('x', (d) => ({ ...d, pieces: Object.fromEntries(pieces.map((p) => [p.id, p])), books: { ...d.books, [id]: { ...d.books[id]!, pieceIds: pieces.map((p) => p.id) } } }))
    removeLine(none)
    expect(said()).toBe('Line removed.')
    removeLine(l)
    expect(said()).toBe('Line removed, with 3 posts. 1 other post lost these words.')
    expect(useStore.getState().doc.books[id]!.pieceIds).toEqual(['p4'])
    undo()
    expect(useStore.getState().doc.pieces.p1!.caption).toBe('My own words.')
    removeBook(id)
    expect(said()).toBe('Book deleted, with 3 lines and 4 posts.')
    undo()
    // Choices made for the old words can't be kept for new ones, and that is said too.
    editLine(l, { stress: [1] })
    commit('x', (d) => ({ ...d, pieces: { ...d.pieces, p1: { ...d.pieces.p1!, breaks: { [l]: [1] } } } }))
    editLine(l, { source: 'own', words: 'I never did leave.' })
    expect(said()).toBe('The words changed, so the breaks and stressed words you chose for this line are back to automatic.')
    undo()
    expect(useStore.getState().doc.pieces.p1!.breaks).toEqual({ [l]: [1] })
  })

  test('a book taken out of a series goes to one of its own, and the last one left keeps the series without its name', async () => {
    const first = await addBook(chapter())
    const home = useStore.getState().doc.books[first]!.seriesId
    const second = await addBook(chapter(), home)
    const { doc } = useStore.getState()
    const out = movedBook(doc, second, null)
    expect(out.series[home]!.bookIds).toEqual([first])
    expect(out.series[out.books[second]!.seriesId]!.bookIds).toEqual([second])
    const alone = movedBook(out, first, null)
    expect(alone.series[home]).toMatchObject({ name: '', bookIds: [first] })
  })

  test('a line with several places can go to the next one, and the late flag starts again', async () => {
    const id = await addBook(openPasted('Chapter One\n\n“I love you.”\n\nChapter Two\n\n“I love you.”\n\nChapter Three\n\n“I love you.”'))
    pasteLines(id, '“I love you.”')
    const now = () => Object.values(useStore.getState().doc.lines)
    const b = bookOf(id)!
    expect(whereElse(now()[0]!, b, now())).toMatchObject({ count: 3, at: 1 })
    editLine(now()[0]!.id, { lateCleared: true })
    moveToPlace(now()[0]!, b, whereElse(now()[0]!, b, now())!.next!)
    expect(now()[0]).toMatchObject({ start: b.text.indexOf('“I love', 30), words: '“I love you.”', lateCleared: undefined })
    expect(whereElse(now()[0]!, b, now())).toMatchObject({ at: 2 })
    // A place another line has taken is passed over, and after the last comes the first.
    addLine(id, b.text.lastIndexOf('“I love'), b.text.length)
    const l = now().find((x) => x.start === b.text.indexOf('“I love', 30))!
    expect(whereElse(l, b, now())!.next).toBe(b.text.indexOf('“I love'))
  })

  test('pasted highlights lose the name after them, and the list says so', async () => {
    const id = await addBook(openPasted('Chapter One\n\n“I came home, and you had changed the locks,” she said.\n\nWe were kinder in daylight. The lamp went out.'))
    editBook(id, { title: 'The Tide House', pen: 'M. Vale' })
    const got = pasteLines(id, '1. “I came home, and you had changed the locks,” ― M. Vale, The Tide House\n\nWe were kinder in daylight.\n― M. Vale\n\nVale, M. The Tide House (p. 12). Kindle Edition.\n\nA line of my own. — M. Vale')
    expect(got).toMatchObject({ exact: 2, own: 1, close: [], left: ['1.', '― M. Vale, The Tide House', '― M. Vale', 'Vale, M. The Tide House (p. 12). Kindle Edition.', '— M. Vale'] })
    expect(linesOf(useStore.getState().doc, id).map((l) => l.words)).toEqual(['“I came home, and you had changed the locks,”', 'We were kinder in daylight.', 'A line of my own.'])
  })

  test('a pasted line with stars for italics is still exact, and the stars are never drawn', async () => {
    const id = await addBook(openPasted(novel))
    expect(pasteLines(id, 'I am *no bird*; and no net ensnares me;')).toMatchObject({ exact: 1, own: 0, left: ['*'] })
    expect(pasteLines(id, 'She **never** _once_ said f*** to him.')).toMatchObject({ own: 1 })
    expect(linesOf(useStore.getState().doc, id).map((l) => l.words)).toContain('She never once said f*** to him.')
  })
  test('two hyphens work like a long dash, and a quote sign in front is always left off', async () => {
    const id = await addBook(openPasted('Chapter One\n\n“Come home before the tide does.”\n\n“I came home, and you had changed the locks,” she said.'))
    editBook(id, { title: 'The Tide House', pen: 'M. Vale' })
    expect(pasteLines(id, '"Come home before the tide does." -- M Vale (The Tide House #1) ❤️')).toMatchObject({ exact: 1, close: [], own: 0, left: ['-- M Vale (The Tide House #1) ❤️'] })
    expect(pasteLines(id, '> “I came home, and you had changed the locks,”')).toMatchObject({ exact: 1, close: [], left: ['>'] })
    // Also when the words differ: the sign is no part of the difference.
    for (const sign of ['> ', '>', '> > ', '>> ']) {
      const got = pasteLines(id, `${sign}“I came home and you had changed the locks,”`)
      expect(got.close[0]!.match.diff.map((d) => d.text).join(''), sign).not.toContain('>')
      expect(got.close[0]!.match.says, sign).toBe('A comma is missing.')
      expect(got.left, sign).toEqual([sign.trim()])
    }
    expect(pasteLines(id, '“Come home before the tide goes.” --- M. Vale, The Tide House').close[0]!.words).toBe('“Come home before the tide goes.”')
  })

  test('where to read is asked once, and the answer goes into a backup', async () => {
    const id = await addBook(chapter())
    expect(useStore.getState().doc.books[id]!.whereAsked).toBeUndefined()
    editBook(id, { whereAsked: true })
    const file = await makeBackup()
    await deleteEverything()
    await restoreBackup(file)
    expect(useStore.getState().doc.books[id]).toMatchObject({ whereAsked: true, where: '' })
  })

  test('a backup holds everything even when the browser refuses storage at once', async () => {
    await deleteEverything()
    await closeDb()
    const open = indexedDB.open
    indexedDB.open = () => { throw new DOMException('Storage is off.', 'SecurityError') }
    try {
      const id = await addBook(chapter())
      const zip = unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer()))
      expect(JSON.parse(strFromU8(zip['backup.json']!)).doc.books[id]).toBeTruthy()
      expect(JSON.parse(strFromU8(zip[`texts/${id}.json`]!)).paras.length).toBeGreaterThan(0)
    } finally {
      indexedDB.open = open
      clearToast()
      await closeDb()
    }
  })

  test('a new edition never moves a line onto half of a word', async () => {
    const id = await addBook(openPasted('Chapter One\n\nShe can. He knew it.'))
    mark(id, 'She can')
    expect(await replaceText(id, openPasted('Chapter One\n\nShe can’t. He knew it.'))).toHaveLength(1)
  })

  test('the versions of a set are saved, backed up, and turned off for the whole series', async () => {
    const id = await addBook(chapter())
    const ls = ['You came back', 'I never left.', 'The rain had been'].map((x) => mark(id, x))
    editLine(ls[2]!, { aside: true })
    const { doc: d } = useStore.getState()
    addPieces(id, fillSet(d, d.books[id]!, linesOf(d, id), bookOf(id)))
    const at = () => useStore.getState().doc
    expect(at().books[id]!.pieceIds.map((p) => at().pieces[p]!.mix!.ground).slice(0, 4)).toEqual([0, 1, 0, 2])
    // One of them gets its place from the author.
    const own = at().books[id]!.pieceIds[1]!
    commit('x', (d) => ({ ...d, pieces: { ...d.pieces, [own]: { ...d.pieces[own]!, mix: { ground: 1, place: 2, placed: true } } } }))
    varySet(id, false)
    const before = at()
    expect(before.pieces[own]!.mix!.placed).toBe(true)
    const file = await makeBackup()
    await deleteEverything()
    await restoreBackup(file)
    expect(at().pieces).toEqual(before.pieces)
    expect(at().series).toEqual(before.series)
    expect(at().lines).toEqual(before.lines)
    // Marking a line by hand makes it the author's own.
    mark(id, 'The rain had been')
    expect(at().lines[ls[2]!]!.aside).toBeUndefined()
  })

  test('a new edition moves marks, and lists the ones whose words changed', async () => {
    const id = await addBook(chapter())
    const kept = mark(id, 'The rain had been at the window all night.')
    const gone = mark(id, 'I only stopped knocking.')
    const lost = await replaceText(id, openPasted('Chapter One\n\nA new first paragraph, longer than before.\n\n“You came back,” she said.\n\n“I never left. I only quit knocking.”\n\nThe rain had been at the window all night.'))
    expect(lost.map((l) => l.id)).toEqual([gone])
    const { doc } = useStore.getState()
    expect(isLost(doc.lines[gone]!)).toBe(true)
    expect(showLine(doc.lines[kept]!, bookOf(id)).text).toBe('The rain had been at the window all night.')
  })

  test('after a new edition a post keeps its old words, in its caption and in every list', async () => {
    const id = await addBook(chapter())
    const gone = mark(id, 'I only stopped knocking.')
    editLine(gone, { capitals: true })
    await replaceText(id, openPasted('Chapter One\n\n“I never left. I only quit knocking.”'))
    const { doc } = useStore.getState()
    const p = linePiece(doc, doc.lines[gone]!)
    expect(captionFor(p, doc, bookOf)).toMatch(/^I ONLY STOPPED KNOCKING\./)
    expect(pieceLabel(p, doc, bookOf)).toBe('I ONLY STOPPED KNOCKING.')
    expect(stopOf(p, doc, bookOf, 'mp4')?.lost).toBe(true)
    // A mark that was added stays, through a second edition and a backup too, until an edition has the words again.
    const spoken = mark(id, '“I never left.')
    await replaceText(id, openPasted('Chapter One\n\nAll of it is new.'))
    await replaceText(id, openPasted('Chapter One\n\nAll of it is new again.'))
    const words = () => showLine(useStore.getState().doc.lines[spoken]!, bookOf(id)).text
    expect(words()).toBe('“I never left.”')
    const file = await makeBackup()
    await restoreBackup(file)
    expect(words()).toBe('“I never left.”')
    await replaceText(id, openPasted('Chapter One\n\nHe said, “I never left. I quit.”'))
    expect(isLost(useStore.getState().doc.lines[spoken]!)).toBe(false)
    expect(useStore.getState().doc.lines[spoken]!.was).toBeUndefined()
  })

  test('Undo on a note belongs to the change it names, and goes when another is made', async () => {
    const shown = () => useStore.getState().toast
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const other = mark(id, 'You came back')
    removeLine(l)
    expect(shown()?.undo).toBe(true)
    // A finished download is no step to undo, so the note stays and still means the line.
    markMade([])
    expect(shown()?.undo).toBe(true)
    undo()
    expect(Object.keys(useStore.getState().doc.lines).sort()).toEqual([l, other].sort())
    for (const change of [() => mark(id, 'The rain had been'), () => editBook(id, { title: 'Tide' }), () => redo()]) {
      removeLine(l)
      if (change.toString().includes('redo')) undo()
      change()
      expect(shown()?.undo).toBeFalsy()
      while (!useStore.getState().doc.lines[l]) undo()
    }
    // Nothing was removed, so nothing can be undone.
    clearToast()
    removeLine('gone')
    removePiece('gone')
    removeBook('gone')
    expect(shown()).toBeNull()
  })

  test('undo and redo keep a finished download', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const p = keepPiece(linePiece(useStore.getState().doc, useStore.getState().doc.lines[l]!))
    editLine(l, { mood: 'ache' })
    undo()
    markMade([{ id: p.id }])
    redo()
    expect(useStore.getState().doc.lines[l]!.mood).toBe('ache')
    expect(useStore.getState().doc.pieces[p.id]!.madeAt).toBeGreaterThan(0)
    undo()
    expect(useStore.getState().doc.lines[l]!.mood).toBeUndefined()
    expect(useStore.getState().doc.pieces[p.id]!.madeAt).toBeGreaterThan(0)
  })

  test('a series holds nine books at most', async () => {
    const first = await addBook(chapter())
    const s = useStore.getState().doc.books[first]!.seriesId
    for (let n = 1; n < MAX_SERIES; n++) await addBook(chapter(), s)
    const sixth = await addBook(chapter())
    expect(moveBook(sixth, s)).toBe(false)
    expect(moveBook(first, null)).toBe(true)
    expect(moveBook(sixth, s)).toBe(true)
  })

  test('a backup restores everything into an empty browser', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const { doc } = useStore.getState()
    const file = await makeBackup()
    await deleteEverything()
    expect(useStore.getState().doc.shelf).toEqual([])
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 1 })
    const now = useStore.getState().doc
    expect(now.lines[l]).toEqual(doc.lines[l])
    expect(now.books[id]).toMatchObject({ title: doc.books[id]!.title, words: doc.books[id]!.words, seriesId: doc.books[id]!.seriesId, scope: doc.books[id]!.scope })
    await reload()
    expect(useStore.getState().doc.lines[l]!.words).toBe('I never left.')
  })

  test('a backup made when the app was sold still opens, without its code and its free chapter', async () => {
    // The file was saved by the last paid version. It holds an unlock code, a free chapter, a cover and a set.
    const file = new Blob([readFileSync('tests/fixtures/old-paid-backup.zip')])
    const raw = JSON.parse(strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))['backup.json']!)) as { doc: Doc; licences: unknown[] }
    expect(raw.licences).toHaveLength(1)
    await deleteEverything()
    expect(await restoreBackup(file)).toEqual({ ok: true, books: 1 })
    const { doc, settings } = useStore.getState()
    const [b] = Object.values(doc.books)
    expect(b).toMatchObject({ title: 'The Tide House', pen: 'M. Vale', cover: 'old-cover' })
    expect(b).not.toHaveProperty('freeChapter')
    expect(Object.values(doc.lines).map((l) => l.words).sort()).toEqual(['I never left.', 'Then stay', 'You came back'])
    expect(b!.pieceIds).toEqual(Object.values(raw.doc.books)[0]!.pieceIds)
    expect(Object.values(doc.pieces).filter((p) => p.madeAt)).toHaveLength(1)
    expect(settings).toMatchObject({ pen: 'M. Vale', note: 'Out now', credit: false })
    // Lines from every chapter can be made now.
    for (const id of b!.pieceIds) expect(stopOf(doc.pieces[id]!, doc, bookOf, 'mp4')).toBeNull()
    expect(JSON.stringify(strFromU8(unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer()))['backup.json']!))).not.toMatch(/PULLQUILL-BOOK|licences|freeChapter/)
  })

  test('stressed words are saved, go into a backup, and last until the words change', async () => {
    const id = await addBook(chapter())
    const l = mark(id, 'I never left.')
    const now = () => useStore.getState().doc.lines[l]!
    editLine(l, { stress: [1] })
    await flush()
    await reload()
    expect(now().stress).toEqual([1])
    const file = await makeBackup()
    await deleteEverything()
    await restoreBackup(file)
    expect(now().stress).toEqual([1])
    editLine(l, { mood: 'ache' })
    // Quotation marks sit on a word, so the words keep their places.
    editLine(l, { quotes: 'both' })
    expect(now().stress).toEqual([1])
    editLine(l, { stress: [] })
    expect(now().stress).toEqual([])
    editLine(l, { stress: undefined })
    expect(now().stress).toBeUndefined()
    editLine(l, { stress: [2] })
    const b = bookOf(id)!
    const start = b.text.indexOf('I never left.')
    const end = start + 'I never left. I only stopped knocking.'.length
    editLine(l, { start, end, words: b.text.slice(start, end) })
    expect(now().stress).toBeUndefined()
    undo()
    expect(now().stress).toEqual([2])
  })

  test('the same words at another place keep their breaks and their stressed words', async () => {
    const id = await addBook(openPasted('Chapter One\n\n“I love you.”\n\nChapter Two\n\n“I love you.”'))
    pasteLines(id, '“I love you.”')
    const l = Object.values(useStore.getState().doc.lines)[0]!
    editLine(l.id, { stress: [1] })
    const b = bookOf(id)!
    moveToPlace(useStore.getState().doc.lines[l.id]!, b, b.text.lastIndexOf('“I love'))
    expect(useStore.getState().doc.lines[l.id]).toMatchObject({ stress: [1], start: b.text.lastIndexOf('“I love') })
  })

  test('a bad backup is refused with a reason, and nothing changes', async () => {
    const id = await addBook(chapter())
    mark(id, 'I never left.')
    const good = unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer()))
    const before = useStore.getState().doc
    const edit = (f: (j: Record<string, never>) => void) => { const j = JSON.parse(strFromU8(good['backup.json']!)); f(j); return new Blob([zipSync({ ...good, 'backup.json': strToU8(JSON.stringify(j)) }) as Uint8Array<ArrayBuffer>]) }
    const tries: [string, Blob][] = [
      ['not a zip', new Blob(['hello'])],
      ['another zip', new Blob([zipSync({ 'a.txt': strToU8('x') }) as Uint8Array<ArrayBuffer>])],
      ['newer', edit((j) => { (j as Record<string, unknown>).schema = 99 })],
      ['no doc', edit((j) => { delete j.doc })],
    ]
    const loose: [string, Blob][] = [
      ['lost series', edit((j) => { (j as unknown as { doc: Doc }).doc.series = {} })],
      ['odd id', edit((j) => { (j as unknown as { doc: Doc }).doc.lines['../x'] = {} as Line })],
    ]
    for (const [name, blob] of tries) {
      const r = await restoreBackup(blob)
      expect(r.ok, name).toBe(false)
      expect(!r.ok && r.says.length, name).toBeGreaterThan(20)
    }
    expect(useStore.getState().doc).toBe(before)
    for (const [name, blob] of loose) {
      let question = ''
      expect(await restoreBackup(blob, async (_, more) => { question = more.join(' '); return false })).toEqual({ ok: false, says: 'Nothing was changed.' })
      expect(question, name).toContain('could not be matched')
      expect(useStore.getState().doc).toEqual(before)
      await deleteEverything()
      expect(await restoreBackup(blob)).toMatchObject({ ok: true, books: 1, notes: [question] })
      expect(Object.values(useStore.getState().doc.lines).map((l) => l.words)).toEqual(['I never left.'])
      expect(useStore.getState().doc.shelf).toHaveLength(1)
      await restoreBackup(new Blob([zipSync(good) as Uint8Array<ArrayBuffer>]))
    }
  })
})

describe('words that are one thing', () => {
  const groups = (text: string) => { const toks = tokenize(text); const { held } = groupsIn(toks); return toks.flatMap((t, k) => (held[k] ? [`${toks[k - 1]!.text} ${t.text}${held[k] === SEAM ? ' (seam)' : ''}`] : [])) }
  // Lines that once broke badly, and more of the same kind.
  test.each([
    ['It took twenty thousand men and one stubborn cook to hold the bridge.', ['twenty thousand']],
    ['I have buried two husbands, sold three houses and lied to at least forty five priests.', ['forty five']],
    ['She had spent four hundred miles perfecting it.', ['four hundred']],
    ['She had been dead for one hundred and twelve years.', ['one hundred', 'hundred and', 'and twelve']],
    ['He owed me two hundred and fifty thousand crowns.', ['two hundred', 'hundred and (seam)', 'and fifty', 'fifty thousand']],
    ['We met at ten o’clock and parted at 3 a.m. sharp.', ['ten o’clock', '3 a.m.']],
    ['It cost 20 thousand and a horse.', ['20 thousand']],
    // Lines that once broke badly: a time, a number with "and" in it, a height.
    ['By half past nine I had a body, a badge and no breakfast.', ['half past', 'past nine']],
    ['She was one hundred and four and she still cheated at cards.', ['one hundred', 'hundred and', 'and four']],
    ['Six feet two of bad decisions walked into my bakery.', ['Six feet', 'feet two']],
    // More of the same kind.
    ['Come to the boathouse at quarter to midnight, and come alone.', ['quarter to', 'to midnight,']],
    ['The bells began at seven thirty and stopped at twenty past eight.', ['seven thirty', 'twenty past', 'past eight.']],
    ['It was twenty-five past two in the morning.', ['twenty- five', 'five past', 'past two']],
    ['He was six foot four and he cried.', ['six foot', 'foot four']],
    ['She was five feet eleven and a half in her socks.', ['five feet', 'feet eleven', 'eleven and (seam)', 'and a', 'a half']],
    ['I waited two and a half years.', ['two and', 'and a', 'a half']],
    ['She was one hundred percent spite.', ['one hundred', 'hundred percent']],
    ['On June 21 the sun forgot to set.', ['June 21']],
    ['It was nineteen forty five, and we had stolen a tank.', ['nineteen forty', 'forty five,']],
    ['A thousand and one reasons to leave.', ['A thousand', 'thousand and', 'and one']],
    ['He slept in room 12 until the war.', ['room 12']],
    // Lines that once broke badly, dates said day first, and more of the same kind.
    ['We met on the twenty-first of June.', ['the twenty-', 'twenty- first', 'first of (seam)', 'of June.']],
    ['On the twelfth of March he left.', ['the twelfth', 'twelfth of', 'of March']],
    ['It was the 3rd of May.', ['the 3rd', '3rd of', 'of May.']],
    ['The third of May was a Tuesday.', ['The third', 'third of', 'of May']],
    ['It ended on the twenty-seventh of September 1893.', ['the twenty-', 'twenty- seventh', 'seventh of (seam)', 'of September', 'September 1893.']],
    ['She was born on June the third.', ['June the', 'the third.']],
    ['Lost on 3 May 1911 at sea.', ['3 May', 'May 1911']],
    ['We sailed in the summer of 1893, late.', ['summer of', 'of 1893,']],
    ['Beware Friday the thirteenth.', ['Friday the', 'the thirteenth.']],
    ['He paid on the first of the month, always.', ['the first', 'first of (seam)', 'of the', 'the month,']],
    ['It snowed on Christmas Eve and on New Year’s Day.', ['Christmas Eve', 'New Year’s', 'Year’s Day.']],
    // The same words where they are no date.
    ['She was the first of many, and the second of them may march.', []],
    ['The first of the men fell.', []],
    // The same words where they are no time and no height.
    ['He walked past nine houses and half the town.', []],
    ['There were six feet between us.', []],
    ['Six feet two guards had cut off.', []],
    ['She may leave at two, and in March nobody asks.', []],
    // A list, a count of something else, and "one" that counts nothing are no number of several words.
    ['One, two, three, and she was gone.', []],
    ['No one came, and at seven one of them left.', []],
    ['I counted nine and ten of them, twice.', []],
    ['Two men and three women stood there.', []],
  ])('a number written out is found whole: %s', (text, want) => {
    expect(groups(text)).toEqual(want)
  })

  test('a title breaks before or after its number, never in it', () => {
    const measure = (text: string, size: number) => text.length * size * 0.5
    for (const text of ['One Hundred and Four Summers', 'The Forty Five Priests of Hollow Creek', 'Half Past Nine at the Lighthouse', 'A Thousand and One Reasons to Leave', 'We Leave at Quarter to Midnight']) {
      const { rows } = setTitle(text, measure, { w: 500, h: 400 }, { max: 120, min: 90, keep: 90, rows: 4, lead: 1.1 })
      expect(rows.length, text).toBeGreaterThan(1)
      expect(rows.join(' ')).toBe(text)
      for (const row of rows) expect(row.replace(/One Hundred and Four|Forty Five|Half Past Nine|A Thousand and One|Quarter to Midnight/, ''), text).not.toMatch(/\b(?:One|Hundred|Four|Forty|Five|Half|Past|Nine|Thousand|Quarter|Midnight)\b/)
    }
  })

  test('a title takes more rows only where it would be too small without them, and a long address breaks at a mark', () => {
    const measure = (text: string, size: number) => text.length * size * 0.5
    const room = { w: 920, h: 400 }
    const o = { max: 60, min: 40, rows: 2, lead: 1.1 }
    expect(setTitle('A Short One', measure, room, o)).toMatchObject({ rows: ['A Short One'], size: 60 })
    const long = 'The Duke’s Secret Bride: A Regency Enemies to Lovers Romance (Scandalous Dukes Book 3), With Notes and a Map of the Northern Counties'
    const set = setTitle(long, measure, room, o)
    expect(set.size).toBeGreaterThanOrEqual(40)
    expect(set.rows.length).toBeGreaterThan(2)
    expect(set.rows.join(' ')).toBe(long)
    const where = 'www.marisolvane.com/books/the-dukes-secret-bride-a-regency-enemies-to-lovers-romance'
    const web = setTitle(where, measure, room, o)
    expect(web.size).toBeGreaterThanOrEqual(40)
    expect(web.rows.join('')).toBe(where)
    for (const row of web.rows.slice(0, -1)) expect(row).toMatch(/[/.-]$/)
    // One word that fits is never cut.
    expect(setTitle('Slow-burn', measure, room, o).rows).toEqual(['Slow-burn'])
  })

  test('no card of a video, no slide and no phrase ends inside a number, whatever stands around it', () => {
    const numbers = ['twenty thousand', 'forty five', 'four hundred', 'three hundred thousand', 'ninety nine', 'one hundred and four', 'two and a half thousand']
    const frames = ['He had counted NUM steps from the gate to the door and he counted them again in the dark.', 'There were NUM of them on the ridge, and by morning every one of them had a fire going and a name for me.', 'By the time the snow came we had buried NUM men and the general still wrote home about glory.', 'I owed him NUM crowns, a horse and an apology, and I meant to pay him exactly one of those.']
    let n = 0
    for (const num of numbers) for (const frame of frames) for (const pad of ['', 'And so, in the end, ', 'It was said, though nobody believed it, that ']) {
      const text = pad + frame.replace('NUM', num)
      const toks = tokenize(text)
      const shown = { text, paragraphs: [] } as unknown as Shown
      for (const cuts of [videoBreaks(shown, toks), slideBreaks(shown, toks), turnBreaks(toks), phrases(toks)]) for (const part of splitAt(toks, cuts)) {
        n++
        const said = joinToks(part)
        for (const word of num.split(' ').slice(0, -1)) expect(said, text).not.toMatch(new RegExp(`\\b${word}$`))
      }
    }
    expect(n).toBeGreaterThan(500)
  })
})

describe('a conversation', () => {
  const own = (says: string[]) => Object.fromEntries(says.map((words, n) => [`t${n}`, { ...at('x', 'I am no bird'), id: `t${n}`, source: 'own' as const, words }]))
  const turns = (says: string[], more: Partial<Piece> = {}) => compose(piece({ kind: 'scene', lineIds: says.map((_, n) => `t${n}`), ...more }), { doc: { ...base, lines: own(says) }, book, credit: false })
  const said = (scene: ReturnType<typeof turns>) => scene.cards.flatMap((c) => (c.kind === 'words' ? [joinToks(c.toks)] : []))
  const LONG = '“Then I swear it on you, and on every morning I have left, and may the gods be watching closely.”'
  const LONGER = '“Because the house was empty and the bed was cold and your terrible dog kept looking at the door as if I had done it.”'

  test('a long turn takes a second card, in a video and on slides, so the others need not be small', () => {
    for (const format of ['video', 'carousel'] as const) {
      const cards = said(turns(['“Swear it.”', '“On what?”', LONG], { format, size: format === 'video' ? 'story' : 'feed' }))
      expect(cards.slice(0, 2)).toEqual(['“Swear it.”', '“On what?”'])
      expect(cards.length).toBeGreaterThan(3)
      expect(cards.slice(2).join(' ')).toBe(LONG)
      for (const c of said(turns(['“Why?”', LONGER], { format }))) {
        expect(c.split(' ').length).toBeLessThanOrEqual(14)
        expect(c).not.toMatch(/ (?:the|a|and|of|at|as|if|your)$/)
      }
    }
    // A turn of fourteen words is still one.
    expect(said(turns(['“I waited at that station for three hours with your cat and your mother.”', '“How was the cat?”']))).toHaveLength(2)
  })

  test('six long turns still make a carousel of ten slides at most, with every word, and Pieces lists the breaks that are drawn', () => {
    const six = Array.from({ length: 6 }, () => LONGER)
    const scene = turns(six, { format: 'carousel', size: 'feed' })
    expect(scene.cards.length).toBeLessThanOrEqual(10)
    expect(said(scene)).toEqual(six)
    expect(stopOf(piece({ kind: 'scene', format: 'carousel', size: 'feed', lineIds: six.map((_, n) => `t${n}`) }), { ...base, lines: own(six) }, book, 'mp4')).toBeNull()
    const two = turns(['“Why?”', LONGER], { format: 'carousel', size: 'feed' })
    expect(breaksIn(two, 't0')).toEqual([])
    expect(splitAt(tokenize(LONGER), breaksIn(two, 't1')).map(joinToks)).toEqual(said(two).slice(1))
    expect(said(two).length).toBeGreaterThan(2)
  })
})

describe('a piece that is being made', () => {
  const state = () => useStore.getState().doc
  let id = ''
  const l: string[] = []
  const TEXT = ['Reader, I married him.', 'The rain had been at the window all night.', 'He did not write again.', 'Nobody asked me why.']
  beforeEach(async () => {
    await deleteEverything()
    id = await addBook(openPasted(`Chapter One\n\n${TEXT.join('\n\n')}`))
    l.length = 0
    for (const t of TEXT) { const at = bookOf(id)!.text.indexOf(t); l.push(addLine(id, at, at + t.length)) }
  })
  const rec_ = () => state().books[id]!
  const onStage = (kind: Piece['kind'], format: Piece['format'] = 'video', picked?: string) => pieceFor(state(), rec_(), kind, format, picked, state().lines[l[0]!])!

  test('is kept at once and is no post until it is added, and then the draft is gone', () => {
    const at = changePiece(onStage('trope'), { hook: 'She came for teh money.' }, 'x')
    expect(rec_().pieceIds).toEqual([])
    expect(onStage('trope').hook).toBe('She came for teh money.')
    // One place for each kind of piece: another kind of file shows the same words.
    expect(onStage('trope', 'carousel')).toMatchObject({ id: at, hook: 'She came for teh money.', size: 'feed' })
    const kept = keepPiece(onStage('trope'))
    expect(rec_().pieceIds).toEqual([kept.id])
    expect(state().pieces[at]).toBeUndefined()
    expect(onStage('trope').hook).toBe('')
  })

  test('a post without words steps out of the set and back to its place, as the same post', () => {
    const ids = [0, 1, 2].map((n) => (n === 1 ? keepPiece({ ...onStage('trope'), hook: 'Teh sea.' }) : keepPiece(linePiece(state(), state().lines[l[n]!]!))).id)
    const now = () => onStage('trope', 'video', ids[1])
    expect(changePiece(now(), { hook: '' }, 'x')).toBe(ids[1])
    expect(rec_().pieceIds).toEqual([ids[0], ids[2]])
    changePiece(now(), { hook: 'T' }, 'x')
    changePiece(now(), { hook: 'The sea.' }, 'x')
    expect(rec_().pieceIds).toEqual(ids)
    expect(state().pieces[ids[1]!]).toMatchObject({ hook: 'The sea.' })
    expect(state().pieces[ids[1]!]).not.toHaveProperty('place')
    // Undo goes back through all of it.
    changePiece(now(), { hook: ' ' }, 'y')
    undo()
    expect(rec_().pieceIds).toEqual(ids)
  })

  test('whatever is ticked and in whatever order, one conversation is at most one post', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 14 }), (ticks) => {
      useStore.setState((s) => ({ doc: { ...s.doc, pieces: {}, books: { ...s.doc.books, [id]: { ...rec_(), pieceIds: [] } } } }))
      let picked = keepPiece({ ...onStage('scene'), lineIds: [l[0]!, l[1]!] }).id
      for (const n of ticks) {
        const p = onStage('scene', 'video', picked)
        picked = changePiece(p, { lineIds: p.lineIds.includes(l[n]!) ? p.lineIds.filter((x) => x !== l[n]) : [...p.lineIds, l[n]!] }, 'x')
        const said = state().pieces[picked]!.lineIds.length
        expect(rec_().pieceIds).toEqual(said >= 2 ? [picked] : [])
      }
      expect(Object.keys(state().pieces)).toHaveLength(1)
    }), { numRuns: 60 })
  })

  test('the words of a post as another kind of file are a second post only once they are added', () => {
    const video = keepPiece({ ...onStage('scene'), lineIds: [l[0]!, l[1]!] })
    const copy = onStage('scene', 'carousel', video.id)
    expect(copy).toMatchObject({ format: 'carousel', lineIds: video.lineIds })
    expect(copy.id).not.toBe(video.id)
    expect(rec_().pieceIds).toEqual([video.id])
    const second = keepPiece(copy)
    expect(rec_().pieceIds).toEqual([video.id, second.id])
    // Now each finds the other.
    expect(onStage('scene', 'video', second.id).id).toBe(video.id)
    expect(onStage('scene', 'carousel', video.id).id).toBe(second.id)
  })

  test('a line that came along with a conversation is listed only while that conversation is in the set', () => {
    const at = bookOf(id)!.text.indexOf('He did not write again.')
    const came = addLine(id, at, at + 'He did not'.length, { aside: true })
    const listed = () => linesShown(state(), id).some((x) => x.id === came)
    expect(listed()).toBe(false)
    const p = keepPiece({ ...onStage('scene'), lineIds: [l[0]!, came] })
    expect(listed()).toBe(true)
    changePiece(state().pieces[p.id]!, { lineIds: [l[0]!, l[1]!] }, 'x')
    expect(listed()).toBe(false)
  })

  test('filling the set takes the breaks the author gave a line, and removing a line counts only posts', () => {
    changePiece(linePiece(state(), state().lines[l[1]!]!), { breaks: { [l[1]!]: [4] }, pace: 2 }, 'x')
    changePiece(onStage('scene'), { lineIds: [l[1]!, l[2]!] }, 'x')
    const d = state()
    addPieces(id, fillSet(d, d.books[id]!, linesShown(d, id), bookOf(id), 12))
    const mine = rec_().pieceIds.map((x) => state().pieces[x]!).filter((p) => p.lineIds[0] === l[1])
    expect(mine.find((p) => p.format === 'video')).toMatchObject({ breaks: { [l[1]!]: [4] }, pace: 2 })
    removeLine(l[1]!)
    expect(useStore.getState().toast?.text).toMatch(new RegExp(`^Line removed, with ${mine.length} posts?\\.$`))
  })

  test('a backup keeps a beginning, and the place of a post without words', async () => {
    const p = keepPiece({ ...onStage('trope'), hook: 'The sea.' })
    changePiece(state().pieces[p.id]!, { hook: '' }, 'x')
    changePiece(onStage('scene'), { lineIds: [l[1]!, l[2]!] }, 'x')
    const pieces = state().pieces
    const zip = await makeBackup()
    await deleteEverything()
    expect(await restoreBackup(zip)).toMatchObject({ ok: true })
    expect(state().pieces).toEqual(pieces)
    changePiece(state().pieces[p.id]!, { hook: 'Again.' }, 'x')
    expect(rec_().pieceIds).toEqual([p.id])
  })
})

describe('a line from each book', () => {
  const best = (words: string[]) => bestLine({ ...base, lines: Object.fromEntries(words.map((w, n) => [`l${n}`, { ...at('x', 'I am no bird'), id: `l${n}`, source: 'own' as const, words: w, createdAt: n }])) }, rec)?.words
  test('two or three words do not speak for a book while a fuller line is marked', () => {
    expect(best(['“Yes, sir.”', 'Reader, I married him.', 'I am no bird; and no net ensnares me.'])).toBe('Reader, I married him.')
    expect(best(['Stay.', '“Yes, sir.”'])).toBe('Stay.')
    const long = Array.from({ length: 40 }, () => 'word').join(' ')
    expect(best(['“Yes, sir.”', `${long} and more`, long])).toBe(long)
    expect(best([long, 'I am no bird; and no net ensnares me.'])).toBe('I am no bird; and no net ensnares me.')
  })
})

test('a sketch pressed twice before the screen caught up is kept once', async () => {
  await deleteEverything()
  const id = await addBook(openPasted('Chapter One\n\nReader, I married him.\n\nThe rain had been at the window all night.'))
  const at = bookOf(id)!.text.indexOf('Reader, I married him.')
  const l = addLine(id, at, at + 'Reader, I married him.'.length)
  const draft = { ...linePiece(useStore.getState().doc, useStore.getState().doc.lines[l]!), id: 'draft-x' }
  const [a, b] = [keepPiece(draft), keepPiece(draft)]
  expect(a.id).toBe(b.id)
  expect(useStore.getState().doc.books[id]!.pieceIds).toEqual([a.id])
  // Another size is another post.
  expect(keepPiece({ ...draft, format: 'graphic', size: 'square' }).id).not.toBe(a.id)
  expect(useStore.getState().doc.books[id]!.pieceIds).toHaveLength(2)
})
