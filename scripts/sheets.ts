/**
 * Makes contact sheets of the looks in shots/. Usage: node scripts/sheets.ts [look ...]
 * Runs its own server on port 4355 and stops it.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import type { Ask, Lab } from '../lab/lab.ts'

const only = process.argv.slice(2)
mkdirSync('shots', { recursive: true })
const server = await createServer({ configFile: 'vite.config.ts', server: { port: 4355, strictPort: true, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  page.on('pageerror', (e) => console.log('page error', e.message))
  await page.goto('http://localhost:4355/lab/')
  await page.waitForFunction(() => document.title === 'ready')
  await page.evaluate(() => (window as unknown as { lab: Lab }).lab.ready())
  const shot = async (name: string, asks: Ask[], moments: number[], width?: number, stills?: boolean, grounds?: number[]) => {
    await page.evaluate(([a, m, w, s, g]) => (window as unknown as { lab: Lab }).lab.sheet(a, m, w, s, g), [asks, moments, width, stills, grounds] as [Ask[], number[], number | undefined, boolean | undefined, number[] | undefined])
    await page.screenshot({ path: `shots/${name}.png`, fullPage: true })
  }
  const looks = (await page.evaluate(() => (window as unknown as { lab: Lab }).lab.looks)).filter((l) => !only.length || only.includes(l))
  // The backgrounds side by side, as neighboring posts would show them: the look's own color, then two cover colors.
  if (!only.length) for (const [name, accent] of [['own', null], ['red', '#b8323f'], ['teal', '#16525c']] as const) await shot(`grounds-${name}`, looks.map((look) => ({ look, text: 'w4', format: 'graphic', size: 'feed', credit: true, accent })), [], 200, true, [0, 1, 2])
  for (const look of looks) {
    await shot(`${look}-video`, [{ look, text: 'w4' }, { look, text: 'w26', credit: true }, { look, text: 'w70' }], [0, 0.12, 0.3, 0.55, 0.78, 0.999])
    await shot(`${look}-stills`, [
      { look, text: 'w26', format: 'carousel', size: 'feed' },
      { look, text: 'w4', format: 'carousel', size: 'feed', credit: true },
    ], [], 240, true)
    await shot(`${look}-graphics`, [
      { look, text: 'w4', format: 'graphic', size: 'square' }, { look, text: 'w26', format: 'graphic', size: 'feed', credit: true },
      { look, text: 'w70', format: 'graphic', size: 'wide' }, { look, text: 'w70', format: 'graphic', size: 'square' },
    ], [], 420, true)
    // A long title and pen name, with and without a cover.
    await shot(`${look}-names`, (['feed', 'square', 'wide', 'story'] as const).map((size) => ({ look, text: 'w26', format: 'graphic', size, credit: true, long: true })), [], 420, true)
    await shot(`${look}-end`, [{ look, text: 'w4', format: 'carousel', size: 'feed', credit: true, long: true, noCover: true }, { look, text: 'w4', format: 'carousel', size: 'feed', credit: true, long: true }, { look, text: 'w4', format: 'carousel', size: 'story', credit: true, long: true, noCover: true }, { look, text: 'w4', format: 'video', kind: 'seriesOrder', credit: false }], [], 240, true)
    // One word, one very long word, a full carousel, and the other book of the series beside this one.
    await shot(`${look}-more`, [
      { look, text: 'w1', format: 'carousel', size: 'feed', credit: true }, { look, text: 'hard', format: 'carousel', size: 'feed' },
      { look, text: 'w70', format: 'carousel', size: 'feed', credit: true }, { look, text: 'sample-j1', format: 'carousel', size: 'feed' }, { look, text: 'sample-h1', format: 'carousel', size: 'feed', second: true },
    ], [], 200, true)
  }
} finally {
  await browser.close()
  await server.close()
}
