/** The drawing code itself, on real pixels: every look, size and length of line. */
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { Ask, Lab } from '../../lab/lab.ts'

type W = { lab: Lab }
type Box = { x: number; y: number; w: number; h: number }
const LOOKS = ['marked', 'meet', 'burn', 'thorn', 'cold', 'porch', 'signal'] as const
const HARD = [null, '#ffffff', '#000000', '#ffff00', '#ff0000', '#00ff00', '#0000ff', '#808080', '#fff8e7', '#1a0a2e', '#ff69b4', '#f2c230', '#b8892b', '#e8762c', '#c4262e']

/** Lines like those in today's novels. The first two came out badly in review. */
const MODERN = ['“Come home before the tide does.”', '“Marisol Vane, if you walk out that door, I will follow you in my socks, in the rain, all the way to the ferry.”', 'Some men bring flowers. Rafferty O’Dell brought a shovel.', '“I’m not afraid of you.”', 'You had changed the locks.', 'He had promised himself he would never again fall in love with a woman who could outshoot him.', 'I wanted to tell him that I had loved him since the summer the river took the bridge.', '“You can hate me in the morning, but tonight you are going to have to trust me.”', 'It took her three weeks to notice the house was listening and one more to start talking back to it.']

test.describe.configure({ mode: 'serial' })
let page: Page
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ baseURL: 'http://localhost:4354', viewport: { width: 512, height: 512 } })
  await page.goto('/lab/index.html')
  await page.waitForFunction(() => document.title === 'ready')
  await page.evaluate(() => (window as unknown as W).lab.ready())
})
test.afterAll(() => page.close())

test('no look cuts, overflows or shrinks any line, in any size', async () => {
  const bad = await page.evaluate((looks) => {
    const lab = (window as unknown as W).lab
    const out: string[] = []
    let n = 0
    for (const look of looks) for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['carousel', 'story'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide']] as const)
      for (const text of ['w1', 'w4', 'w26', 'w70', 'hard']) for (const lettering of [0, 1, 2] as const) for (const place of ['upper', 'middle', 'lower'] as const) {
        const r = lab.inspect({ look, format, size, text, lettering, place, credit: true })
        const name = `${look} ${format} ${size} ${text} ${lettering} ${place}`
        const s = r.frame.safe
        n++
        // On a graphic all the words share one picture, so a long line is set smaller.
        // One word of 22 letters has to be smaller still to fit across a phone.
        const least = (format === 'graphic' ? 0.55 : text === 'hard' ? 0.7 : 0.8) * r.frame.min
        for (const c of r.cards) {
          if (c.left < s.x - 2 || c.right > s.x + s.w + 2 || c.top < s.y - 2 || c.bottom > s.y + s.h + 2) out.push(`${name}: outside ${JSON.stringify(c)}`)
          if (c.size < least) out.push(`${name}: ${c.size.toFixed(0)} px letters`)
        }
        if (format === 'carousel' && (r.count < 2 || r.count > 10)) out.push(`${name}: ${r.count} slides`)
      }
    return { out, n }
  }, LOOKS)
  console.log(`      ${bad.n} layouts measured`)
  expect(bad.out.slice(0, 20)).toEqual([])
})

test('words stay readable on every look, ground and cover color, on real pixels', async () => {
  test.setTimeout(300_000)
  const r = await page.evaluate(([looks, hard]) => {
    const lab = (window as unknown as W).lab
    const out: string[] = []
    const low: Record<string, number> = {}
    for (const look of looks!) for (const ground of [0, 1, 2]) for (const accent of hard!) for (const text of ['w4', 'w26']) {
      const a = { look, text, ground, accent } as Ask
      const worst = lab.letters(a, 0.7).worst
      low[look] = Math.min(low[look] ?? 99, worst)
      // Letters here are 64 px and up. The rule for large text is 3 to 1.
      if (worst < (look === 'cold' ? 3 : 4.5)) out.push(`${look} ${ground} ${accent}: ${worst.toFixed(2)}`)
    }
    return { out, low }
  }, [LOOKS, HARD] as const)
  console.log(`      lowest contrast: ${Object.entries(r.low).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`)
  expect(r.out.slice(0, 20)).toEqual([])
})

test('stressed words stay readable on every look, ground and cover color, and choosing none really is none', async () => {
  test.setTimeout(300_000)
  const r = await page.evaluate(([looks, hard]) => {
    const lab = (window as unknown as W).lab
    const out: string[] = []
    for (const look of looks!) for (const ground of [0, 1, 2]) for (const accent of hard!) {
      const { worst } = lab.letters({ look, text: 'w4', ground, accent, stress: [0, 1, 2, 3], format: 'graphic', size: 'feed' } as Ask, 0.7)
      if (worst < 3) out.push(`${look} ${ground} ${accent}: ${worst.toFixed(2)}`)
    }
    return out
  }, [LOOKS, HARD] as const)
  expect(r.slice(0, 20)).toEqual([])
  const pictures = await page.evaluate(async (looks) => {
    const lab = (window as unknown as W).lab
    const out: Record<string, string[]> = {}
    for (const look of looks) out[look] = await Promise.all([undefined, [], [1]].map((stress) => lab.print({ look, text: 'w26', stress, format: 'graphic', size: 'feed' } as Ask)))
    return out
  }, LOOKS)
  for (const look of LOOKS) {
    const [natural, none, one] = pictures[look]!
    expect(one, `${look} shows a stressed word`).not.toBe(none)
    // Only these two pick words by themselves.
    if (look === 'thorn' || look === 'cold') expect(natural, look).not.toBe(none)
    else expect(natural, look).toBe(none)
  }
})

test('the words painted in another color are exactly the ones Pieces marks, in every kind of file', async () => {
  const lines = ['“I will never forgive you,” she whispered.', '“You burned the rice,” Teo said.', '“You burned the rice,” said Teo.', '“Stay,” he said.', '“Watch me,” she said, and she turned the key.', 'He asked nothing of me but the truth, and I gave him everything else.', '“I never left you. I only stopped knocking on a door you had already locked, and then I went home.”']
  let stressed = 0
  for (const look of ['thorn', 'cold'] as const) for (const ground of [0, 1, 2]) for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['graphic', 'feed']] as const) for (const say of lines) for (const stress of [undefined, [1]]) {
    const cards = await page.evaluate((a) => (window as unknown as W).lab.painted(a), { look, ground, format, size, text: 'own', say, stress } as Ask)
    const name = `${look} ${ground} ${format} ${say}`
    const words = cards.flat()
    expect(words.filter((w) => w.color === 'none'), name).toEqual([])
    for (const c of cards) {
      const plain = new Set(c.filter((w) => !w.marked).map((w) => w.color))
      expect(plain.size, name).toBeLessThanOrEqual(1)
      for (const w of c.filter((w) => w.marked)) { stressed++; expect(plain.has(w.color), `${name}: ${w.text}`).toBe(false) }
    }
    const on = words.filter((w) => w.marked).map((w) => w.text).join(' ')
    if (stress) expect(on, name).toBe(say.split(' ')[1])
    else { expect(on.length, name).toBeGreaterThan(3); expect(on, name).not.toMatch(/\b(?:whispered|said)\b/) }
  }
  expect(stressed).toBeGreaterThan(300)
})

test('stressed words stand out at least as much as the words around them, on every ground and cover color', async () => {
  test.setTimeout(300_000)
  let n = 0
  for (const look of LOOKS) {
    const r = await page.evaluate(([look, hard]) => {
      const lab = (window as unknown as W).lab
      const bad: string[] = []
      let n = 0
      for (const ground of [0, 1, 2]) for (const accent of hard) for (const [format, size] of [['graphic', 'feed'], ['video', 'story']] as const) {
        const cards = lab.painted({ look, ground, accent, format, size, text: 'own', say: '“You may stay for dinner, and then I will end you.”', stress: [5, 6, 7, 8, 9] })
        for (const c of cards) {
          const plain = c.filter((w) => !w.marked)
          for (const w of c.filter((x) => x.marked)) {
            n++
            if (!w.lined && plain.some((x) => x.face === w.face && x.contrast > w.contrast)) bad.push(`${look} ${ground} ${accent} ${format} ${w.text}: ${w.contrast.toFixed(1)}`)
            // On its own color, Cold Open once had the plain words brighter.
            if (look === 'cold' && ground === 2 && accent === '#0000ff' && plain.some((x) => x.contrast > w.contrast)) bad.push(`${look} ${ground} ${accent} ${format} ${w.text} is weaker`)
          }
          for (const w of plain) if (w.lined) bad.push(`${look} ${ground} ${accent} ${format} ${w.text}: a line under a plain word`)
        }
      }
      return { n, bad }
    }, [look, HARD] as const)
    n += r.n
    expect(r.bad.slice(0, 20)).toEqual([])
  }
  console.log(`      ${n} stressed words measured`)
  expect(n).toBeGreaterThan(2000)
})

test('every look keeps moving, on every card and on the last one', async () => {
  test.setTimeout(600_000)
  const all: string[] = []
  for (const look of LOOKS) {
    const got: { name: string; share: number; longest: number; at: number }[] = []
    for (const ground of [0, 1, 2]) for (const text of ['w1', 'w26', 'w70']) for (const noCover of [true, false]) {
      if (text === 'w70' && ground) continue
      got.push({ name: `${ground} ${text} no cover ${noCover}`, ...(await page.evaluate((a) => (window as unknown as W).lab.frozen(a), { look, text, ground, noCover } as Ask)) })
    }
    const worst = got.reduce((a, b) => (b.longest > a.longest ? b : a))
    all.push(`${look} ${Math.round(Math.max(...got.map((g) => g.share)) * 100)}% and ${(worst.longest / 1000).toFixed(1)} s`)
    for (const g of got) expect(g.longest, `${look} ${g.name}, near ${g.at}`).toBeLessThanOrEqual(1000)
  }
  console.log(`      most time without movement, and the longest: ${all.join(', ')}`)
})

test('in Meet Cute the shapes never run behind the words', async () => {
  for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'wide']] as const) for (const text of ['w1', 'w4', 'w26', 'w70', 'hard']) for (const place of ['upper', 'middle', 'lower'] as const) for (const lettering of [0, 1, 2] as const) {
    const spread = await page.evaluate((a) => (window as unknown as W).lab.behind(a), { look: 'meet', format, size, text, place, lettering, credit: true } as Ask)
    for (const v of spread) expect(v, `${format} ${size} ${text} ${place} ${lettering}`).toBeLessThan(0.02)
  }
})

test('no shape touches any text, and nothing is painted over one, with long names', async () => {
  test.setTimeout(400_000)
  let n = 0
  for (const look of LOOKS) {
    const r = await page.evaluate((look) => {
      const lab = (window as unknown as W).lab
      const out: string[] = []
      let n = 0
      for (const [format, size, kind] of [['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide'], ['carousel', 'feed'], ['carousel', 'story'], ['video', 'story'], ['video', 'story', 'seriesOrder']] as const)
        for (const long of [true, false]) for (const noCover of [true, false]) for (const ground of [0, 1, 2]) {
          // A graphic has no closing card, so a cover changes nothing on it.
          if (format === 'graphic' && noCover) continue
          const t = lab.touched({ look, format, size, kind, text: 'w26', long, noCover, ground, credit: true })
          n++
          if (t.edge > 8 || t.over > 2) out.push(`${look} ${format} ${size} ${kind ?? ''} long ${long} no cover ${noCover} ground ${ground}: ${JSON.stringify(t)}`)
        }
      return { out, n }
    }, look)
    n += r.n
    expect(r.out).toEqual([])
  }
  console.log(`      ${n} pieces searched for shapes behind their words, titles, names and credit`)
})

test('rows never strand a word or part a name, and a title that fits stays on one row', async () => {
  test.setTimeout(300_000)
  const novel = readFileSync('tests/fixtures/jane-eyre.txt', 'utf8').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/[\s_]+/g, ' ').trim())
  const said = novel.filter((p) => p.length > 20 && p.length < 420 && !/CHAPTER|Gutenberg/.test(p))
  const lines = ['“I came home.”', '“You’re early,” said the duke. “By eleven years.”', 'She had one letter from it; and she had let him, and she would again.', 'There was nothing left between me and a blade again, and I was glad of it.', '“Stay,” he said, and it was the first kind thing anyone had asked of me in a year.', ...MODERN, ...said.filter((_, n) => n % Math.floor(said.length / 70) === 0)]
  const r = await page.evaluate(([looks, lines]) => {
    const lab = (window as unknown as W).lab
    const bad: string[] = []
    const loose: string[] = []
    const uneven: string[] = []
    let rows = 0
    for (const look of looks!) for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'wide']] as const) for (const say of lines!) for (const c of lab.rows({ look, format, size, text: 'own', say })) {
      rows += c.rows.length
      // One word of ten on a card can leave no better way, so what counts is that it is rare.
      if (c.flaws) bad.push(`${look} ${size} ${format}: ${c.rows.join(' / ')}`)
      if (c.uneven) uneven.push(`${look} ${size} ${format}: ${c.rows.join(' / ')}`)
      if (c.loose) loose.push(`${look} ${size} ${format}: ${c.rows.join(' / ')}`)
    }
    const titles = looks!.flatMap((look) => ['The Harbor Wall', 'Salt and Cinder', 'Jane Eyre'].flatMap((title) => [true, false].map((noCover) => ({ look, title, noCover, rows: lab.rows({ look, format: 'carousel', size: 'feed', text: 'w4', title, noCover }).find((c) => c.small.length)!.small[0]! })))).filter((t) => t.rows.length > 1).map((t) => JSON.stringify(t))
    return { rows, bad, loose, uneven, titles }
  }, [[...LOOKS], lines] as const)
  console.log(`      ${r.rows} rows, ${r.bad.length} cards with a stranded word${r.bad.length ? `: ${r.bad.slice(0, 8).join(' | ')}` : ''}`)
  console.log(`      ${r.loose.length} cards with a row that ends on a small word, or on he before said${r.loose.length ? `: ${r.loose.slice(0, 8).join(' | ')}` : ''}`)
  console.log(`      ${r.uneven.length} cards with a word of six to eight letters alone, or a name in two${r.uneven.length ? `: ${r.uneven.slice(0, 8).join(' | ')}` : ''}`)
  expect(r.titles).toEqual([])
  // Some words are too long for any neighbor at a good size, so a few remain.
  expect(r.uneven.length / r.rows).toBeLessThan(0.003)
  expect(r.uneven.filter((b) => /Marisol|Rafferty|Come home/.test(b))).toEqual([])
  // No row ends on "the" or cuts "he" from "said", but for one short line that has no better way with letters of a good size: "before the / tide does".
  // Now and then "in" or "of" has none either.
  expect(r.loose.filter((b) => !b.includes('Come home') && /(?:^|[ “‘])(?:a|an|the)(?= \/ )|\b(?:he|she|I) \/ (?:said|asked|cried|replied|returned|answered)\b/i.test(b))).toEqual([])
  expect(r.loose.length / r.rows).toBeLessThan(0.002)
  expect(r.loose.filter((b) => /and a blade|“Stay,” he/.test(b.replaceAll(' / ', ' ')))).toEqual([])
  expect(r.bad.filter((b) => /came home|You’re early|she had let him/.test(b.replaceAll(' / ', ' ')))).toEqual([])
  expect(r.bad.length / r.rows).toBeLessThan(0.002)
})

test('in a short line each sentence has rows of its own, and nobody is cut from what they say', async () => {
  // Twelve lines that once broke badly, and more of the same kind.
  const short = ['I didn’t fall for him. I was pushed.', '“Mine,” he growled.', '“Yours,” she said.', '“Stay,” he begged.', 'He lied. I let him.', 'She ran. He followed.', 'I hated him. I married him.', '“Don’t go.” He went.', 'We were happy. It was a Tuesday.', 'He was dead. He was also late.', '“I hated you,” she said, “until I didn’t.”', '“You should be,” he said.',
    '“Come here,” said Teo.', 'He said, “Stay.” So I stayed.', '“No. Not again.”', '“Run,” the duke said. “Now.”', 'He kissed me. I kissed him back. We were doomed.', '“You’re late,” he said. “You’re dead,” I said.', 'The house was empty. The kettle was still warm.', '“I love you.” “I know.”']
  let n = 0
  for (const look of LOOKS) {
    const cards = await page.evaluate(([look, short]) => {
      const lab = (window as unknown as W).lab
      return ([['video', 'story'], ['carousel', 'feed'], ['carousel', 'story'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide']] as const).flatMap(([format, size]) => short.flatMap((say) => lab.rows({ look, format, size, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, name: `${look} ${format} ${size}: ${c.rows.join(' / ')}` }))))
    }, [look, short] as const)
    for (const { rows, name } of cards) {
      n++
      for (const r of rows) {
        expect(r, name).not.toMatch(/[.!?][”’]? [“\p{Lu}]/u)
        expect(r, name).not.toMatch(/ (?:he|she|the|duke|said)$/)
        expect(r, name).not.toMatch(/^(?:I|He|She|he|she|It|We|said\.|growled\.|begged\.)$/)
      }
      // One thin row in a tall picture is as bad as a word alone.
      if (!/wide/.test(name)) expect(rows.length, name).toBeGreaterThan(/,” (?:he|she|said) /.test(rows.join(' ')) ? 1 : 0)
    }
  }
  console.log(`      ${n} cards with short lines`)
})

const SIZES = [['video', 'story'], ['carousel', 'feed'], ['carousel', 'story'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide']] as const
/** Ten lines that once broke badly: a setup, then the punch line, in 13 to 16 words. */
const TWO = ['I was not the first wife. I was not even the first this year.', 'He said he would wait for me until spring. He did not say which one.', 'The letter was three lines long and it ruined me. I kept it anyway.', 'She had been dead for a week. It had not improved her manners at all.', 'My husband came home on a Tuesday. We had buried him the Friday before.', '“You said you would never come back here.” “I said a lot of things to you.”', 'There is one rule in this house. Nobody opens the blue door after dark.', 'I have loved you since the day we met. I have hated you slightly longer.', 'We were happy for exactly nine days. On the tenth I found the other ring.', 'The dragon was not the problem. The problem was the man who had named it.']

test('no row ends on the first words of a sentence, and up to twenty words each sentence has rows of its own', async () => {
  test.setTimeout(300_000)
  const lines = [...TWO, 'The duke was late. He was also bleeding, and it was not entirely his own blood on the carpet.', 'The first time I died, it was raining. The second time, I brought an umbrella and a grudge.', '“I don’t do second chances,” I said. He smiled. “Good. This is our third.”',
    // More than twenty words.
    'She did not scream when the door opened. She had been waiting for eleven years, and she knew exactly what she wanted to say to him. Then he smiled.', 'He had burned the village and the bridge and every letter I ever wrote him. I still set a place for him at the table. Old habits die harder than old kings do.', 'You can bury a secret in the woods behind the house. It will not stay there. Nothing I ever buried did, and I have buried a great many things.']
  let n = 0
  for (const look of LOOKS) {
    const cards = await page.evaluate(([look, lines, sizes]) => {
      const lab = (window as unknown as W).lab
      return sizes.flatMap(([format, size]) => ([0, 1, 2] as const).flatMap((lettering) => lines.flatMap((say) => lab.rows({ look, format, size, lettering, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, few: say.split(' ').length <= 20, name: `${look} ${format} ${size} ${lettering}: ${c.rows.join(' / ')}` })))))
    }, [look, lines, SIZES] as const)
    for (const { rows, few, name } of cards) {
      n++
      for (const r of rows) {
        const starts = [...r.matchAll(/[.!?][”’]? (?=[“‘]?\p{Lu})/gu)].map((m) => m.index + m[0].length)
        const last = starts.length ? r.slice(starts.at(-1)) : ''
        if (few) expect(last, name).toBe('')
        // A whole sentence of a word or two may stand there.
        else if (last && !/[.!?][”’]?$/.test(last)) expect(last.split(' ').length, name).toBeGreaterThan(2)
      }
    }
  }
  console.log(`      ${n} cards with a setup and a punch line`)
  expect(n).toBeGreaterThan(2000)
})

/** Eight long lines. */
const LONG = [
  '“I am no bird; and no net ensnares me; I am a free human being with an independent will, which I now exert to leave you.”',
  'I had promised my father that I would never set foot in the Marlowe house again, and I kept that promise for eleven years, until the night the Marlowe house caught fire.',
  '“You can have the horse, the house and the good silver,” he said, “but if you take that dog I will follow you to the end of the earth.”',
  'She was not beautiful, everyone agreed on that, but when she laughed the candles leaned toward her, and so, God help me, did I.',
  'There was a bell in the tower that nobody had rung since the war. On the night I arrived, it rang nine times, and by morning there were nine empty beds.',
  'He was wearing a borrowed coat and somebody else’s name. I was wearing my grandmother’s pearls and a wire. We danced until two, and neither of us told the truth once.',
  '“I don’t need you to be good,” she said. “I need you to be here, on time, with the shovel.”',
  'The sea took my brother in March, my father in May, and in June it had the nerve to send me a man who could not swim.',
]
/** A short conversation, and one with turns of very different length. */
const TALKS = [
  ['“You’re early,” she said.', '“You’re armed.”', '“I’m always armed. You’re never early.”', '“I missed you.” He put down the flowers. “I also missed the last boat.”', 'She put down the sword.'],
  ['“Stay.”', '“You know I can’t, not with the river this high and your brother waiting at the ferry with a gun.”', '“Then take the horse.”'],
]

test('letters do not jump in size inside a video, a carousel or a conversation', async () => {
  const r = await page.evaluate(([looks, long, talks]) => {
    const lab = (window as unknown as W).lab
    const bad: string[] = []
    let [n, low] = [0, 1]
    for (const look of looks) for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['carousel', 'story']] as const) for (const lettering of [0, 1, 2] as const)
      for (const a of [...long.map((say) => ({ say })), ...talks.map((turns) => ({ kind: 'scene' as const, turns }))]) {
        const cards = lab.rows({ look, format, size, lettering, text: 'own', ...a }).filter((c) => c.rows.length)
        const sizes = cards.map((c) => c.size)
        const part = Math.min(...sizes) / Math.max(...sizes)
        n++
        low = Math.min(low, part)
        if (part < 0.75) bad.push(`${look} ${format} ${size} ${lettering}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}`)
      }
    // The film on the front page is this one, and its letters may not get small to be even.
    const film = lab.rows({ look: 'marked', text: 'w26' }).filter((c) => c.rows.length).map((c) => c.size)
    return { n, low, bad, film }
  }, [LOOKS, LONG, TALKS] as const)
  console.log(`      ${r.n} pieces, the smallest card is ${Math.round(r.low * 100)}% of the largest. The front page film: ${r.film.map(Math.round).join(', ')} px`)
  expect(r.bad).toEqual([])
  expect(Math.min(...r.film)).toBeGreaterThan(75)
})

/** Fifteen lines that once broke badly, and more of the same kind. */
const COMMAS = ['If the sea wants me back, it can come and ask.', 'I have buried three husbands, and I only meant to bury two.', 'If you want the crown, take it off my head.', 'When the bells stopped, we knew he was lying.', 'She loved him, which was her second mistake.', 'He was a good man, so I left him alone.', 'By the time he looked up, I had stolen his watch.', 'I was never lost, I was only early.', 'You are not my enemy, but you are standing where he stood.', 'Every night he locked the gate, and every night I climbed it.', 'He asked for the truth, so I gave him the salt instead.', 'If this is a dream, do not let him wake me.', 'I kept the ring, sold the house and forgave no one.', 'As far as curses go, this one had good hair.', 'He could have my hand, but he would never have the map.',
  'He smiled; I reached for the salt.', 'After the funeral, everyone danced.', 'He said nothing, which told me everything.', 'No, my lord, I will not marry you before breakfast.', 'My darling, my enemy, my only friend, come home.', 'The key was under the mat, the knife was under the bed, and I was under no illusions.', 'He smelled of cedar and gunpowder, and I had always been weak for cedar.', '“If I kiss you now,” he said, “we lose the war.”']

test('a row does not run past a comma to end a word or two later', async () => {
  const cards = await page.evaluate(([looks, sizes, lines]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => ([0, 1, 2] as const).flatMap((lettering) => lines.flatMap((say) => lab.rows({ look, format, size, lettering, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, tripped: c.tripped, name: `${look} ${format} ${size} ${lettering}: ${c.rows.join(' / ')}` }))))))
  }, [LOOKS, SIZES, COMMAS] as const)
  console.log(`      ${cards.length} cards with a comma`)
  for (const { rows, tripped, name } of cards) {
    expect(tripped, name).toBe(0)
    for (const r of rows.slice(0, -1)) expect(r, name).not.toMatch(/[\p{L}’][,;:][”’]? [“‘]?[\p{L}’]+(?: [\p{L}’]+)?$/u)
  }
})

/** Lines with a hyphen or a typed dash, and more of the same kind. */
const HYPHENS = ['The last time I saw Elias Thornbury-Vane, he was on fire.', 'Nobody says no to Anna-Lise Hartwell twice.', 'I married Lord Ashcombe-Reyes for his library.', 'It was a well-mannered murder.', 'Everyone feared my mother-in-law, even the wolves.', 'I should have run - instead, I asked his name.',
  'I should have run – instead, I asked his name.', 'I should have run--instead, I asked his name.', 'He was a well-to-do, good-for-nothing, happy-go-lucky thief.', '“W-w-wait,” she said.', 'The war of 1914–18 took his left hand and his good-looking brother.', 'I waited . . . and nobody came to the half-open door.', '“—and then he left,” she said. “Half-naked.”']

test('no row ends inside a word with a hyphen, and none begins with a dash on its own', async () => {
  const cards = await page.evaluate(([looks, sizes, lines]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => ([0, 1, 2] as const).flatMap((lettering) => lines.flatMap((say) => lab.rows({ look, format, size, lettering, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, cut: c.cut, name: `${look} ${format} ${size} ${lettering}: ${c.rows.join(' / ')} ${Math.round(c.size)}` }))))))
  }, [LOOKS, SIZES, HYPHENS] as const)
  console.log(`      ${cards.length} cards with a hyphen or a dash`)
  for (const { rows, cut, name } of cards) {
    expect(cut, name).toBe(0)
    for (const r of rows) expect(r, name).not.toMatch(/^[-–—.](?!and)|[^\s-]-$|\d–$|^“—$/)
  }
})

test('a row does not part a number from its noun, or begin with the last word or two before a pause', async () => {
  const lines = ['“Put down the crown, Isolde, or put it on, but I will not stand in this freezing chapel one more minute while you make up your mind.”', 'It took her nine years to forget his name and one phone call to remember it.', 'Some doors stay shut because someone is holding them.', 'They were certain that winter: the snow, the wolves and the man at the door would all want feeding.',
    'She thought of every door she had closed behind her, every town she had left before it could leave her, every careful, quiet year she had called a life, and she understood, standing in a kitchen that smelled of cardamom and rain, that she had never once been running toward anything until now, until him, until this small and stubborn and impossible island that had refused to let her go.']
  const cards = await page.evaluate(([looks, sizes, lines]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => lines.flatMap((say) => lab.rows({ look, format, size, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, trailing: c.trailing, name: `${look} ${format} ${size}: ${c.rows.join(' / ')} ${Math.round(c.size)}` })))))
  }, [LOOKS, SIZES, lines] as const)
  for (const { rows, trailing, name } of cards) {
    expect(trailing, name).toBe(0)
    for (const r of rows.slice(0, -1)) expect(r, name).not.toMatch(/\b(?:nine|put it|doors stay|certain that)$/)
  }
})

test('one turn does not make a whole conversation small', async () => {
  const r = await page.evaluate(([looks, talks]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => ([['video', 'story'], ['carousel', 'feed'], ['carousel', 'story']] as const).flatMap(([format, size]) => talks.map((turns) => {
      const cards = lab.rows({ look, format, size, text: 'own', kind: 'scene', turns }).filter((c) => c.rows.length)
      return { look, sizes: cards.map((c) => c.size), name: `${look} ${format} ${size}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}` }
    })))
  }, [LOOKS, [TALKS[0]!, ['“You’re early.”', '“You’re armed.”', '“I’m always armed. You’re never early.”']]] as const)
  for (const { look, sizes, name } of r) {
    expect(Math.min(...sizes), name).toBeGreaterThanOrEqual(look === 'signal' ? 75 : 90)
    expect(Math.min(...sizes) / Math.max(...sizes), name).toBeGreaterThanOrEqual(0.75)
  }
})

/** Four conversations where one turn is long, and more of the same kind. */
const LONG_TURNS = [
  ['“Swear it.”', '“On what?”', '“On something you’d actually miss.”', '“Then I swear it on you, and on every morning I have left, and may the gods be watching closely.”'],
  ['“I waited at that station for three hours with your suitcase, your cat and your mother.”', '“How was the cat?”'],
  ['“Why did you come?”', '“Because the house was empty and the bed was cold and your terrible dog kept looking at the door as if I had done it.”', '“You had.”'],
  ['“You’re staring.”', '“I’m navigating.”', '“We’re parked, Tobias.”', '“Then I’m staring.”'],
  ['“Is he dead?”', '“Mostly.”', '“Mostly?”', '“He blinked at me, Mr. Abernathy, which I took as a personal insult.”', '“And then?”', '“And then I hit him again.”'],
  ['“Marry me.”', '“No.”', '“Ask me again when you are sober, when my father is dead, and when the house is not on fire, and I will think about thinking about it, which is more than I have ever promised any man in this county or the next.”'],
]

test('a long turn takes more rows or a second card, and the conversation stays large', async () => {
  const r = await page.evaluate(([looks, talks]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => ([['video', 'story'], ['carousel', 'feed'], ['carousel', 'story']] as const).flatMap(([format, size]) => talks.map((turns) => {
      const cards = lab.rows({ look, format, size, text: 'own', kind: 'scene', turns }).filter((c) => c.rows.length)
      return { look, sizes: cards.map((c) => c.size), cut: cards.reduce((n, c) => n + c.cut, 0), name: `${look} ${format} ${size}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}` }
    })))
  }, [LOOKS, LONG_TURNS] as const)
  console.log(`      ${r.length} conversations, the smallest letters are ${Math.round(Math.min(...r.filter((x) => x.look !== 'signal').map((x) => Math.min(...x.sizes))))} px, and ${Math.round(Math.min(...r.filter((x) => x.look === 'signal').map((x) => Math.min(...x.sizes))))} in Far Signal`)
  for (const { look, sizes, cut, name } of r) {
    expect(Math.min(...sizes), name).toBeGreaterThanOrEqual(look === 'signal' ? 75 : 90)
    expect(Math.min(...sizes) / Math.max(...sizes), name).toBeGreaterThanOrEqual(0.75)
    expect(cut, name).toBe(0)
  }
})

test('a word that can’t be large does not make the other turns small, and a name with a hyphen stays whole in a conversation', async () => {
  const r = await page.evaluate((looks) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => [['“Incomprehensibilities.”', '“Yes.”'], ['“Who?”', '“Lord Ashcombe-Reyes, and the whole Thornbury-Vane household.”']].map((turns) => {
      const cards = lab.rows({ look, text: 'own', kind: 'scene', turns }).filter((c) => c.rows.length)
      return { look, sizes: cards.map((c) => c.size), rows: cards.flatMap((c) => c.rows), name: `${look}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}` }
    }))
  }, LOOKS)
  for (const { look, sizes, rows, name } of r) {
    // “Yes.” and “Who?” are the turns that can be large.
    expect(Math.max(...sizes), name).toBeGreaterThanOrEqual(look === 'signal' ? 75 : 90)
    for (const row of rows) expect(row, name).not.toMatch(/[^\s-]-$/)
  }
})

/** The lines of reviews 9, 10 and 11 with a number or a date written out, and more of the same kind. */
const NUMBERS = ['He laughed, and he had the kind of smile that made a person forget a list of grievances she had spent four hundred miles perfecting.', 'It took twenty thousand men and one stubborn cook to hold the bridge.', 'I have buried two husbands, sold three houses and lied to at least forty five priests.',
  'Ninety nine of them came back, and not one would say what they had seen.', 'He owed me fifty thousand crowns, a horse and an apology.', 'We left at ten o’clock with six hundred men and came home at dawn with nine.', 'She had been dead for one hundred and twelve years and she still hated the curtains.',
  'By half past nine I had a body, a badge and no breakfast.', 'She was one hundred and four and she still cheated at cards.', 'Six feet two of bad decisions walked into my bakery at 5:58 a.m. and asked for decaf.',
  'Come to the boathouse at quarter to midnight, and come alone.', 'He was six foot four and he cried at the puppet show.', 'I waited two and a half years for him to finish that sentence.', 'At seven thirty the bells began, and by nine thirty nobody was left to ring them.', 'I died at ten past three, and by twenty past four I was bored of it.', 'It was nineteen forty five, and my grandmother had just stolen a tank.', 'There were a thousand and one reasons to leave and I had married the one to stay.', 'On June 21 the sun forgot to set.',
  // Lines that once broke badly, dates said day first, and more of the same kind.
  'On the twenty-first of June the letter had said: come before the roof does.', 'We were married on the twenty-first of September in the rain.',
  'We were married on the twenty-first of June, and by the twelfth of March I was a widow.', 'He came back on the 3rd of May with somebody else’s ring.', 'The third of May was a Tuesday, and nobody told the dead.', 'Meet me on Friday the thirteenth, and do not bring flowers.', 'In the summer of 1893 the river gave back everything it had taken.', 'She kissed me on New Year’s Eve and denied it by the first of January.', 'My mother died on 3 May 1911, and the clocks have been wrong since.', 'On the fifth of the month he paid the rent and on the sixth he burned the house.']
/** What must stand in one row of those lines. */
const WHOLE = ['four hundred', 'twenty thousand', 'forty five', 'Ninety nine', 'fifty thousand', 'ten o’clock', 'six hundred', 'one hundred and twelve', 'half past nine', 'one hundred and four', 'Six feet two', '5:58 a.m.', 'quarter to midnight', 'six foot four', 'two and a half', 'seven thirty', 'nine thirty', 'ten past three', 'twenty past four', 'nineteen forty five', 'a thousand and one', 'June 21', 'twenty-first of June', 'twenty-first of September', 'twelfth of March', '3rd of May', 'third of May', 'Friday the thirteenth', 'summer of 1893', 'New Year’s Eve', 'first of January', '3 May 1911', 'fifth of the month']
const LONG_DATES = ['twenty-first of June', 'twenty-first of September', 'fifth of the month']

test('no row and no card ends inside a number written out', async () => {
  const cards = await page.evaluate(([looks, sizes, lines]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => ([0, 1, 2] as const).flatMap((lettering) => lines.map((say) => {
      const cards = lab.rows({ look, format, size, lettering, text: 'own', say }).filter((c) => c.rows.length)
      return { rows: cards.flatMap((c) => c.rows), name: `${look} ${format} ${size} ${lettering}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}` }
    }))))
  }, [LOOKS, SIZES, NUMBERS] as const)
  console.log(`      ${cards.length} pieces with a number written out`)
  const found = new Set<string>()
  const cut: string[] = []
  for (const { rows, name } of cards) for (const number of WHOLE) {
    if (!rows.join(' ').includes(number)) continue
    found.add(number)
    // Far Signal has the widest letters. On a video “the fifth of the month” does not fit in one row of them at the least size.
    if (number === 'fifth of the month' && name.startsWith('signal video')) continue
    // A long date may part before its "of", and nowhere else, so its letters stay large.
    const [day, month] = number.split(/ (?=of )/)
    const parted = LONG_DATES.includes(number) && rows.some((row, n) => row.endsWith(day!) && rows[n + 1]?.startsWith(month!))
    if (!parted && !rows.some((row) => row.includes(number))) cut.push(`${number} in ${name}`)
  }
  expect(cut).toEqual([])
  expect([...found].sort()).toEqual([...WHOLE].sort())
})

test('a short line with a date or an amount is set nearly as large as one without', async () => {
  const pairs = [
    ['On the twenty-first of June the letter had said: come before the roof does.', 'On the narrow kitchen table the letter had said: come before the roof does.'],
    ['We were married on the twenty-first of September in the rain.', 'We were married in the garden behind the church in the rain.'],
    ['She was born on the twenty-seventh of September.', 'She was born in the cabin behind the orchard.'],
  ] as const
  const sizes = await page.evaluate(([looks, sizes, pairs]) => {
    const lab = (window as unknown as W).lab
    const size = (a: Ask) => Math.min(...lab.rows(a).filter((c) => c.rows.length).map((c) => c.size))
    return looks.flatMap((look) => sizes.flatMap(([format, frame]) => pairs.map(([dated, plain]) => {
      const [d, p] = [dated, plain].map((say) => size({ look, format, size: frame, text: 'own', say })) as [number, number]
      return { name: `${look} ${format} ${frame}: ${dated}`, part: d / p }
    })))
  }, [LOOKS, SIZES, pairs] as const)
  console.log(`      ${sizes.length} pairs, the smallest at ${Math.round(Math.min(...sizes.map((s) => s.part)) * 100)}%`)
  expect(sizes.filter((s) => s.part < 0.7)).toEqual([])
})

test('no line up to 20 words has a row of one or two short words beside one twice as wide, when they fit in one row', async () => {
  const lines = ['She had twenty thousand dollars in a bank she did not trust, and a husband she did.', '“You are the only harbor I ever wanted,”', 'He was six feet two and had never once in his life known what to do with his hands.', ...MODERN, ...NUMBERS].filter((l) => l.split(' ').length <= 20)
  const cards = await page.evaluate(([looks, sizes, lines]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => lines.map((say) => {
      const cards = lab.rows({ look, format, size, text: 'own', say }).filter((c) => c.rows.length)
      return { thin: cards.some((c) => c.thin), name: `${look} ${format} ${size}: ${cards.map((c) => `${c.rows.join(' / ')} ${Math.round(c.size)}`).join(' || ')}` }
    })))
  }, [LOOKS, SIZES, lines] as const)
  console.log(`      ${cards.length} pieces`)
  expect(cards.filter((c) => c.thin).map((c) => c.name)).toEqual([])
})

test('a book with a cover and no title ends on the cover alone, and "Untitled book" is in no file, in any look', async () => {
  const r = await page.evaluate((looks) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => ([['video', 'story'], ['carousel', 'feed'], ['carousel', 'story'], ['graphic', 'feed']] as const).flatMap(([format, size]) => (['line', 'seriesOrder', 'seriesLines'] as const).filter((k) => k === 'line' || format !== 'graphic').flatMap((kind) => [false, true].flatMap((noCover) => (['titleless', 'nameless'] as const).map((untitled) => {
      const ask = { look, format, size, text: 'w4', kind, noCover }
      const cards = lab.rows({ ...ask, untitled })
      const say = (c: (typeof cards)[number]) => [...c.small.map((t) => t.join(' ')), ...(c.foot?.rows ?? [])]
      return { kind, noCover, untitled, format, name: `${look} ${format} ${size} ${kind} ${noCover ? 'no cover' : 'cover'} ${untitled}`, all: cards.map(say), last: cards.at(-1)!, titled: lab.rows(ask).at(-1)!, safe: lab.safe(size) }
    })))))
  }, LOOKS)
  for (const { kind, noCover, untitled, format, name, all, last, titled, safe } of r) {
    expect(all.flat().join(' | '), name).not.toMatch(/untitled/i)
    if (kind !== 'line' || format === 'graphic') continue
    const pen = untitled === 'titleless' ? ['Charlotte Brontë'] : []
    expect(last.small.flat().filter((t) => !/, book 1$/.test(t)), name).toEqual(pen)
    if (noCover) continue
    const [cover] = last.covers as [{ x: number; y: number; w: number; h: number }]
    // It takes the room the title left, and stays inside the picture.
    expect(cover.h, name).toBeGreaterThanOrEqual(titled.covers[0]!.h)
    expect(cover.y, name).toBeGreaterThanOrEqual(safe.y)
    expect(cover.y + cover.h, name).toBeLessThanOrEqual(safe.y + safe.h)
  }
})

test('at least 40 px stay free between the words, with their line, and the title or the credit', async () => {
  test.setTimeout(400_000)
  let low = 999
  for (const look of LOOKS) {
    const r = await page.evaluate(([look, sizes]) => {
      const lab = (window as unknown as W).lab
      return sizes.flatMap(([format, size]) => (['upper', 'middle', 'lower'] as const).flatMap((place) => ([0, 1, 2] as const).flatMap((lettering) => [true, false].flatMap((long) => ['She put the lamp down between them so that he would have to look at it and not at her, and he looked at her anyway.', 'Stay.', 'If the sea wants me back, it can come and beg.'].map((say) => (
        // The last word is stressed, so every look has its line under the last row.
        { name: `${look} ${format} ${size} ${place} ${lettering} long ${long}: ${say}`, free: Math.min(...lab.under({ look, format, size, place, lettering, long, text: 'own', say, stress: [say.split(' ').length - 1] })) }))))))
    }, [look, SIZES] as const)
    for (const { name, free } of r) { low = Math.min(low, free); expect(free, name).toBeGreaterThanOrEqual(40) }
  }
  console.log(`      the least room under the words is ${low} px`)
})

test('a row does not end on a small word that belongs to the next one', async () => {
  // Two hard lines in every lettering, and the ten above in all but the largest.
  const cards = await page.evaluate(([looks, sizes, two]) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => sizes.flatMap(([format, size]) => ([0, 1, 2] as const).flatMap((lettering) => ['“Not in front of the dragon,” she hissed.', 'She put the lamp down between them so that he would have to look at it and not at her, and he looked at her anyway.', ...(lettering < 2 ? two : [])].flatMap((say) => lab.rows({ look, format, size, lettering, text: 'own', say }).filter((c) => c.rows.length).map((c) => ({ rows: c.rows, name: `${look} ${format} ${size} ${lettering}: ${c.rows.join(' / ')}` }))))))
  }, [LOOKS, SIZES, TWO] as const)
  for (const { rows, name } of cards) for (const r of rows.slice(0, -1)) expect(r, name).not.toMatch(/(?:^| |“)(?:a|an|the|of|at|to|in|on|for|with)$/i)
})

test('turning the credit off takes it away and changes nothing else, in every look, size and place', async () => {
  test.setTimeout(600_000)
  let n = 0
  for (const look of LOOKS) {
    const r = await page.evaluate(([look, sizes, lines]) => {
      const lab = (window as unknown as W).lab
      const bad: string[] = []
      let n = 0
      for (const [format, size] of sizes) for (const place of ['upper', 'middle', 'lower'] as const) for (const lettering of [1, 2] as const) for (const say of lines) {
        const a = { look, format, size, place, lettering, text: 'own', say } as const
        const name = `${look} ${format} ${size} ${place} ${lettering} ${say}`
        const [on, off] = [true, false].map((credit) => JSON.stringify([lab.inspect({ ...a, credit }).cards, lab.rows({ ...a, credit })]))
        n++
        if (on !== off) bad.push(`${name}: the words moved`)
        // Far Signal has a few faint points around the place the credit leaves.
        const d = lab.creditOnly(a)
        if (d.share > (look === 'signal' ? 0.001 : 0)) bad.push(`${name}: ${(d.share * 100).toFixed(2)}% of the picture, ${d.where}`)
      }
      return { n, bad }
    }, [look, SIZES, ['He kissed me like the oven timer was about to go off.', 'Bury the ring first.', 'I had already bought the bakery.', ...TWO.slice(0, 2), MODERN[1]!]] as const)
    n += r.n
    expect(r.bad.slice(0, 10)).toEqual([])
  }
  console.log(`      ${n} pieces compared with and without the credit`)
})

test('a post the app varies never leaves most of the picture empty on one side, and a place the author chose is kept', async () => {
  const r = await page.evaluate((looks) => {
    const lab = (window as unknown as W).lab
    const bad: string[] = []
    let [n, low, moved] = [0, 0, 0]
    for (const look of looks) for (const [format, size] of [['video', 'story'], ['carousel', 'feed'], ['carousel', 'story'], ['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide']] as const) for (const place of ['upper', 'middle', 'lower'] as const) for (const vary of [1, 2] as const)
      for (const say of ['“Stay,” he whispered.', 'Stay.', '“Come home before the tide does.”', 'I had been brave for nine years, and I was so tired of it.']) {
        const a = { look, format, size, place, text: 'own', say } as const
        const [mine, middle, chosen] = [lab.inspect({ ...a, vary }), lab.inspect({ ...a, place: 'middle' }), lab.inspect({ ...a, vary, placed: true })]
        const h = mine.frame.h
        const empty = (c: { top: number; bottom: number }) => Math.max(c.top, h - c.bottom) / h
        mine.cards.forEach((c, k) => {
          n++
          // Porch Light keeps its words above the roofs, so there the middle of the look is the measure.
          if (empty(c) > Math.max(0.54, empty(middle.cards[k]!) + 0.01)) bad.push(`${look} ${format} ${size} ${place} +${vary} ${say}: ${empty(c).toFixed(2)}`)
          if (Math.abs(c.top - middle.cards[k]!.top) > 4) moved++
          low = Math.max(low, empty(chosen.cards[k]!))
        })
      }
    return { n, bad, low, moved }
  }, [...LOOKS])
  console.log(`      ${r.n} cards measured, ${r.moved} of them moved from the middle`)
  expect(r.bad.slice(0, 20)).toEqual([])
  expect(r.moved).toBeGreaterThan(r.n / 10)
  expect(r.low).toBeGreaterThan(0.7)
})

test('a long title and pen name stay big enough to read on a phone', async () => {
  const r = await page.evaluate((looks) => looks.flatMap((look) => (['feed', 'square', 'story', 'wide'] as const).flatMap((size) => [true, false].map((long) => {
    const lab = (window as unknown as W).lab
    return { name: `${look} ${size} long ${long}`, shape: size, long, ...lab.rows({ look, format: 'graphic', size, text: 'w26', long, credit: true })[0]!.foot! }
  }))), [...LOOKS])
  for (const x of r) {
    // 1080 px across becomes about 390 on a phone, so 28 px is 10 there.
    expect(x.size, x.name).toBeGreaterThanOrEqual(x.shape === 'wide' ? 21 : 28)
    // The only place it may break is between the two.
    expect(x.rows.join(', '), x.name).toBe(x.long ? 'The Unlikely Courtship of Miss Penhaligon, Marguerite Featherstonehaugh' : 'Jane Eyre, Charlotte Brontë')
    expect(x.rows.length, x.name).toBeLessThanOrEqual(x.long ? 2 : 1)
  }
})

/** Titles as shops show them, pen names of two authors, and a web address without a space. */
const NAMES = [
  { title: 'The Duke’s Secret Bride: A Regency Enemies to Lovers Romance (Scandalous Dukes Book 3)', pen: 'Marisol Vane', series: 'Scandalous Dukes of the Northern Counties: The Complete Regency Collection', note: 'Out on the twenty-first of June, wherever you buy your books', where: 'www.marisolvane.com/books/the-dukes-secret-bride-a-regency-enemies-to-lovers-romance' },
  { title: 'Hollow', pen: 'Marguerite Featherstonehaugh-Cholmondeley and Bartholomew Abercrombie-Fitzgerald, writing as M. B. Fairweather', series: 'Hollow', note: 'Out now' },
  { title: 'What the Lighthouse Keeper’s Daughter Knew About the Winter of 1893 and Never Told Anybody, Not Even the Priest, Until the Night the Harbor Froze and the Ships Came Home Without Their Crews', pen: 'Marguerite Featherstonehaugh', series: 'The Drowned Coast' },
]

test('names of any length are drawn large enough to read, inside the picture, and never over each other or a cover', async () => {
  const cards = await page.evaluate(([looks, names]) => {
    const lab = (window as unknown as W).lab
    const kinds = [['graphic', 'feed'], ['graphic', 'square'], ['graphic', 'story'], ['graphic', 'wide'], ['video', 'story'], ['carousel', 'feed'], ['carousel', 'story']] as const
    return looks.flatMap((look) => names.flatMap((name, n) => kinds.flatMap(([format, size]) => (['line', 'seriesOrder', 'seriesLines'] as const).filter((k) => k === 'line' || format !== 'graphic').flatMap((kind) => [false, true].flatMap((noCover) =>
      lab.rows({ look, format, size, text: 'w4', kind, noCover, names: name, credit: true }).map((c, k) => ({ size, texts: c.texts, solid: c.covers, boards: c.boards, foot: !!c.foot, name: `${look} ${format} ${size} ${kind} names ${n} ${noCover ? 'no cover' : 'cover'} card ${k}` })))))))
  }, [LOOKS, NAMES] as const)
  const frame = { feed: [1080, 1350], square: [1080, 1080], story: [1080, 1920], wide: [1200, 628] } as const
  const over = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1
  const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
  const bad: string[] = []
  let least = Infinity
  for (const c of cards) {
    const [w, h] = frame[c.size]
    c.texts.forEach((t, k) => {
      const board = c.boards.some((b) => inside(t.r, b))
      if (!board) least = Math.min(least, c.size === 'wide' ? Infinity : t.size)
      // The boards of a series picture are a third of it wide, and a title of 190 letters still has to fit on one.
      if (t.size < (board ? 16 : c.size === 'wide' ? 21 : c.foot ? 28 : 26)) bad.push(`${c.name}: ${t.size} px for ${t.says}`)
      if (!inside(t.r, { x: 0, y: 0, w, h })) bad.push(`${c.name}: outside, ${t.says}`)
      if (c.solid.some((r) => over(t.r, r)) || c.texts.slice(0, k).some((o) => over(t.r, o.r)) || (!board && c.boards.some((b) => over(t.r, b)))) bad.push(`${c.name}: covered, ${t.says}`)
    })
  }
  console.log(`      ${cards.length} cards with long names, the smallest letters are ${least} px`)
  expect(bad.slice(0, 20), `${bad.length} faults`).toEqual([])
})

test('the three versions of a look differ at a glance, with and without a cover color', async () => {
  const r = await page.evaluate((looks) => {
    const lab = (window as unknown as W).lab
    return looks.flatMap((look) => [undefined, null, '#b8323f', '#1f6f78', '#808080'].flatMap((accent) => ([[0, 1], [0, 2], [1, 2]] as const).map(([a, b]) => {
      const ask = { look, text: 'w26', format: 'graphic', size: 'feed', accent } as Ask
      return { name: `${look} ${accent} ${a} ${b}`, far: lab.apart({ ...ask, ground: a }, { ...ask, ground: b }), same: lab.apart({ ...ask, ground: a }, { ...ask, ground: a }) }
    })))
  }, [...LOOKS])
  console.log(`      closest: ${[...r].sort((a, b) => a.far - b.far).slice(0, 4).map((x) => `${x.name} ${x.far.toFixed(0)}`).join(', ')} of 255`)
  for (const x of r) { expect(x.same).toBe(0); expect(x.far, x.name).toBeGreaterThan(14) }
})

test('the same piece draws the same picture every time', async () => {
  // Porch Light once drew lots inside a sort, and one picture in nine lit other windows.
  for (const look of LOOKS) {
    const n = await page.evaluate(async (look) => {
      const pics = new Set<string>()
      for (let k = 0; k < (look === 'porch' ? 200 : 20); k++) pics.add(await (window as unknown as W).lab.snap({ look, text: 'w26', format: 'graphic', size: 'feed', ground: 1 }, 0, 135))
      return pics.size
    }, look)
    expect(n, look).toBe(1)
  }
})

test('the very first frame already shows words', async () => {
  for (const look of LOOKS) {
    const r = await page.evaluate((l) => (window as unknown as W).lab.letters({ look: l, text: 'w26' }, 0), look)
    expect(r.count, look).toBeGreaterThan(400)
  }
})

test('no video flashes', async () => {
  for (const look of LOOKS) {
    const n = await page.evaluate((l) => (window as unknown as W).lab.flash({ look: l, text: 'w26' }), look)
    expect(n, look).toBeLessThanOrEqual(3)
  }
})

test('a carousel of six takes under 3 seconds, and memory stays flat over 12 videos', async () => {
  test.setTimeout(400_000)
  const slides = await page.evaluate(async () => { const t = performance.now(); const n = await (window as unknown as W).lab.slides(); return { n, ms: performance.now() - t } })
  console.log(`      ${slides.n} slides in ${(slides.ms / 1000).toFixed(1)} s`)
  expect(slides.n).toBe(6)
  expect(slides.ms).toBeLessThan(3000)
  const cdp = await page.context().newCDPSession(page)
  const used = async () => { await cdp.send('HeapProfiler.collectGarbage'); const u = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number; backingStorageSize?: number }; return (u.usedSize + (u.backingStorageSize ?? 0)) / 1e6 }
  const seen: number[] = []
  for (let n = 0; n < 12; n++) {
    await page.evaluate(async (l) => { await (window as unknown as W).lab.film({ look: l, text: 'w4' }) }, LOOKS[n % LOOKS.length]!)
    seen.push(await used())
  }
  console.log(`      page memory after each of 12 videos: ${seen.map((v) => v.toFixed(0)).join(' ')} MB`)
  expect(seen[11]! - seen[1]!).toBeLessThan(30)
})

test('one letter that is not the book\'s stops every kind of file, and the right words let it through', async () => {
  for (const ask of [{ look: 'marked', text: 'w4', format: 'video' }, { look: 'burn', text: 'w26', format: 'carousel' }, { look: 'thorn', text: 'w4', format: 'graphic', size: 'feed' }, { look: 'cold', text: 'w4', format: 'graphic', size: 'feed', kind: 'scene' }] as const) {
    const [wrong, right] = await page.evaluate(async (a) => {
      const lab = (window as unknown as W).lab
      return [await lab.wrongLetter(a), (await lab.film(a)).type] as const
    }, ask)
    expect(wrong, ask.format).toEqual({ files: 0, says: 'The words on screen don’t match your book, so nothing was saved. Remove this line and mark it again.' })
    expect(right, ask.format).toBe(ask.format === 'video' ? 'video/mp4' : 'image/png')
  }
})

test('the finished file matches the preview at five moments, in every look', async () => {
  test.setTimeout(400_000)
  for (const look of LOOKS) {
    const far = await page.evaluate((l) => (window as unknown as W).lab.compare({ look: l, text: 'w4' }), look)
    console.log(`      ${look}: average difference ${far.map((n) => n.toFixed(1)).join(' ')} of 255`)
    for (const n of far) expect(n, look).toBeLessThan(5)
  }
  const f = await page.evaluate(async () => { const { data: _d, words: _w, ...rest } = await (window as unknown as W).lab.film({ look: 'thorn', text: 'w26' }); return rest })
  console.log(`      ${(f.total / 1000).toFixed(1)} s video made in ${(f.ms / 1000).toFixed(1)} s: ${JSON.stringify(f.seen)}`)
  expect(f.seen).toMatchObject({ width: 1080, height: 1920, audio: false })
  expect(f.seen!.frames / f.seen!.seconds).toBeCloseTo(30, 0)
  expect(f.ms).toBeLessThan(30_000)
})
