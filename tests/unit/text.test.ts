import { readFileSync } from 'node:fs'
import * as fc from 'fast-check'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { chapterAt, guessScope, indexBook, isLate, looseEnd, markWords, snapToWords, trimEnds, type Book } from '../../src/text/book.ts'
import { isCredit, isCreditRow } from '../../src/text/credit.ts'
import { matchLine, matchPasted, placesOf } from '../../src/text/match.ts'
import { openManuscript, openPasted } from '../../src/text/open.ts'
import { sentencesIn, widenToSentence } from '../../src/text/sentences.ts'
import { showLine, standing, type LineRef } from '../../src/text/shown.ts'
import { suggestLines } from '../../src/text/suggest.ts'
import { docx, epub, para, run, wordChapter } from '../files.ts'

const load = (f: string) => indexBook(openManuscript(f, readFileSync(`tests/fixtures/${f}`)).text)
const jane = load('jane-eyre.txt')
const heights = load('wuthering-heights.txt')

/** Marks a passage by its words, as a drag would. */
function mark(b: Book, words: string, extra: Partial<LineRef> = {}): LineRef {
  const start = b.text.indexOf(words)
  expect(start, words).toBeGreaterThanOrEqual(0)
  return { source: 'book', start, end: start + words.length, words, quotes: 'auto', ...extra }
}
const book = (text: string) => indexBook(openPasted(text).text)
const std = (l: LineRef, b: Book) => standing(l, b, (p) => chapterAt(b, p)).kind

it('names an absent chapter rather than opening half the EPUB', () => {
  const files = unzipSync(epub())
  delete files['OEBPS/c2.xhtml']
  expect(() => openManuscript('wind.epub', zipSync(files))).toThrow(/c2.xhtml/)
})

it('does not show the wrong words at an old position', () => {
  const before = book('The wind blew from the west.')
  const after = book('The wind blew from the east.')
  const line = mark(before, 'west')
  expect(showLine(line, after).text).toBe('west')
  expect(std(line, after)).toBe('changed')
})

describe('opening the sample novels', () => {
  it('finds every chapter', () => {
    const story = (b: Book) => b.chapters.filter((c) => c.kind === 'story')
    expect(story(jane)).toHaveLength(38)
    expect(story(heights)).toHaveLength(34)
    expect(story(jane)[22]!.title).toBe('Chapter XXIII')
    expect(jane.chapters.filter((c) => c.kind === 'other').map((c) => c.title)).toEqual(['Opening pages', 'Preface', 'Note to the Third Edition'])
    expect(guessScope(jane)).toBe('whole')
  })
  it('joins hard line ends and keeps accents and italics', () => {
    expect(jane.text).toContain('I am a free human being with an independent will')
    expect(jane.text).toMatch(/[éèê]/)
    expect(jane.paras.some((p) => p.i?.length)).toBe(true)
    expect(jane.text.match(/.{0,20}(?: {2}|\r|_[a-z]).{0,20}/g)).toBeNull()
  })
})

describe('quotation marks, close matches and Word files', () => {
  it('adds the opening mark', () => {
    const l = mark(heights, 'Whatever our souls are made of, his and mine are the same; and Linton’s is as different as a moonbeam from lightning, or frost from fire.”')
    const s = showLine(l, heights)
    expect(s.text).toBe('“Whatever our souls are made of, his and mine are the same; and Linton’s is as different as a moonbeam from lightning, or frost from fire.”')
    expect(s.notes).toEqual(['Opening quotation mark added'])
    expect(std(l, heights)).toBe('exact')
    expect(heights.chapters[chapterAt(heights, l.start)]!.title).toBe('Chapter IX')
    expect(showLine({ ...l, quotes: 'printed' }, heights).text).toBe(l.words)
  })
  it('leaves wholly spoken words alone and offers marks', () => {
    const l = mark(heights, 'Whatever our souls are made of, his and mine are the same')
    const s = showLine(l, heights)
    expect(s.text).toBe(l.words)
    expect(s.spoken).toBe(true)
    expect(std(l, heights)).toBe('exact')
    expect(showLine({ ...l, quotes: 'both' }, heights).text).toBe(`“${l.words}”`)
    expect(std({ ...l, quotes: 'both' }, heights)).toBe('exact')
  })
  it('adds the closing mark', () => {
    const s = showLine(mark(jane, '“I am no bird; and no net ensnares me;'), jane)
    expect(s.text).toBe('“I am no bird; and no net ensnares me;”')
    expect(s.notes).toEqual(['Closing quotation mark added'])
  })
  it('keeps 26 words unchanged', () => {
    const words = '“I am no bird; and no net ensnares me; I am a free human being with an independent will, which I now exert to leave you.”'
    const s = showLine(mark(jane, words), jane)
    expect(s.text).toBe(words)
    expect(s.text.split(' ')).toHaveLength(26)
    expect(s.notes).toEqual([])
  })
  it('matches straight quotes and shows the curly ones', () => {
    const m = matchLine('"I am no bird; and no net ensnares me;"', jane)
    if (m.kind !== 'exact') throw new Error(m.kind)
    const l: LineRef = { source: 'book', start: m.start, end: m.end, words: jane.text.slice(m.start, m.end), quotes: m.quotes }
    expect(showLine(l, jane).text).toBe('“I am no bird; and no net ensnares me;”')
    expect(showLine(l, jane).notes).toEqual(['Closing quotation mark added'])
    expect(std(l, jane)).toBe('exact')
  })
  it('says which mark is missing', () => {
    const m = matchLine('I am no bird and no net ensnares me', jane)
    if (m.kind !== 'close') throw new Error(m.kind)
    expect(m.says).toBe('A semicolon is missing.')
    expect(m.diff.find((d) => d.kind === 'book')!.text.trim()).toBe(';')
    expect(jane.text.slice(m.start, m.end)).toMatch(/I am no bird; and no net ensnares me/)
  })
  it('shows the difference with only the spaces that are in the text', () => {
    const b = book('Chapter One\n\nIt cost 1,200 pounds and a well-known name.\n\nShe can’t forgive him, and he knows it.\n\n“Wait—no,” he said (twice), “not yet.”')
    const parts = (t: string) => {
      const m = matchLine(t, b)
      if (m.kind !== 'close') throw new Error(`${t}: ${m.kind}`)
      // What is in both, and only in the book, is the book's own text, letter for letter.
      expect(b.text.slice(m.start, m.end), t).toContain(m.diff.filter((d) => d.kind !== 'yours').map((d) => d.text).join(''))
      return m.diff.map((d) => (d.kind === 'same' ? d.text : `[${d.kind}:${d.text}]`)).join('')
    }
    expect(parts('It cost 1,300 pounds and a well-known name.')).toBe('It cost 1,[yours:300][book:200] pounds and a well-known name.')
    expect(parts('It cost 1200 pounds and a well known name.')).toBe('It cost[yours: 1200][book: 1,200] pounds and a well[book:-]known name.')
    expect(parts('She can forgive him, and he knows it.')).toBe('She[yours: can][book: can’t] forgive him, and he knows it.')
    expect(parts('She can’t forgive him and he knows it.')).toBe('She can’t forgive him[book:,] and he knows it.')
    expect(parts('Wait, no,” he said (twice), “not yet.')).toBe('Wait[yours:,][book:—]no,” he said (twice), “not yet.')
  })
  it('never mistakes an apostrophe for a mark', () => {
    const b = book('Chapter 1\n\n‘Don’t,’ she said. ‘It’s the dogs’ bowl.’')
    const s = showLine(mark(b, '‘Don’t,’ she said. ‘It’s the dogs’ bowl.’'), b)
    expect(s.text).toBe('‘Don’t,’ she said. ‘It’s the dogs’ bowl.’')
    expect(s.notes).toEqual([])
    expect(s.unsure).toBe(false)
  })
  it('closes a speech that runs into the next paragraph', () => {
    const b = book('“I waited for you all winter.\n\n“I would wait again.”')
    const s = showLine(mark(b, '“I waited for you all winter.'), b)
    expect(s.text).toBe('“I waited for you all winter.”')
    expect(s.unsure).toBe(false)
    const both = showLine(mark(b, '“I waited for you all winter.\n“I would wait again.”'), b)
    expect(both.text).toBe('“I waited for you all winter. “I would wait again.”')
    expect(both.notes).toEqual([])
  })
  it('reads tracked changes as accepted', () => {
    const o = openManuscript('a.docx', docx(para(`${run('I ')}<w:del><w:r><w:delText>never</w:delText></w:r></w:del><w:ins>${run('always')}</w:ins>${run(' knew.')}`)))
    expect(o.text.paras.map((p) => p.t)).toEqual(['I always knew.'])
    expect(o.notes[0]).toContain('tracked changes')
  })
})

describe('quotation marks', () => {
  it('keeps marks around narration and fixes only the ends', () => {
    const b = book('“Whatever you want,” she said, “and then we go home, all of us.”')
    expect(showLine(mark(b, 'you want,” she said, “and then we go'), b).text).toBe('“you want,” she said, “and then we go”')
    expect(showLine(mark(b, 'she said'), b)).toMatchObject({ text: 'she said', spoken: false })
  })
  it('handles nested and straight marks', () => {
    const b = book('“He said ‘run now,’ and I ran,” she said.\n\n"Leave it," he said. "It\'s the dogs\' bowl."')
    expect(showLine(mark(b, 'run now,’ and I ran,”'), b).text).toBe('“‘run now,’ and I ran,”')
    expect(showLine(mark(b, "It's the dogs' bowl.\""), b).text).toBe('"It\'s the dogs\' bowl."')
    expect(showLine(mark(b, 'Leave it'), b).spoken).toBe(true)
  })
  it('uses angled and low marks the way the book does', () => {
    const b = book('«Reste avec moi, je t’en prie», dit-elle.\n\n„Bleib bei mir“, sagte er.')
    expect(showLine(mark(b, 'je t’en prie»'), b).text).toBe('«je t’en prie»')
    expect(showLine(mark(b, '„Bleib bei'), b).text).toBe('„Bleib bei“')
  })
  it('knows ’tis and ’em are words', () => {
    const b = book('“’Tis cold, and I told ’em so,” he said.')
    expect(showLine(mark(b, 'cold, and I told ’em so,”'), b).text).toBe('“cold, and I told ’em so,”')
    const range = snapToWords(b.text, 2, 4)!
    expect(b.text.slice(...range)).toBe('“’Tis')
  })
  it('changes nothing and asks when it cannot tell', () => {
    const b = book('I never said that,” he told her, and left the room.')
    const l = mark(b, 'I never said that,” he told her')
    expect(showLine(l, b)).toMatchObject({ text: l.words, unsure: true, notes: [] })
    expect(showLine({ ...l, quotes: 'open' }, b).text).toBe(`“${l.words}`)
  })
})

describe('Exact', () => {
  it('holds for 10,000 random ranges from both novels', () => {
    let n = 0
    const check = (b: Book) => fc.assert(fc.property(fc.nat(b.text.length - 1), fc.integer({ min: 1, max: 500 }), (at, len) => {
      const r = snapToWords(b.text, at, at + len)
      if (!r) return
      n++
      const l: LineRef = { source: 'book', start: r[0], end: r[1], words: b.text.slice(...r), quotes: 'auto' }
      const s = showLine(l, b)
      const body = s.text.slice(s.added.open.length, s.text.length - s.added.close.length)
      expect(body).toBe(b.text.slice(...r).replace(/\n/g, ' '))
      expect(std(l, b)).toBe('exact')
      // The mark begins and ends at the edge of a word, never inside one.
      const inside = (k: number) => /^[\p{L}\p{N}]{2}$/u.test(b.text.slice(k - 1, k + 1))
      expect(inside(r[0]) || inside(r[1])).toBe(false)
    }), { numRuns: 5000 })
    check(jane)
    check(heights)
    expect(n).toBeGreaterThan(9900)
  })
  it('is lost when one letter or comma differs', () => {
    const l = mark(jane, 'Reader, I married him.')
    expect(std(l, jane)).toBe('exact')
    expect(std({ ...l, words: 'Reader I married him.' }, jane)).toBe('changed')
    expect(std({ ...l, words: 'Reader, I marries him.' }, jane)).toBe('changed')
    expect(std({ ...l, source: 'own' }, jane)).toBe('own')
  })
  it('says when capitals were chosen', () => {
    const l = mark(jane, 'Reader, I married him.', { capitals: true })
    expect(showLine(l, jane)).toMatchObject({ text: 'READER, I MARRIED HIM.', notes: ['Shown in capitals'] })
    expect(std(l, jane)).toBe('exact')
  })
  it('rarely has to ask about quotation marks in real novels', () => {
    let unsure = 0
    let total = 0
    for (const b of [jane, heights]) {
      for (const p of b.paras) {
        const at = b.starts[b.paras.indexOf(p)]!
        for (const [s, e] of sentencesIn(p.t).slice(0, 2)) {
          total++
          if (showLine({ source: 'book', start: at + s, end: at + e, words: '', quotes: 'auto' }, b).unsure) unsure++
        }
      }
    }
    expect(unsure / total).toBeLessThan(0.02)
  })
})

it('refuses data and program files with a reason', () => {
  for (const f of ['notes.json', 'sales.csv', 'app.js']) expect(() => openManuscript(f, strToU8('Chapter One\n\nShe kept the letter.')), f).toThrow('not a book')
})

describe('matching pasted lines', () => {
  it('finds a whole line quickly in a 200,000 word book', () => {
    const big = indexBook({ paras: [...jane.paras, ...heights.paras], chapters: [...jane.chapters] })
    expect(big.words).toBeGreaterThan(200_000)
    const t = performance.now()
    const m = matchLine('He is more myself than I am. Whatever our souls are made off, his and mine are the same', big)
    expect(performance.now() - t).toBeLessThan(1000)
    expect(m.kind).toBe('close')
  })
  it('flags one changed word and one changed capital', () => {
    const m = matchLine('Reader, I wed him.', jane)
    expect(m).toMatchObject({ kind: 'close', says: 'The book has “married”, not “wed”.' })
    expect(matchLine('reader, I married him.', jane).kind).toBe('close')
  })
  it('counts each change once, whatever it is made of', () => {
    const b = book('Chapter One\n\nShe kept the letter, the ring and the dog; he kept the house. Nobody kept the peace.')
    const says = (mine: string) => { const m = matchLine(mine, b); return m.kind === 'close' ? m.says : m.kind }
    // One comma and one capital, with everything else the same.
    expect(says('she kept the letter; the ring and the dog; he kept the house.')).toBe('2 places differ.')
    expect(says('She kept the letter, the ring and the cat; he kept the house.')).toBe('The book has “dog”, not “cat”.')
    expect(says('She kept the letter, the ring and the dog, he kept the house.')).toBe('The book has “;”, not “,”.')
    expect(says('She kept the note, the ring and the cat; he kept the barn.')).toBe('3 places differ.')
    // Two words for two others, side by side, are one place too.
    expect(says('She kept the letter, the ring and a cat; he kept the house.')).toBe('The book has “the dog”, not “a cat”.')
    expect(says('She kept the letter, the ring and the dog he kept the house.')).toBe('A semicolon is missing.')
    expect(says('She kept the letter, the ring and the old dog; he kept the house.')).toBe('“old” is not in the book.')
  })
  it('does not pretend to find what is not there', () => {
    expect(matchLine('The spaceship landed quietly behind the supermarket on Tuesday.', jane).kind).toBe('none')
    expect(matchLine('art', book('My heart is yours.')).kind).toBe('none')
  })
  it('takes the marks of the book when the author pasted the other kind', () => {
    for (const q of [`'Entirely.'`, '‘Entirely.’', '"Entirely."', '“Entirely.”']) {
      const m = matchLine(q, jane)
      expect(m, q).toMatchObject({ kind: 'exact', quotes: 'auto' })
      const l: LineRef = { source: 'book', ...(m as { start: number; end: number }), words: '', quotes: 'auto' }
      const s = showLine({ ...l, words: jane.text.slice(l.start, l.end) }, jane)
      expect(s, q).toMatchObject({ text: '“Entirely.”', notes: [] })
    }
  })
  it('finds a line that ends in a full stop where the book goes on', () => {
    const m = matchLine('Whatever our souls are made of, his and mine are the same.', heights)
    expect(m).toMatchObject({ kind: 'close', says: 'The book has “;”, not “.”.' })
    const dog = matchLine("You'd better let the dog alone.", heights)
    expect(dog.kind === 'close' && heights.text.slice(dog.start, dog.end)).toMatch(/^“?You’d better let the dog alone,”?$/)
    // A word or two left out at the end is still shown as missing.
    expect(matchLine('She let the old dog alone.', book('She let the old dog alone now. He went home.'))).toMatchObject({ kind: 'close', says: '“now” is missing.' })
    // Hundreds of real lines, each cut at a comma or semicolon and closed with a full stop.
    let all = 0
    let wrong = 0
    for (const b of [jane, heights]) for (const p of b.paras.filter((_, n) => n % 5 === 0)) for (const s of p.t.matchAll(/(?<=^|[.!?][”]? )[“]?([A-Z][^.!?;,:“”‘’()_—-]{14,90})[,;]/g)) {
      const words = (t: string) => t.match(/[\p{L}\p{N}]+/gu)!.length
      if (words(s[1]!) < 3) continue
      all++
      const got = matchLine(`${s[1]}.`, b)
      if (got.kind === 'none' || words(b.text.slice(got.start, got.end)) > words(s[1]!)) wrong++
    }
    expect(all).toBeGreaterThan(500)
    expect(wrong / all).toBeLessThan(0.02)
  })
  it('shows every word that taking the book’s version would add', () => {
    // The page has “for half-an-hour”, so the rest of the joined word comes along and has to be seen first.
    const m = matchLine('they both went to bed; they were whispering together for half-an.', jane)
    expect(m).toMatchObject({ kind: 'close', says: 'The book has “-hour”, not “.”.' })
    // What is shown as the book’s side is what would be taken, for lines cut in the middle and closed with a full stop.
    const letters = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '')
    let n = 0
    for (const b of [jane, heights]) for (const p of b.paras) for (const s of p.t.matchAll(/(?<![\p{L}\p{N}’'-])(?:[\p{L}’]+ ){3,9}[\p{L}]+(?=-[\p{L}])/gu)) {
      const got = matchLine(`${s[0]}.`, b)
      if (got.kind !== 'close') continue
      n++
      const shown = got.diff.filter((d) => d.kind !== 'yours').map((d) => d.text).join('')
      expect(letters(shown), s[0]).toBe(letters(b.text.slice(got.start, got.end)))
    }
    expect(n).toBeGreaterThan(300)
  })
  it('offers the place that has all of the words, not one that has most of them', () => {
    const m = matchLine('I resumed my notice.', jane)
    expect(m.kind === 'close' && jane.text.slice(m.start, m.end)).toBe('“I resumed my notice of you.')
  })
  it('puts marks back when the author pasted them around speech', () => {
    expect(matchLine('“Whatever our souls are made of, his and mine are the same”', heights)).toMatchObject({ kind: 'exact', quotes: 'both' })
  })
})

describe('Exact is never half a word', () => {
  const b = book('Chapter One\n\nShe can’t forgive him. She won’t stay. I don’t know the dogs’ names, or the captain’s.\n\nHe was a well-known man. She paid 1,000 crowns. “I can,” he said. ’Twas late.\n\n‘I saw the dogs’ bowl,’ she said.')
  const exact = (t: string, x = b) => { const m = matchLine(t, x); return m.kind === 'exact' ? x.text.slice(m.start, m.end) : m.kind }
  it.each(['She can', 'She won', 'I don', 'I don\'', 'She can’', 't forgive him', '\'t forgive him', '“She can”', '\'She won\'', 'know the dogs', 'the captain', 'He was a well', 'known man', 'She paid 1'])('refuses %s', (t) => {
    expect(exact(t)).not.toMatch(/^(?!none$|close$)/)
  })
  it.each([['She can\'t forgive him', 'She can’t forgive him'], ['She can’t', 'She can’t'], ['She won\'t stay', 'She won’t stay'], ['the dogs\' names', 'the dogs’ names'], ['the captain\'s', 'the captain’s'], ['I can', 'I can'], ['"I can,"', '“I can,”'], ['a well-known man', 'a well-known man'], ['1,000 crowns', '1,000 crowns'], ['’Twas late.', '’Twas late.'], ['Twas late.', '’Twas late.'], ['I saw the dogs\' bowl', 'I saw the dogs’ bowl']])('still finds %s', (t, words) => {
    expect(exact(t)).toBe(words)
  })
  it('works the same with straight marks in the book', () => {
    const s = book("Chapter One\n\nShe can't forgive him. She won't stay.\n\nI don't know.")
    for (const t of ['She can', 'She won', 'I don', 'She can’']) expect(exact(t, s), t).toBe('none')
    expect(exact('She can’t forgive him', s)).toBe("She can't forgive him")
  })
  it('names what the author left off', () => {
    expect(matchLine('I know she can forgive him', book('I know she can’t forgive him.'))).toMatchObject({ kind: 'close', says: 'The book has “can’t”, not “can”.' })
    expect(matchLine('I know the dogs', book('I know the dogs’ names.'))).toMatchObject({ kind: 'close', says: 'An apostrophe is missing.' })
  })
  it('holds for every contraction and possessive in both novels', () => {
    let n = 0
    for (const x of [jane, heights]) {
      for (const m of x.text.matchAll(/(\S+ )?[\p{L}]+(?=’\p{L})/gu)) {
        if (n++ % 7) continue
        const got = matchLine(m[0], x)
        if (got.kind !== 'exact') continue
        // The same words may stand somewhere else as whole words. Here they may not.
        expect(x.text.slice(got.end, got.end + 2), m[0]).not.toMatch(/^’\p{L}/u)
        expect(got.start).not.toBe(m.index)
      }
    }
    expect(n).toBeGreaterThan(3000)
  })
})

describe('words that stand in several places', () => {
  it('finds each one, in order, as whole words', () => {
    const b = book('Chapter One\n\n“I love you.”\n\nChapter Two\n\n“I love you.” She meant it.\n\nChapter Three\n\nHe said I love you. And again.')
    const m = matchLine('I love you.', b)
    if (m.kind !== 'exact') throw new Error(m.kind)
    const all = placesOf(b, m.start, m.end)
    expect(all.map((p) => chapterAt(b, p))).toEqual([0, 1, 2])
    expect(all[0]).toBe(m.start)
  })
  it('takes the place nearest to where the line was', () => {
    const b = book('Chapter One\n\n“I love you.”\n\nChapter Two\n\n“I love you.” She meant it.')
    const [first, second] = [b.text.indexOf('I love'), b.text.lastIndexOf('I love')]
    expect(matchLine('I love you', b)).toMatchObject({ start: first })
    expect(matchLine('I love you', b, second - 1)).toMatchObject({ start: second })
    expect(matchLine('I love you', b, first)).toMatchObject({ start: first })
  })
})

describe('lines copied with a name, page or number around them', () => {
  const b = book('Chapter One\n\n“I came home, and you had changed the locks,” she said.\n\nWe were always kinder in daylight. The house was quiet after that. Nobody came down the stairs.\n\nI stayed for the winter. She counted the spoons. Then I left him the key.')
  const names = ['The Tide House', 'M. Vale']
  const got = (t: string, x = b) => { const { match: m, peeled } = matchPasted(t, x, names); return [m.kind, m.kind === 'none' ? '' : x.text.slice(m.start, m.end), peeled.front, peeled.back] }
  const LOCKS = '“I came home, and you had changed the locks,”'
  const DAY = 'We were always kinder in daylight.'
  it.each([
    [`${LOCKS} ― M. Vale, The Tide House`, LOCKS, '', '― M. Vale, The Tide House'],
    [`${DAY} (The Tide House, p. 12)`, DAY, '', '(The Tide House, p. 12)'],
    [`${DAY} - M. Vale`, DAY, '', '- M. Vale'],
    [`${DAY} -- m. vale`, DAY, '', '-- m. vale'],
    [`${DAY}—M. Vale`, DAY, '', '—M. Vale'],
    [`${DAY} by M. Vale`, DAY, '', 'by M. Vale'],
    [`${DAY} p. 12`, DAY, '', 'p. 12'],
    [`${DAY} - M. Vale https://a.co/abc123`, DAY, '', '- M. Vale https://a.co/abc123'],
    [`${DAY} [M. Vale, The Tide House, page 12]`, DAY, '', '[M. Vale, The Tide House, page 12]'],
    [`${DAY} Vale, M. The Tide House (p. 12). Quill Press. Kindle Edition.`, DAY, '', 'Vale, M. The Tide House (p. 12). Quill Press. Kindle Edition.'],
    [`We were always kinder in daylight, M. Vale`, 'We were always kinder in daylight', '', 'M. Vale'],
    [`${DAY} - Someone Else - Another Book`, DAY, '', '- Someone Else - Another Book'],
    [`• ${DAY}`, DAY, '•', ''],
    [`- ${DAY}`, DAY, '-', ''],
    [`12. ${LOCKS}`, LOCKS, '12.', ''],
    [`3) ${DAY} ― M. Vale`, DAY, '3)', '― M. Vale'],
  ])('%s', (t, words, front, back) => {
    expect(got(t)).toEqual(['exact', words, front, back])
  })
  it('takes the name off a line that also has a slip in it', () => {
    expect(got('“I came home and you had changed the locks,” ― M. Vale, The Tide House')).toEqual(['close', LOCKS, '', '― M. Vale, The Tide House'])
  })
  it('never offers a sentence the author did not paste', () => {
    for (const tail of ['― M. Vale, The Tide House', 'which made me cry for the whole of the house', '(my favorite of the whole book, honestly, the best)']) {
      for (const start of ['We were always kinder in daylight.', 'We were always kinder in the daylight.']) {
        const { match: m } = matchPasted(`${start} ${tail}`, b, [])
        if (m.kind !== 'none') expect(b.text.slice(m.start, m.end), tail).toBe(DAY)
      }
    }
    const { match: m } = matchPasted('I stayed for the winter. Then I left him the key.', b)
    expect(m).toMatchObject({ kind: 'close', skips: 'She counted the spoons.' })
  })
  it('holds for lines all through a novel', () => {
    let n = 0
    for (let p = 40; p < heights.paras.length; p += 23) {
      const t = heights.paras[p]!.t
      const s = sentencesIn(t).map(([a, z]) => t.slice(a, z)).find((x) => x.length > 40)
      if (!s) continue
      n++
      const at = matchLine(s, heights)
      const { match, peeled } = matchPasted(`${n}. ${s} ― Emily Brontë, Wuthering Heights`, heights, [])
      expect([match, peeled.back], s).toEqual([at, '― Emily Brontë, Wuthering Heights'])
      // With a word missing it is still that sentence and no other.
      const slip = matchPasted(`${s.replace(/ \S+ /, ' ')} (Emily Brontë, p. ${n})`, heights, []).match
      if (slip.kind === 'close' && at.kind === 'exact') expect(sentencesIn(heights.text.slice(slip.start, slip.end)).length, s).toBeLessThanOrEqual(sentencesIn(s).length)
    }
    expect(n).toBeGreaterThan(60)
  })
  it('keeps words that only look like a name', () => {
    const c = book('Chapter One\n\nI chose him — Rowan. Then I ran.\n\n1984 was cold.')
    expect(got('I chose him — Rowan.', c)).toEqual(['exact', 'I chose him — Rowan.', '', ''])
    expect(got('1984 was cold.', c)).toEqual(['exact', '1984 was cold.', '', ''])
    expect(got('Stop there. Run! Wait.', book('Chapter One\n\nStop there. Run. Wait.'))).toEqual(['close', 'Stop there. Run. Wait.', '', ''])
    expect(isCredit('— and you had changed my locks')).toBe(false)
    expect(isCredit('— He said')).toBe(false)
    expect(isCreditRow('She Walks at Night', names)).toBe(false)
    expect(isCreditRow('Page 12 | Location 345', names)).toBe(true)
    expect(isCreditRow('The Tide House', names)).toBe(true)
  })
})

describe('chapter names in capitals', () => {
  it.each([
    ['CHAPTER ONE', 'Chapter One'], ['CHAPTER TWENTY-ONE', 'Chapter Twenty-One'], ['CHAPTER XIV', 'Chapter XIV'], ['PART TWO', 'Part Two'],
    ['CHAPTER 4: THE HOUSE OF THE DEAD', 'Chapter 4: The House of the Dead'], ['CHAPTER IX: A MIX OF CIVIL WORDS', 'Chapter IX: A Mix of Civil Words'],
    ['CHAPTER ONE: O’BRIEN DOESN’T WAIT', 'Chapter One: O’Brien Doesn’t Wait'], ['CHAPTER TWO: SIX O’CLOCK', 'Chapter Two: Six O’clock'], ['CHAPTER THREE: WHERE I COME FROM', 'Chapter Three: Where I Come From'],
    ['Chapter one', 'Chapter one'],
  ])('%s becomes %s', (typed, shown) => {
    expect(book(`${typed}\n\nSome words of a story.`).chapters[0]!.title).toBe(shown)
  })
})

describe('word and sentence snapping', () => {
  it('snaps to words and widens to the sentence', () => {
    const at = jane.text.indexOf('no net ensnares')
    const r = snapToWords(jane.text, at + 1, at + 8)!
    expect(jane.text.slice(...r)).toBe('no net ensnares')
    const w = widenToSentence(jane, ...r)
    expect(jane.text.slice(...w)).toMatch(/^“I am no bird;.*to leave you\.”$/)
  })
  it('leaves out a comma, semicolon or colon the drag did not cover', () => {
    const at = heights.text.indexOf('Whatever our souls')
    const end = heights.text.indexOf('are the same', at) + 'are the same'.length
    expect(heights.text[end]).toBe(';')
    const got = (a: number, b: number) => heights.text.slice(...markWords(heights.text, a, b)!)
    // Dragged either way, and let go in the middle of the last word.
    for (const [a, b] of [[at, end], [end, at], [at + 2, end - 2]] as const) expect(got(a, b)).toBe('Whatever our souls are made of, his and mine are the same')
    expect(got(at, end + 1)).toBe('Whatever our souls are made of, his and mine are the same;')
    // A full stop is still taken, for it ends the sentence.
    const t = 'She left. He stayed, then: nothing.'
    expect(markWords(t, 0, 8)).toEqual([0, 9])
    expect(markWords(t, 13, 14)).toEqual([13, 19])
    expect(markWords('   ', 0, 2)).toBeNull()
  })
  it('keeps Mr. and “he said” inside one sentence', () => {
    const t = '“Stop, Mr. Brown!” he said. Nobody stopped.'
    expect(sentencesIn(t).map(([a, b]) => t.slice(a, b))).toEqual(['“Stop, Mr. Brown!” he said.', 'Nobody stopped.'])
  })
  it('names a loose mark at the end', () => {
    expect(looseEnd('ensnares me;', 12)).toBe('semicolon')
    expect(trimEnds('go, “', 0, 5)).toEqual([0, 3])
  })
  it('flags only the last quarter of a whole book', () => {
    expect(isLate(jane, 'whole', jane.text.indexOf('Reader, I married him'))).toBe(true)
    expect(isLate(jane, 'whole', jane.text.indexOf('I am no bird'))).toBe(false)
    expect(isLate(jane, 'chapter', jane.text.length - 50)).toBe(false)
  })
})

describe('Word, EPUB and bad files', () => {
  it('reads a Word chapter with italics, a heading and a title', () => {
    const o = openManuscript('chapter.docx', wordChapter())
    expect(o).toMatchObject({ title: 'The Keeper’s Light', author: 'Orla Finch' })
    expect(o.text.chapters.map((c) => c.title)).toEqual(['Chapter One'])
    const p = o.text.paras[1]!
    expect(p.t.slice(...p.i![0]!)).toBe('dark')
    expect(JSON.stringify(o)).not.toMatch(/comment that|Page header/)
  })
  it('joins paragraphs whose mark was deleted, and drops notes, fields and hidden words', () => {
    const o = openManuscript('b.docx', docx(
      `<w:p><w:pPr><w:rPr><w:del/></w:rPr></w:pPr>${run('One ')}</w:p>${para(run('two.'))}` +
      para(`${run('Kept')}<w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:instrText>PAGE 4</w:instrText></w:r>${run(' secret', '<w:vanish/>')}<w:moveFrom>${run(' gone')}</w:moveFrom><w:r><w:rPr><w:rStyle w:val="Emphasis"/></w:rPr><w:t xml:space="preserve"> &amp; so</w:t></w:r>`),
    ))
    expect(o.text.paras.map((p) => p.t)).toEqual(['One two.', 'Kept & so'])
    expect(o.text.paras[1]!.i).toEqual([[5, 9]])
  })
  it('leaves out page numbers, and keeps what other fields say', () => {
    const field = (code: string, result: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    const o = openManuscript('b.docx', docx(
      para(run('She crossed the square.') + field('PAGE', '7')) +
      para(run('See the map') + field('PAGEREF map \\h', '12') + run(' again.')) +
      para(`${run('One of ')}<w:fldSimple w:instr=" NUMPAGES "><w:r><w:t>300</w:t></w:r></w:fldSimple>${run('many.')}`) +
      para(run('She lived at ') + field('HYPERLINK "https://example.com"', 'the harbour') + run('.')) +
      // One field inside another, and one that a broken file never closes.
      para(field(`HYPERLINK "x"</w:instrText></w:r>${field('PAGE', '9')}<w:r><w:instrText>`, 'home')) +
      para(run('Last') + '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' + run('8')) +
      para(run('He waited.')),
    ))
    expect(o.text.paras.map((p) => p.t)).toEqual(['She crossed the square.', 'See the map again.', 'One of many.', 'She lived at the harbour.', 'home', 'Last', 'He waited.'])
  })
  it('reads an EPUB in its own order without notes or the copyright page', () => {
    const o = openManuscript('b.epub', epub())
    expect(o).toMatchObject({ title: 'Salt & Cinder', author: 'Iris Vale' })
    expect(o.text.chapters.map((c) => c.title)).toEqual(['Chapter One', 'The Harbour'])
    expect(o.text.paras.map((p) => p.t)).toEqual(['Chapter One', 'The café was empty. He knew.', '“Stay,” she said.', 'The Harbour', 'Snow fell on the harbour — quietly.'])
    expect(o.text.paras[1]!.i).toEqual([[13, 18], [20, 28]])
  })
  it('refuses a locked EPUB but allows scrambled fonts', () => {
    expect(() => openManuscript('b.epub', epub({ lock: 'text' }))).toThrow(/locked/)
    expect(openManuscript('b.epub', epub({ lock: 'font' })).text.paras.length).toBeGreaterThan(3)
  })
  const wide = (s: string) => Uint8Array.from([...s].flatMap((c) => [c.charCodeAt(0), 0]))
  it.each<[string, Uint8Array, RegExp]>([
    ['a.pdf', strToU8('%PDF-1.7 x'), /Word file .* or an EPUB/],
    ['a.doc', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), /pick \.docx/],
    ['a.docx', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, ...wide('EncryptedPackage'), 0, 0]), /password/],
    ['a.pages', zipSync({ 'Index/Document.iwa': strToU8('x') }), /Pages/],
    ['a.docx', strToU8('not a zip'), /damaged/],
    ['a.docx', wordChapter().slice(0, 300), /damaged|not a Word/],
    ['a.docx', docx(''), /no text/],
    ['a.txt', new Uint8Array(0), /empty/],
    ['a.txt', new Uint8Array(51 * 1024 * 1024), /50 MB/],
    ['a.txt', strToU8('בראשית ברא אלהים את השמים ואת הארץ'), /right-to-left/],
    ['a.jpg', Uint8Array.from([0xff, 0xd8, 0, 0, 0, 0, 0, 0, 0]), /not a text file/],
  ])('refuses %s in plain words', (name, bytes, says) => {
    expect(() => openManuscript(name, bytes)).toThrow(says)
  })
  it.each<[string, string]>([
    ['page.html', '<html><body><h1>Chapter One</h1><p>He never asked twice.</p></body></html>'],
    ['page.htm', '<p>He never asked twice.</p>'],
    ['book.xhtml', '<p>x</p>'],
    ['saved.txt', '\ufeff\n<!DOCTYPE html><p>He never asked twice.</p>'],
    ['book.fb2', '<?xml version="1.0"?><FictionBook><p>x</p></FictionBook>'],
    ['book.tex', '\\chapter{One} He never asked twice.'],
  ])('refuses %s, a file with codes among the words, and says what to export', (name, text) => {
    expect(() => openManuscript(name, strToU8(text))).toThrow(/codes would end up in your words\. Export a Word file \(\.docx\) or an EPUB/)
  })
  it('knows RTF by what is in it, whatever its name', () => {
    expect(() => openManuscript('book.txt', strToU8('{\\rtf1 hello}'))).toThrow(/save it as \.docx/)
  })

  /** Paragraphs with italics shown between slashes, and headings after a #. */
  const seen = (name: string, text: string) => openManuscript(name, strToU8(text)).text.paras.map((p) => {
    let t = p.t
    for (const [a, z] of [...(p.i ?? [])].reverse()) t = `${t.slice(0, a)}/${t.slice(a, z)}/${t.slice(z)}`
    return (p.h ? '# ' : '') + t
  })
  it('reads headings, italics and bold in a Markdown file, and none of the signs stay', () => {
    const text = '---\ntitle: Tide\ntags:\n  - sea\n---\n# Chapter One\n\nShe *never* asked **twice**.\n\n## The Harbor ##\nHe answered. __Always__, and _always_ too late.\n\n***Run,*** he thought, **and *do not* look back.** *It **was** him.*\n\n<!-- fix this -->\n\n> “Stay,” said [Teo](https://example.com/a).[^1]\n\n* * *\n\nIt cost 5 \\* 3\\. The f\\*\\*\\* door.\n\n[^1]: A note.\n\nPart Two\n========\n\nThe end.'
    expect(seen('draft.md', text)).toEqual(['# Chapter One', 'She /never/ asked twice.', '# The Harbor', 'He answered. Always, and /always/ too late.', '/Run,/ he thought, and /do not/ look back. /It was him./', '“Stay,” said Teo.', '* * *', 'It cost 5 * 3. The f*** door.', '# Part Two', 'The end.'])
    expect(openManuscript('draft.markdown', strToU8(text)).text.chapters.map((c) => c.title)).toEqual(['Chapter One', 'The Harbor', 'Part Two'])
  })
  it('reads the same signs in plain text, and leaves every other star, line and number sign alone', () => {
    expect(seen('a.txt', '# Chapter One\n\nShe *never* asked.')).toEqual(['# Chapter One', 'She /never/ asked.'])
    for (const t of ['What the f*** is a sh*t day, he said.', 'She read the note* and the other note*.', 'Five * three * two.', '***', '* * *', '#1 in the shop, #2 at home', '# # #', 'snake_case and a_b', 'He left_ and _she stayed.', '*He never closed it.']) {
      expect(openManuscript('a.txt', strToU8(`One.\n\n${t}\n\nTwo.`)).text.paras.map((p) => p.t), t).toEqual(['One.', t, 'Two.'])
      expect(openManuscript('a.md', strToU8(`One.\n\n${t}\n\nTwo.`)).text.paras.map((p) => p.t), t).toEqual(['One.', t, 'Two.'])
    }
  })
  const top = (name: string, bytes: Uint8Array) => { const { title, author, text } = openManuscript(name, bytes); return { title, author, chapters: text.chapters.map((c) => c.title), first: text.paras[0]!.t } }
  it('takes the title off the top of a Markdown or Word file, or an EPUB, and leaves the chapters their own names', () => {
    const one = { title: 'The Salt Year', author: undefined, chapters: ['Chapter One', 'Chapter Two'], first: 'Chapter One' }
    for (const t of ['# The Salt Year\n\n## Chapter One\n\nShe came.\n\n## Chapter Two\n\nShe went.', '# The Salt Year\n# Chapter One\nShe came.\n\n# Chapter Two\nShe went.', 'The Salt Year\n===\n\nChapter One\n---\n\nShe came.\n\nChapter Two\n---\n\nShe went.']) expect(top('a.md', strToU8(t)), t).toEqual(one)
    expect(top('a.md', strToU8('# THE SALT YEAR\n\nby Orla Finch\n\n# Prologue\n\nShe came.\n\n# The Storm\n\nShe went.'))).toEqual({ title: 'The Salt Year', author: 'Orla Finch', chapters: ['Prologue', 'The Storm'], first: 'Prologue' })
    expect(top('a.md', strToU8('---\ntitle: "The Salt Year"\nauthor: Orla Finch\n---\n# Chapter One\n\nShe came.\n\n# Chapter Two\n\nShe went.'))).toEqual({ ...one, author: 'Orla Finch' })
    const word = docx(para(run('The Salt Year'), 'Title') + para(run('Chapter One'), 'Ttl1') + para(run('She came.')) + para(run('Chapter Two'), 'Ttl1') + para(run('She went.')), {
      'word/styles.xml': strToU8('<w:styles xmlns:w="x"><w:style w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:styleId="Ttl1"><w:name w:val="heading 1"/></w:style></w:styles>'),
    }, '<cp:coreProperties xmlns:cp="a" xmlns:dc="b"><dc:title>Manuscript template</dc:title></cp:coreProperties>')
    expect(top('a.docx', word)).toEqual(one)
    const book = Object.fromEntries(Object.entries(unzipSync(epub())).map(([k, v]) => [k, k.endsWith('c1.xhtml') ? strToU8('<html><body><h1>Salt &amp; Cinder</h1><h2>Chapter One</h2><p>She came.</p></body></html>') : v]))
    expect(top('a.epub', zipSync(book))).toMatchObject({ title: 'Salt & Cinder', chapters: ['Chapter One', 'The Harbour'] })
  })
  it('leaves a first heading alone when it may be the name of a chapter', () => {
    for (const [t, chapters] of [
      ['# Chapter One\n\n## The Arrival\n\nShe came.\n\n# Chapter Two\n\n## The Storm\n\nShe went.', ['Chapter One. The Arrival', 'Chapter Two. The Storm']],
      ['# The Arrival\n\n## Morning\n\nShe came.\n\n# The Storm\n\n## Night\n\nShe went.', ['The Arrival. Morning', 'The Storm. Night']],
      ['# The Arrival\n\nShe came.\n\n# The Storm\n\nShe went.', ['The Arrival', 'The Storm']],
      ['# The Arrival\n\nShe came.', ['The Arrival']],
    ] as const) expect(top('a.md', strToU8(t)), t).toMatchObject({ title: undefined, chapters })
  })
  it('refuses a picture, a video or a sound whatever its name, even one cut off after a few bytes', () => {
    const files: [string, number[]][] = [
      ['JPG', [0xff, 0xd8, 0xff, 0xe0, 0, 0x10]], ['PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]], ['GIF', [...strToU8('GIF89a')]], ['TIFF', [0x49, 0x49, 0x2a, 0]],
      ['WebP', [...strToU8('RIFF'), 9, 9, 0, 0, ...strToU8('WEBP')]], ['MP4', [0, 0, 0, 0x18, ...strToU8('ftypisom')]], ['WebM', [0x1a, 0x45, 0xdf, 0xa3]], ['Ogg', [...strToU8('OggS')]], ['MP3', [...strToU8('ID3'), 4, 0]],
    ]
    for (const [kind, bytes] of files) for (const name of ['photo.jpg', 'book.txt', 'book.md', 'book.docx', 'film.mp4']) for (const more of [0, 1, 400]) {
      expect(() => openManuscript(name, Uint8Array.from([...bytes, ...Array<number>(more).fill(65)])), `${kind} as ${name}, and ${more} more`).toThrow('This is a picture, a video or a sound, not a text file. Open a Word file (.docx), an EPUB or plain text.')
    }
    // Another kind of file nobody can read, however short, and stories that only begin like one.
    expect(() => openManuscript('a.txt', Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0]))).toThrow(/not a text file/)
    for (const t of ['RIFF-RAFF, he called us.', 'ID3 was the name on the door.', 'II* he wrote.', 'MM, she said.', 'The gift was open.']) expect(openManuscript('a.txt', strToU8(t)).text.paras[0]!.t).toBe(t)
  })
  it('says a .docx in the old kind of box is locked, and how to take the password off', () => {
    const box = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
    for (const bytes of [box, [...box, ...Array<number>(600).fill(0)], [...box, ...wide('EncryptedPackage')]]) expect(() => openManuscript('a.docx', Uint8Array.from(bytes))).toThrow(/locked with a password.*File, Info, Protect Document, Encrypt with Password, delete the password/)
    // An old file that somebody only renamed has its text in a part with this name.
    expect(() => openManuscript('a.docx', Uint8Array.from([...box, ...wide('WordDocument')]))).toThrow(/old Word format/)
    expect(() => openManuscript('a.doc', Uint8Array.from(box))).toThrow(/old Word format/)
  })
  it('a novel without signs is the same book as Markdown', () => {
    const text = jane.paras.slice(0, 1500).map((p) => p.t).join('\n\n')
    expect(openManuscript('a.md', strToU8(text)).text).toEqual(openManuscript('a.txt', strToU8(text)).text)
  })

  it('stops unpacking a file that grows without end', () => {
    const bomb = zipSync({ 'word/document.xml': new Uint8Array(210 * 1024 * 1024) }, { level: 1 })
    expect(bomb.length).toBeLessThan(5_000_000)
    expect(() => openManuscript('a.docx', bomb)).toThrow(/200 MB/)
  })
  it('opens a 200,000 word novel in good time', () => {
    const bytes = strToU8(jane.paras.map((p) => p.t).join('\n\n') + '\n\n' + heights.paras.map((p) => p.t).join('\n\n'))
    const t = performance.now()
    expect(indexBook(openManuscript('x.txt', bytes).text).words).toBeGreaterThan(290_000)
    expect(performance.now() - t).toBeLessThan(5000)
  })
})

describe('suggestions', () => {
  it('are whole sentences from the book, spread over it', () => {
    const s = suggestLines(jane, 10)
    expect(s).toHaveLength(10)
    expect(new Set(s.map((x) => Math.floor((x.start / jane.text.length) * 10))).size).toBe(10)
    for (const x of s) expect(jane.text.slice(x.start, x.end)).toMatch(/[.!?;][”’)]?$/)
  })
})

it.each(['nav', 'guide', 'stray', 'no ending', 'xht'])('opens both chapters of an EPUB: %s', (way) => {
  const files = unzipSync(epub())
  const key = 'OEBPS/content.opf'
  let opf = new TextDecoder().decode(files[key])
  if (way === 'nav') delete files['OEBPS/nav.xhtml']
  if (way === 'guide') {
    opf = opf.replace('</package>', '<guide><reference type="toc" href="copy.xhtml"/></guide></package>')
    delete files['OEBPS/copy.xhtml']
  }
  if (way === 'stray') opf = opf.replace('</spine>', '<itemref idref="unknown"/></spine>')
  if (way === 'no ending' || way === 'xht') {
    const name = way === 'xht' ? 'c1.xht' : 'c1'
    opf = opf.replace('c1.xhtml', name)
    files[`OEBPS/${name}`] = files['OEBPS/c1.xhtml']!
    delete files['OEBPS/c1.xhtml']
  }
  files[key] = strToU8(opf)
  const opened = openManuscript('wind.epub', zipSync(files))
  if (way === 'stray') expect(opened.notes.join()).toContain('unknown')
  const words = opened.text.paras.map((p) => p.t)
  for (const p of openManuscript('wind.epub', epub()).text.paras) if (!p.h) expect(words).toContain(p.t)
})

it.each(['reading order', 'contents only', 'only chapter', 'contents without an extension'])('names an unlisted EPUB page from the %s', (way) => {
  const files = unzipSync(epub()), key = 'OEBPS/content.opf'
  let opf = new TextDecoder().decode(files[key]).replace(/<item id="c2"[^>]*\/>/, '')
  if (way.startsWith('contents')) opf = opf.replace('<itemref idref="c2"/>', '')
  const path = way.endsWith('extension') ? 'harbour' : 'c2.xhtml'
  files['OEBPS/nav.xhtml'] = strToU8(new TextDecoder().decode(files['OEBPS/nav.xhtml']).replace('c2.xhtml', path))
  if (way === 'only chapter') opf = opf.replace('<itemref idref="c1"/>', '')
  files[key] = strToU8(opf)
  const open = () => openManuscript('wind.epub', zipSync(files))
  if (way === 'only chapter') return expect(open).toThrow(/c2/)
  const book = open()
  expect(book.notes.join()).toContain(path)
  expect(book.text.paras.some((p) => p.t.includes('empty'))).toBe(true)
  expect(book.text.paras.some((p) => p.t.includes('Snow fell'))).toBe(false)
})
