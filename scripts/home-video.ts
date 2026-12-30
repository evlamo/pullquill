/** Makes the front page's video and pictures with the app's own code, from the public domain sample. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import type { Ask, Lab } from '../lab/lab.ts'

const server = await createServer({ server: { port: 4355, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
  await page.goto('http://localhost:4355/lab/index.html')
  await page.waitForFunction(() => document.title === 'ready')
  await page.evaluate(() => (window as unknown as { lab: Lab }).lab.ready())
  mkdirSync('public/home', { recursive: true })
  const save = (name: string, data: string) => { writeFileSync(`public/home/${name}`, Buffer.from(data, 'base64')); console.log(name, Math.round((data.length * 0.75) / 1024), 'KB') }

  const film = await page.evaluate((a) => (window as unknown as { lab: Lab }).lab.film(a, true), { look: 'marked', text: 'w26' } satisfies Ask)
  console.log('film', film.type, film.seen, `made in ${Math.round(film.ms)} ms`)
  save('film.mp4', film.data)
  const words = film.words.reduce<{ text: string; at: number }[]>((out, w) => { if (w.joined && out.length) out.at(-1)!.text += w.text; else out.push({ text: w.text, at: w.at }); return out }, [])
  // The sentence printed just before the line, so the page beside the film reads as it does in the book.
  const before = /“Jane, be still[^”]*”/.exec(readFileSync('src/samples/jane-eyre-23.txt', 'utf8').replace(/\s+/g, ' '))![0]
  writeFileSync('src/ui/home-film.json', JSON.stringify({ total: film.total, before, words }) + '\n')

  const snap = (a: Ask, card: number, width: number, bookId?: string) => page.evaluate(([x, c, w, b]) => (window as unknown as { lab: Lab }).lab.snap(x, c, w, b), [a, card, width, bookId] as const)
  save('film.jpg', await snap({ look: 'marked', text: 'w26' }, 0, 720))
  for (const look of ['marked', 'meet', 'burn', 'thorn', 'cold', 'porch', 'signal'] as const) save(`look-${look}.jpg`, await snap({ look, text: 'sample-j1' }, 0, 540))
  save('series-jane.jpg', await snap({ look: 'burn', text: 'sample-j1' }, 1, 540))
  save('series-heights.jpg', await snap({ look: 'burn', text: 'sample-h1' }, 0, 540, 'sample-heights'))
  save('series-shelf.jpg', await snap({ look: 'burn', text: 'sample-j1', kind: 'seriesOrder' }, -1, 540))

  // A whole set, filled by the app from five lines.
  const lines = [
    '“I am no bird; and no net ensnares me; I am a free human being with an independent will, which I now exert to leave you.”',
    'Do you think, because I am poor, obscure, plain, and little, I am soulless and heartless?',
    '“I ask you to pass through life at my side—to be my second self, and best earthly companion.”',
    'it is my spirit that addresses your spirit',
    'I grieve to leave Thornfield: I love Thornfield',
  ]
  const set = await page.evaluate((l) => (window as unknown as { lab: Lab }).lab.set('thorn', l, 480), lines)
  set.forEach((p, n) => save(`set-${n + 1}.jpg`, p.data))
  writeFileSync('src/ui/home-set.json', JSON.stringify(set.map(({ format, w }) => ({ format, w }))) + '\n')

  // The picture other sites show beside a link: the front page itself, once its film is there.
  await page.setViewportSize({ width: 1200, height: 630 })
  await page.goto('http://localhost:4355/')
  await page.locator('.hero-stage video').evaluate(async (v: HTMLVideoElement) => { v.pause(); v.currentTime = v.duration * 0.6; await new Promise((ok) => { v.onseeked = ok }) })
  // The sample passage would be cut off at the foot of a picture this wide.
  await page.addStyleTag({ content: '.hero-text { display: none !important }' })
  await page.screenshot({ path: 'public/home/share.jpg', type: 'jpeg', quality: 86 })

  // App icons, from the drawing in public/icon.svg.
  const svg = readFileSync('public/icon.svg', 'utf8')
  for (const size of [180, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
    await page.screenshot({ path: `public/icon-${size}.png` })
  }
} finally {
  await browser.close()
  await server.close()
}
