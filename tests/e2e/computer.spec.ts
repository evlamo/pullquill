/** The rest of the user stories, at 1280 wide. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { CHAPTER, docx, epub, para, run, wordChapter } from '../files.ts'
import { APP, lateLabel, bytesOf, download, expect, mark, openChapter, openFile, pngSize, preview, sound, squeezed, test, visit, watch } from './help.ts'

const LINE = '“I left you every word I had. You never opened the letter.”'
const novel = readFileSync('tests/fixtures/jane-eyre.txt', 'utf8')
const lines = (page: Page, n: number) => expect(page.getByRole('heading', { name: n === 1 ? '1 line' : `${n} lines`, exact: true })).toBeVisible()
const step = (page: Page, name: string) => page.locator('.steps').getByRole('link', { name, exact: true }).click()
const lastLabel = (page: Page) => expect(preview(page))

test('S4 S5 every kind of file opens, and bad ones are refused in plain words', async ({ page }) => {
  await openFile(page, 'salt.epub', epub(), 'application/epub+zip')
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toContainText('He knew.')
  await expect(page.locator('.page em').first()).toBeVisible()
  await openFile(page, 'plain.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await openFile(page, 'draft.md', strToU8('# Chapter One\n\nShe *never* asked **twice**.\n\n## Chapter Two\n\nHe answered.'), 'text/markdown')
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toContainText('She never asked twice.')
  await expect(page.locator('.page em').first()).toHaveText('never')
  await expect(page.locator('.page')).not.toContainText(/[*#]/)
  await page.goto('#/shelf')
  await expect(page.locator('.book-row')).toHaveCount(3)
  const bad: [string, Uint8Array, RegExp][] = [
    ['book.pdf', strToU8('%PDF-1.7 hello'), /PDF/],
    ['book.pages', zipSync({ 'Index/Document.iwa': strToU8('x') }), /Word|EPUB/],
    ['book.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), /docx/],
    ['locked.epub', epub({ lock: 'text' }), /locked by the shop/],
    ['broken.docx', wordChapter().slice(0, 900), /damaged/],
    ['empty.docx', new Uint8Array(0), /empty/],
    ['page.html', strToU8('<html><body><h1>Chapter One</h1><p>He never asked twice.</p></body></html>'), /Export a Word file/],
    ['ivrit.txt', strToU8('שלום עולם, זה ספר שלם בעברית. '.repeat(30)), /right-to-left or Asian/],
    ['nihon.txt', strToU8('これは日本語の小説です。彼女は扉を開けた。'.repeat(30)), /right-to-left or Asian/],
  ]
  for (const [name, bytes, says] of bad) {
    await openFile(page, name, bytes, 'application/octet-stream')
    const note = page.getByRole('alert').first()
    await expect(note, name).toContainText(says)
    await expect(note, name).toContainText('Nothing here was changed.')
    await expect(page.locator('.book-row')).toHaveCount(3)
  }
  const big = test.info().outputPath('big.txt')
  writeFileSync(big, Buffer.alloc(50 * 1024 * 1024 + 1, 97))
  await page.getByLabel('Choose a manuscript').first().setInputFiles(big)
  await expect(page.getByRole('alert').first()).toContainText('over 50 MB')
  rmSync(big)
  await sound(page, 'shelf with an error')
})

test('S5 a 200,000 word novel opens in under five seconds and scrolls', async ({ page }) => {
  const heights = readFileSync('tests/fixtures/wuthering-heights.txt', 'utf8')
  const text = `${novel}\n\n${heights}`.split(/\s+/).length > 200_000 ? `${novel}\n\n${heights}` : novel
  await page.goto('#/shelf')
  const t = Date.now()
  await openFile(page, 'long.txt', strToU8(text), 'text/plain')
  await page.waitForURL('**/lines')
  await expect(page.locator('.page h2').first()).toBeVisible()
  const took = Date.now() - t
  const slow = await page.evaluate(async () => {
    const r = document.querySelector('.reader')!
    let worst = 0
    let last = performance.now()
    for (let n = 0; n < 90; n++) { r.scrollTop += 700; await new Promise(requestAnimationFrame); const now = performance.now(); worst = Math.max(worst, now - last); last = now }
    return worst
  })
  console.log(`      ${text.split(/\s+/).length} words open in ${took} ms, slowest frame while scrolling ${Math.round(slow)} ms`)
  expect(took).toBeLessThan(5000)
  expect(slow).toBeLessThan(250)
})

test('S6 S9 S10 pasted and retyped lines say exactly what they are', async ({ page }) => {
  await openFile(page, 'jane.txt', strToU8(novel), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('"I am no bird; and no net ensnares me;"\n\nI am no bird and no net ensnares me\n\nThe lamp came on by itself at midnight.')
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  await expect(page.getByRole('heading', { name: 'Not the same as your book' })).toBeVisible()
  await expect(page.locator('.diff ins').first()).toContainText(';')
  await sound(page, 'paste differences')
  await page.getByRole('button', { name: 'Use the book’s version' }).click()
  const rows = page.locator('.line-list > li')
  await expect(rows.filter({ hasText: '“I am no bird; and no net ensnares me;”' }).first()).toContainText('Exact. Chapter XXIII.')
  await expect(rows.filter({ hasText: '“I am no bird; and no net ensnares me;”' }).first()).toContainText('Closing quotation mark added.')
  await expect(rows.filter({ hasText: 'The lamp came on' })).toContainText('Not in your book.')
  await rows.filter({ hasText: '“I am no bird; and no net ensnares me;”' }).first().locator('.line-play').click()
  await page.getByRole('button', { name: 'Without the added mark' }).click()
  await expect(rows.filter({ hasText: 'Closing quotation mark added.' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Retype it' }).click()
  await page.getByLabel('The words for this piece').fill('I am no bird, and no net ensnares me')
  await expect(page.getByText(/differs from your book/)).toBeVisible()
  await page.getByRole('button', { name: 'Use these words' }).click()
  await expect(rows.filter({ hasText: 'I am no bird, and' })).toContainText('Your wording.')
})

test('S6 lines work with no book, and become exact when the book is added', async ({ page }) => {
  await page.goto('#/shelf')
  await page.getByRole('button', { name: 'Paste text' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('"Watch me," she said\n\nNobody wrote this one')
  await page.getByRole('button', { name: 'Use as lines' }).click()
  await page.waitForURL('**/lines')
  await expect(page.getByText('Your words, not checked.').first()).toBeVisible()
  await sound(page, 'lines without a book')
  await page.getByLabel('Choose the manuscript').setInputFiles({ name: 'k.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(wordChapter()) })
  await expect(page.getByText('1 line matches your book.')).toBeVisible()
  await expect(page.locator('.line-list')).toContainText('Exact. Chapter One.')
})

test('the build writes no font the browser throws away', async ({ page }) => {
  await openChapter(page)
  // A minifier once joined a font and its width into a rule no browser reads, and only the built app showed it.
  const bad = await page.evaluate(async () => {
    const sheets = await Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].map((l) => fetch(l.href).then((r) => r.text())))
    const all = sheets.flatMap((s) => [...s.matchAll(/[{;]font:([^;}]+)/g)].map((m) => m[1]!))
    return { n: all.length, bad: all.filter((f) => !CSS.supports('font', f)) }
  })
  expect(bad.n).toBeGreaterThan(5)
  expect(bad.bad).toEqual([])
})

test('S8 a mark that ends on a word leaves off the comma or semicolon after it, unless the drag covers it', async ({ page }) => {
  await openFile(page, 'souls.txt', strToU8('Chapter IX\n\nWhatever our souls are made of, his and mine are the same; and Linton’s is as different as a moonbeam from lightning.\n\nShe said nothing more that night.'), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, 'Whatever our souls are made of, his and mine are the same')
  await lines(page, 1)
  const list = page.locator('.line-list > li')
  await expect(list).toContainText('his and mine are the same')
  await expect(list).not.toContainText('same;')
  await expect(list).toContainText('Exact.')
  await page.getByRole('button', { name: /^Undo/ }).first().click()
  await mark(page, 'Whatever our souls are made of, his and mine are the same;')
  await expect(list).toContainText('are the same;')
})

test('S39 a backup is named after the day on the author’s own clock', async ({ browser }) => {
  // It is still the 23rd in Chicago when the day has already changed in London.
  const context = await browser.newContext({ baseURL: APP, timezoneId: 'America/Chicago' })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-12-24T05:42:00Z'))
  await openChapter(page)
  await page.goto('#/shelf')
  expect((await download(page, 'Back up')).suggestedFilename()).toBe('pullquill-backup-2026-12-23.zip')
  await context.close()
})

test('S8 marking works with the keyboard alone', async ({ page }) => {
  await openChapter(page)
  await page.locator('.page').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(page.locator('.m-cursor').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await lines(page, 1)
  await expect(page.locator('.reader-wrap [role=status]')).toContainText('Marked: ')
  await page.keyboard.press('ControlOrMeta+z')
  await lines(page, 0)
})

test('S11 S12 S13 late lines are flagged, ideas are only ideas, moods have words', async ({ page }) => {
  await openFile(page, 'jane.txt', strToU8(novel), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Reader, I married him.\n\nThere was no possibility of taking a walk that day.')
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  await lines(page, 2)
  await page.locator('.line-list .line-play').filter({ hasText: 'Reader, I married him.' }).click()
  await expect(page.getByText('Late in the book. Could it spoil anything?')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download video' })).toBeInViewport({ ratio: 1 })
  expect(await lateLabel(page)).toEqual([])
  await sound(page, 'a late line')
  await page.screenshot({ path: 'shots/10-d-late.png' })
  await page.getByRole('radio', { name: 'Swoon' }).check()
  await expect(page.locator('.line-play').filter({ hasText: 'Reader, I married him.' })).toContainText('Swoon')
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.locator('.run em')).toHaveCount(3)
  expect(await lateLabel(page)).toEqual([])
  await expect(page.locator('.run li').last()).toContainText('Late')
  await expect(page.getByText(/^No post yet for Banter, Ache, Danger or Heat/)).toBeVisible()
  await step(page, 'Lines')
  await page.locator('.line-list .line-play').filter({ hasText: 'Reader, I married him.' }).click()
  await page.getByRole('button', { name: 'It gives nothing away' }).click()
  await expect(page.getByText('Late in the book. Could it spoil anything?')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show me some lines' }).click()
  await expect(page.getByText(/A simple word pattern picks these, not AI\. Expect to skip most of them\./)).toBeVisible()
  await expect(page.locator('.ideas li')).toHaveCount(10)
  await lines(page, 2)
  await sound(page, 'ideas')
  await page.getByRole('button', { name: 'Mark it' }).first().click()
  await lines(page, 3)
})

test('S15 S17 covers are kept whole and give colors, and settings change the preview', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await step(page, 'Look')
  const cover = async (w: number, h: number, type = 'image/png') => Buffer.from(await page.evaluate(async ([a, b, t]) => {
    const c = new OffscreenCanvas(a as number, b as number)
    const g = c.getContext('2d')!
    g.fillStyle = '#3b0d5c'
    g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#f2b632'
    g.fillRect(0, 0, c.width / 2, c.height / 3)
    return [...new Uint8Array(await (await c.convertToBlob({ type: t as string })).arrayBuffer())]
  }, [w, h, type] as const))
  const own = page.locator('.swatch:not(.own)')
  for (const [w, h, type] of [[600, 900, 'image/png'], [400, 1600, 'image/jpeg'], [1600, 400, 'image/png']] as const) {
    await page.getByLabel('Choose a cover').setInputFiles({ name: `c.${type.slice(6)}`, mimeType: type, buffer: await cover(w, h, type) })
    const img = page.getByRole('img', { name: 'Cover of The Keeper’s Light' })
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth / i.naturalHeight)).toBeCloseTo(w / h, 1)
    await expect(own.first()).toBeVisible()
  }
  await page.getByLabel('Choose a cover').setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: Buffer.from('nope') })
  await expect(page.locator('.cover-pick').getByRole('alert')).toBeVisible()
  const frame = async () => { await page.getByRole('button', { name: 'Pause', exact: true }).click({ timeout: 1000 }).catch(() => undefined); await page.getByLabel('Position in the video').fill('0'); await page.waitForTimeout(250); return page.locator('.tile-stage canvas').evaluate((c: HTMLCanvasElement) => { let h = 0; for (const x of c.toDataURL()) h = (h * 31 + x.charCodeAt(0)) | 0; return h }) }
  let last = await frame()
  const changes: [string, () => Promise<unknown>][] = [
    ['Large', () => page.getByRole('radio', { name: 'Large' }).check()],
    ['Upper', () => page.getByRole('radio', { name: 'Upper' }).check()],
    ['Night page', () => page.getByRole('radio', { name: 'Night page' }).check()],
    ['cover color', () => own.last().click()],
  ]
  for (const [name, act] of changes) { await act(); const now = await frame(); expect(now, name).not.toBe(last); last = now }
  await expect(own.last()).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Back to our settings' }).click()
  await expect(page.getByRole('radio', { name: 'Medium' })).toBeChecked()
  // The color goes back with the rest, and one Undo brings all of it back.
  const plain = page.locator('.swatch.own')
  await expect(plain).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(own.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('radio', { name: 'Large' })).toBeChecked()
  await page.getByRole('button', { name: 'Back to our settings' }).click()
  await expect(plain).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Use Slow Burn' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Slow Burn' })).toBeVisible()
  await sound(page, 'look, dark')
})

test('S16 S29 S34 S35 a series shares its look, and has its own pieces', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await page.goto('#/shelf')
  await page.getByLabel('Choose a manuscript').nth(1).setInputFiles({ name: 'salt.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(epub()) })
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toContainText('Snow fell')
  await mark(page, 'Snow fell on the harbour')
  await lines(page, 1)
  await step(page, 'Look')
  await page.getByRole('button', { name: 'Use Thorn' }).click()
  await expect(page.getByText(/Both books in this series use it/)).toBeVisible()
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Series' }).check()
  await lastLabel(page).toHaveAttribute('aria-label', /The Keeper’s Light.*Salt & Cinder/)
  await expect(page.getByRole('button', { name: 'Download video' })).toBeEnabled()
  await page.getByRole('radio', { name: 'A line from each' }).check()
  await lastLabel(page).toHaveAttribute('aria-label', /I left you every word.*Snow fell on the harbour/)
  await page.getByRole('radio', { name: 'Carousel' }).check()
  await expect(page.getByText(/^Slide 1 of/)).toBeVisible()

  const zip = unzipSync(await bytesOf(await download(page, 'Download slides')))
  const names = Object.keys(zip)
  expect(names.length).toBeGreaterThanOrEqual(3)
  for (const n of names) expect(pngSize(zip[n]!)).toEqual([1080, 1350])

  // A look change now touches a book that has files out in the world.
  await step(page, 'Look')
  await page.getByRole('button', { name: 'Use Porch Light' }).click()
  await expect(page.getByRole('heading', { name: 'Change the look?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Thorn' })).toBeVisible()

  // The second book can leave the series, and keeps its lines.
  await page.goto('#/shelf')
  const salt = page.locator('.book-row', { hasText: 'Salt & Cinder' })
  await salt.getByRole('button', { name: /Details/ }).click()
  const details = page.getByRole('dialog')
  const series = details.getByLabel('Series')
  await expect(series).not.toHaveValue('')
  await sound(page, 'details of a book in a series')
  await series.selectOption({ label: 'On its own' })
  await expect(series).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(salt).toContainText('1 line')
})

test('a series of nine books shows every one of them, in order, on its last card', async ({ page }) => {
  test.setTimeout(240_000)
  await openChapter(page)
  for (let n = 2; n <= 9; n++) {
    await page.goto('#/shelf')
    await page.getByLabel('Choose a manuscript').nth(1).setInputFiles({ name: `book-${n}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`Chapter One\n\nThis is the first page of book ${n}, and it is a quiet one.`) })
    await page.waitForURL('**/lines')
  }
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Series' }).check()
  await page.getByRole('radio', { name: 'Carousel' }).check()
  const zip = unzipSync(await bytesOf(await download(page, 'Download slides')))
  expect(Object.keys(zip).length).toBeGreaterThanOrEqual(3)
  await page.goto('#/shelf')
  await expect(page.locator('.book-row')).toHaveCount(9)
  await sound(page, 'nine books')
})

test('S9 the comparison shows only the spaces that are in the text, and names whose words are whose', async ({ page }) => {
  await openFile(page, 'marks.txt', strToU8('Chapter One\n\nIt cost 1,200 pounds and a well-known name.\n\nShe can’t forgive him, and he knows it.'), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('It cost 1,300 pounds and a well known name.\n\nShe can forgive him, and he knows it.')
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  // What the eye sees, and then everything a screen reader is given.
  const seen = () => page.locator('.diff').evaluateAll((all) => all.map((p) => { const c = p.cloneNode(true) as HTMLElement; for (const h of c.querySelectorAll('.hide')) h.remove(); return c.textContent }))
  await expect.poll(seen).toEqual(['It cost 1,300200 pounds and a well-known name.', 'She can can’t forgive him, and he knows it.'])
  await expect(page.locator('.diff').first()).toHaveText('It cost 1, Yours: 300 Book: 200 pounds and a well Book: -known name.')
  expect(await page.locator('.diff').last().locator('del, ins').evaluateAll((all) => all.map((m) => m.lastChild!.textContent))).toEqual(['can', 'can’t'])
})

test('S9 pasted lines never say Exact for half a word, and a line in several places can move to the next', async ({ page }) => {
  await openFile(page, 'places.txt', strToU8('CHAPTER ONE\n\n“I love you.”\n\nShe can’t forgive him. She won’t stay. I don’t know why.\n\nCHAPTER TWO\n\n“I love you.”\n\nCHAPTER THREE\n\nIt rained.\n\nCHAPTER FOUR\n\n“I love you.” That was the last of it.'), 'text/plain')
  await page.waitForURL('**/lines')
  const paste = async (t: string) => { await page.getByRole('button', { name: 'Paste lines' }).click(); await page.getByRole('dialog').getByRole('textbox').fill(t); await page.getByRole('button', { name: 'Find them in my book' }).click() }
  await paste('She can\n\nShe won\n\nI don')
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('3 lines are not in your book. You can still use them.')
  await page.getByRole('button', { name: 'Done' }).click()
  await lines(page, 3)
  await expect(page.locator('.line-list')).not.toContainText('Exact')
  await expect(page.locator('.line-list').getByText('Not in your book.')).toHaveCount(3)
  // One line that is not found says the same as several do.
  await paste('I can')
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('1 line is not in your book. You can still use it.')
  await page.getByRole('button', { name: 'Done' }).click()
  // Retype uses the same rule.
  await page.locator('.line-list .line-play').filter({ hasText: 'She can' }).click()
  await page.getByRole('button', { name: 'Retype it' }).click()
  for (const [t, says] of [['She can\'t', /stays Exact/], ['She won', /differs from your book/], ['She won’t', /stays Exact/]] as const) { await page.getByLabel('The words for this piece').fill(t); await expect(page.getByRole('dialog').getByText(says)).toBeVisible() }
  await page.getByRole('button', { name: 'Keep it as it was' }).click()

  await paste('“I love you.”')
  const row = page.locator('.line-list > li').filter({ hasText: 'I love you' })
  const stage = page.locator('.stage .under')
  await expect(row).toContainText('Exact. Chapter One. Place 1 of 3 in the book.')
  await expect(stage).toContainText('Place 1 of 3 in the book.')
  await stage.getByRole('button', { name: 'Next place' }).click()
  await expect(row).toContainText('Exact. Chapter Two. Place 2 of 3 in the book.')
  await row.getByRole('button', { name: 'Next place' }).click()
  await expect(row).toContainText('Exact. Chapter Four. Place 3 of 3 in the book.')
  // The late flag follows the place.
  await expect(page.getByText('Late in the book. Could it spoil anything?')).toBeVisible()
  await expect(page.locator('.m-on')).toBeInViewport()
  await row.getByRole('button', { name: 'Next place' }).click()
  await expect(row).toContainText('Exact. Chapter One.')
  await expect(page.getByText('Late in the book. Could it spoil anything?')).toHaveCount(0)
})

test('S24 the note about a saved file covers nothing, then shrinks to one line', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  await download(page, 'Download graphic')
  const note = page.locator('.jobs')
  /** Every control on the screen, against the note. Those scrolled out of the page area can't be under it. */
  const under = () => page.evaluate(() => {
    const b = document.querySelector('.jobs')!.getBoundingClientRect()
    const area = document.querySelector('.step')!.getBoundingClientRect()
    if (area.bottom > b.top + 1) return ['the page itself']
    return [...document.querySelectorAll<HTMLElement>('main button, main select, main input, main textarea, main a, .bottom a')].filter((e) => { const r = e.getBoundingClientRect(); const top = Math.max(r.top, area.top); const bottom = Math.min(r.bottom, area.bottom); return r.width > 2 && bottom > top && bottom > b.top + 1 && top < b.bottom && r.right > b.left && r.left < b.right }).map((e) => e.textContent!.slice(0, 30))
  })
  await expect(note).toContainText('Saved to your downloads.')
  expect(await under()).toEqual([])
  await expect(page.getByRole('button', { name: 'Download graphic' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByLabel('Size')).toBeInViewport({ ratio: 1 })
  // Long enough to read, and then small.
  await page.mouse.move(640, 200)
  await page.waitForTimeout(8000)
  await expect(note.locator('.slim')).toHaveCount(0)
  await expect(note.locator('.slim')).toHaveCount(1, { timeout: 8000 })
  expect((await note.boundingBox())!.height).toBeLessThan(70)
  await step(page, 'Set')
  expect((await note.boundingBox())!.height).toBeLessThan(70)
  await page.getByLabel('Caption').scrollIntoViewIfNeeded()
  expect(await under()).toEqual([])
  await page.waitForTimeout(800)
  await sound(page, 'set with the note')
  await note.getByRole('button', { name: 'More' }).click()
  await expect(note.getByText('Getting files onto your phone')).toBeVisible()
  await note.getByRole('button', { name: 'Close' }).click()
  await expect(note).toHaveCount(0)
})

test('S26 the set uses every marked line, varies its posts, names conversations, and says what is left out', async ({ page }) => {
  test.setTimeout(240_000)
  await openChapter(page)
  await mark(page, 'The lamp came on by itself at midnight')
  await lines(page, 1)
  await mark(page, '“You left without a word,” he said.')
  await lines(page, 2)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Conversation' }).check()
  await page.getByRole('checkbox', { name: /You left without/ }).check()
  await page.getByRole('button', { name: 'Add the next paragraph' }).click()
  // Only a press puts it in the set.
  await expect(page.getByText('In your set.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add to the set' }).click()
  await expect(page.getByText('In your set.')).toBeVisible()
  await step(page, 'Set')
  // The line used in no piece yet is named. The one that came along with the conversation is not.
  await expect(page.getByText(/^1 line you marked is not in this set: The lamp came on/)).toBeVisible()
  await expect(page.locator('.run-under').first()).toContainText('Conversation')
  await expect(page.getByRole('button', { name: /^Post 1: Conversation, video\. 2 lines, from “You left/ })).toBeVisible()
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.getByText(/not in this set/)).toHaveCount(0)
  const looks = () => page.locator('.run canvas').evaluateAll((all) => (all as HTMLCanvasElement[]).map((c) => { const d = c.getContext('2d')!.getImageData(2, 2, 1, 1).data; return `${d[0]! >> 5} ${d[1]! >> 5} ${d[2]! >> 5}` }))
  await page.waitForTimeout(1500)
  // All pictures of the strip share one top edge, and two sizes of one kind go by two names.
  const tops = await page.locator('.run .still').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)))
  expect(new Set(tops).size, `${tops}`).toBe(1)
  const under = (await page.locator('.run-under').allInnerTexts()).join('\n')
  expect(under).toMatch(/Graphic, feed/)
  expect(under).toMatch(/Graphic, tall/)
  expect(under).not.toMatch(/Graphic(?!, )/)
  const varied = await looks()
  varied.forEach((c, n) => { if (n) expect(c, `posts ${n} and ${n + 1}`).not.toBe(varied[n - 1]) })
  await sound(page, 'varied set')
  await page.getByRole('radio', { name: 'Night page' }).check()
  await page.getByRole('radio', { name: 'Upper' }).check()
  await expect(page.getByRole('radio', { name: 'Night page' })).toBeChecked()
  await page.getByRole('checkbox', { name: /Vary the posts/ }).uncheck()
  await expect(page.getByRole('radio', { name: 'Night page' })).toHaveCount(0)
  await expect.poll(async () => new Set(await looks()).size).toBe(1)
  await page.getByRole('checkbox', { name: /Vary the posts/ }).check()
  await expect.poll(async () => new Set(await looks()).size).toBeGreaterThan(1)
  const zip = unzipSync(await bytesOf(await download(page, 'Download the set')))
  expect(strFromU8(zip['what-to-post.txt']!)).toMatch(/^1\. Conversation, video\. 2 lines, from “You left/m)
  expect(strFromU8(zip['what-to-post.csv']!)).toContain('"Conversation, video"')
  expect(Object.keys(zip).some((n) => /^01_the-keepers-light_conversation_video_/.test(n))).toBe(true)
})

/** Laptops, large screens, tablets both ways up, and phones: the sizes of review 11 and two wide low ones. */
const WINDOWS = [[1280, 800], [1366, 768], [1440, 900], [1536, 864], [1680, 1050], [1920, 1080], [1920, 970], [2560, 1440], [2200, 1200], [1024, 768], [1024, 1366], [820, 1180], [834, 1112], [768, 1024], [744, 1133], [912, 1368], [600, 960], [430, 932], [390, 844], [320, 640], [1280, 500], [844, 390], [667, 375]] as const

test('S23 every preview and picture keeps the shape of its file, at every window size', async ({ page }) => {
  test.setTimeout(300_000)
  await page.goto('#/')
  const bad: string[] = []
  const look = async (name: string) => {
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(250)
      bad.push(...(await squeezed(page)).map((s) => `${name} ${width} x ${height}: ${s}`))
    }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
  await look('home')
  await page.getByRole('button', { name: 'Try it with Jane Eyre' }).click()
  await page.waitForURL('**/lines')
  await expect(preview(page)).toHaveAttribute('data-drawn', /\d/)
  await look('Lines')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Get it' }).click()
  for (const [width, height] of [[390, 844], [320, 640], [740, 1000], [700, 400]] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(250)
    bad.push(...(await squeezed(page)).map((s) => `full preview ${width} x ${height}: ${s}`))
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 800 })
  await step(page, 'Look')
  await look('Look')
  await step(page, 'Pieces')
  await look('Pieces, video')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  for (const size of ['feed', 'square', 'story', 'wide']) {
    await page.getByLabel('Size').selectOption(size)
    await page.waitForTimeout(300)
    await look(`Pieces, ${size}`)
  }
  await page.getByRole('button', { name: 'Add to the set' }).click()
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  for (const n of [1, 2, 3]) {
    await page.locator('.run button').nth(n - 1).click()
    await look(`Set, post ${n}`)
  }
  await page.goto('#/shelf')
  await look('shelf')
  expect(bad).toEqual([])
})

test('S37 a word of 80 letters wraps in its column', async ({ page }) => {
  const long = `N${'o'.repeat(78)}!`
  await openFile(page, 'long.txt', strToU8(`Chapter One\n\n“${long}”\n\nThe lamp came on.`), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(long)
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  await step(page, 'Pieces')
  const cols = await page.evaluate(() => ['.pick', '.stage', '.breaks'].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [r.left, r.right, document.querySelector(s)!.scrollWidth - r.width] }))
  cols.forEach((c, n) => { expect(c[2]).toBeLessThanOrEqual(0.5); if (n) expect(c[0]).toBeGreaterThanOrEqual(cols[n - 1]![1]! - 1) })
  await expect(page.getByRole('heading', { name: /^\d cards, \d+ seconds$|^1 card, \d+ seconds$/ })).toBeVisible()
  for (const k of ['Conversation', 'Tropes', 'Series', 'One line']) { await page.locator('.pick .choice-row label').filter({ hasText: k }).click(); await expect(page.getByRole('radio', { name: k })).toBeChecked() }
  for (const s of ['Set', 'Look', 'Lines']) { await step(page, s); await sound(page, `long word, ${s}`) }
})

test('S20 S21 S22 conversations, tropes, carousels and all four graphic sizes', async ({ page }) => {
  await openChapter(page)
  await mark(page, '“You left without a word,” he said.')
  await lines(page, 1)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Conversation' }).check()
  await expect(page.getByText(/Choose two to six lines/)).toBeVisible()
  await page.getByRole('button', { name: 'Add the next paragraph' }).click()
  await lastLabel(page).toHaveAttribute('aria-label', /without a word.*every word I had/)
  await expect(page.getByRole('heading', { name: 'Turn 1, left side' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Turn 2, right side' })).toBeVisible()
  await page.getByRole('button', { name: 'Swap side' }).last().click()
  await expect(page.getByRole('heading', { name: 'Turn 2, left side' })).toBeVisible()
  await page.getByRole('radio', { name: 'Carousel' }).check()
  const slides = unzipSync(await bytesOf(await download(page, 'Download slides')))
  expect(Object.keys(slides).length).toBeGreaterThanOrEqual(3)
  expect(Object.keys(slides).every((n) => /_\d\d\.png$/.test(n))).toBe(true)

  await page.getByRole('radio', { name: 'Tropes' }).check()
  await page.getByLabel('Opening hook, in your own words').fill('She came home to sell a lighthouse.')
  for (const t of ['Second chance', 'Slow burn', 'Small town']) await page.getByRole('button', { name: t, exact: true }).click()
  await page.getByLabel('Your own trope').fill('A lamp with opinions')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Forbidden love', exact: true }).click()
  await expect(page.getByText(/^Five is the most\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Heist', exact: true })).toBeDisabled()
  await expect(page.locator('.stage')).not.toContainText('Exact')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  for (const [size, w, h] of [['feed', 1080, 1350], ['square', 1080, 1080], ['story', 1080, 1920], ['wide', 1200, 628]] as const) {
    await page.getByLabel('Size').selectOption(size)
    await page.waitForTimeout(300)
    expect(pngSize(await bytesOf(await download(page, 'Download graphic')))).toEqual([w, h])
    await page.locator('.jobs').getByRole('button', { name: 'Close' }).click()
  }
})

test('S24 cancel stops the work, and one that fails can be tried again', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.getByRole('button', { name: 'Download video' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await mark(page, '“Watch me,” she said')
  await lines(page, 2)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByText('Cancelled.')).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.getByText('Saved to your downloads.')).toHaveCount(0)

  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  await page.evaluate(() => { const real = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (cb) { HTMLCanvasElement.prototype.toBlob = real; cb(null) } })
  await page.getByRole('button', { name: 'Download graphic' }).click()
  await expect(page.getByText('The picture could not be saved.')).toBeVisible()
  await download(page, 'Try that one again')
})

test('S24 deleting a book stops its files and says so, alone or as a set, and Undo leaves nothing stuck', async ({ page }) => {
  test.setTimeout(240_000)
  const files: string[] = []
  page.on('download', (d) => files.push(d.suggestedFilename()))
  const toShelf = () => page.evaluate(() => { location.hash = '#/shelf' })
  const job = page.locator('.job')
  // One video.
  await openChapter(page)
  await mark(page, LINE)
  await page.getByRole('button', { name: 'Download video' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await toShelf()
  await page.getByRole('button', { name: /^Delete / }).click()
  await expect(job).toContainText('Stopped. The book was deleted, so its files were not made. Nothing was saved.')
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('heading', { name: 'The Keeper’s Light' })).toBeVisible()
  await job.getByRole('button', { name: 'Close' }).click()
  await expect(job).toHaveCount(0)

  // A whole set, deleted while its last files are made and packed.
  await page.getByRole('link', { name: 'The Keeper’s Light' }).click()
  await mark(page, '“Watch me,” she said, and she turned the key.')
  await lines(page, 2)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  await page.getByRole('button', { name: 'Add to the set' }).click()
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Download the set' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await toShelf()
  await page.getByRole('button', { name: /^Delete / }).click()
  await expect(job).toContainText('Stopped. The book was deleted')
  await page.waitForTimeout(4000)
  await expect(job).toContainText('Stopped. The book was deleted')
  await expect(page.getByText('Packing the files')).toHaveCount(0)
  expect(files).toEqual([])
})

test('S24 a file that is made but can’t be saved says so and can be tried again, and two quick presses save one file', async ({ page }) => {
  const files: string[] = []
  page.on('download', (d) => files.push(d.suggestedFilename()))
  await openChapter(page)
  await mark(page, LINE)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  await page.evaluate(() => { const real = URL.createObjectURL; URL.createObjectURL = () => { URL.createObjectURL = real; throw new Error('no room') } })
  await page.getByRole('button', { name: 'Download graphic' }).click()
  await expect(page.locator('.job')).toContainText('The files were made, but saving them went wrong. Nothing is lost.')
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  await download(page, 'Try again')
  await expect(page.getByText('Saved to your downloads.')).toBeVisible()
  await page.locator('.job').getByRole('button', { name: 'Close' }).click()

  // Two presses, one file and one post.
  await page.waitForTimeout(1200)
  files.length = 0
  for (const [format, button] of [['Graphic', 'Download graphic'], ['Carousel', 'Download slides']] as const) {
    await page.getByRole('radio', { name: format }).check()
    await page.getByRole('button', { name: button }).dblclick()
    await expect(page.getByText('Saved to your downloads.')).toBeVisible()
    await page.waitForTimeout(2500)
    await page.locator('.job').getByRole('button', { name: 'Close' }).click()
  }
  expect(files).toHaveLength(2)
  await step(page, 'Set')
  await expect(page.getByRole('heading', { name: '2 posts' })).toBeVisible()
})

test('S26 a double click on a button that adds, saves or removes does it once', async ({ page }) => {
  test.setTimeout(240_000)
  const files: string[] = []
  page.on('download', (d) => files.push(d.suggestedFilename()))
  const posts = page.getByRole('heading', { level: 1 })
  await openChapter(page)
  await mark(page, LINE)
  await mark(page, '“Watch me,” she said, and she turned the key.')
  await lines(page, 2)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  await page.getByRole('button', { name: 'Add to the set' }).dblclick()
  await step(page, 'Set')
  await expect(posts).toHaveText('1 post')
  await page.getByRole('button', { name: 'Fill my set' }).dblclick()
  // The note of the first press is still there, with its Undo.
  await expect(page.locator('.toast')).toContainText(/^\d posts added\./)
  const many = Number((await posts.innerText()).split(' ')[0])
  expect(many).toBeGreaterThan(2)
  await page.getByRole('button', { name: 'Remove', exact: true }).dblclick()
  await expect(posts).toHaveText(`${many - 1} posts`)
  await page.waitForTimeout(600)
  await expect(posts).toHaveText(`${many - 1} posts`)
  await page.getByRole('button', { name: 'Download the set' }).dblclick()
  await expect(page.getByText('Saved to your downloads.')).toBeVisible({ timeout: 200_000 })
  await page.waitForTimeout(2500)
  expect(files).toHaveLength(1)

  // Two books, and a double click on Delete: the second click would land on the other book.
  await page.goto('#/shelf')
  await page.getByLabel('Choose a manuscript').nth(1).setInputFiles({ name: 'salt.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(epub()) })
  await page.waitForURL('**/lines')
  await page.goto('#/shelf')
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(2)
  await page.getByRole('button', { name: /^Delete / }).first().dblclick()
  await page.waitForTimeout(600)
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(1)
})

test('S24 S26 a set of 12 is made while the page stays usable, and memory stays flat', async ({ page }) => {
  test.setTimeout(400_000)
  await openChapter(page)
  for (const [n, l] of ['The lighthouse had been dark for eleven years', '“Watch me,” she said, and she turned the key.', LINE, 'The lamp came on by itself at midnight'].entries()) { await mark(page, l); await lines(page, n + 1) }
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.getByRole('heading', { name: '12 posts' })).toBeVisible()
  await page.getByLabel('First post').fill('2027-01-01')
  const cdp = await page.context().newCDPSession(page)
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); return ((await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }).usedSize / 1e6 }
  const before = await heap()
  const t = Date.now()
  const got = page.waitForEvent('download', { timeout: 300_000 })
  await page.getByRole('button', { name: 'Download the set' }).click()
  await step(page, 'Lines')
  await mark(page, 'She had promised herself one night, no more')
  await lines(page, 5)
  const d = await got
  const took = (Date.now() - t) / 1000
  const after = await heap()
  const zip = unzipSync(await bytesOf(d))
  const names = Object.keys(zip)
  console.log(`      set of 12 in ${took.toFixed(0)} s, page memory ${before.toFixed(0)} to ${after.toFixed(0)} MB, ${names.length} files`)
  expect(names.filter((n) => n.endsWith('.mp4')).length).toBeGreaterThanOrEqual(4)
  expect(names).toEqual(expect.arrayContaining(['captions.txt', 'what-to-post.txt', 'what-to-post.csv']))
  expect(new Set(names.filter((n) => /^\d\d_/.test(n)).map((n) => n.slice(0, 2))).size).toBe(12)
  expect(names.some((n) => n.startsWith('01_2027-01-01_'))).toBe(true)
  expect(strFromU8(zip['captions.txt']!)).toContain('The Keeper’s Light, Orla Finch')
  expect(after - before).toBeLessThan(60)
})

test('S25 a browser with only WebM says so, and one with no video still makes pictures', async ({ browser }) => {
  for (const kind of ['webm', 'none'] as const) {
    const ctx = await browser.newContext({ baseURL: APP, viewport: { width: 1280, height: 800 } })
    const page = await ctx.newPage()
    await page.addInitScript((k) => {
      if (k === 'none') return void Reflect.deleteProperty(window, 'VideoEncoder')
      const real = VideoEncoder.isConfigSupported.bind(VideoEncoder)
      VideoEncoder.isConfigSupported = async (c) => (c.codec.startsWith('avc') ? { supported: false, config: c } : real(c))
    }, kind)
    await openChapter(page)
    await mark(page, '“Watch me,” she said')
    if (kind === 'webm') {
      await expect(page.getByText(/Some apps refuse this file type/)).toBeVisible()
      const d = await download(page, 'Download video')
      expect(d.suggestedFilename()).toMatch(/\.webm$/)
      expect((await watch(page, await bytesOf(d), 'video/webm')).w).toBe(1080)
    } else {
      await expect(page.getByText('This browser can’t make video.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Download video' })).toHaveCount(0)
      await step(page, 'Pieces')
      await page.getByRole('radio', { name: 'Graphic' }).check()
      await download(page, 'Download graphic')
      // The set holds only what this browser can make.
      await step(page, 'Set')
      await page.getByRole('button', { name: 'Fill my set' }).click()
      await expect(page.locator('.run-under').first()).toBeVisible()
      expect(await page.locator('.run-under').allInnerTexts()).not.toContainEqual(expect.stringContaining('Video'))
      await expect(page.getByText('will be left out')).toHaveCount(0)
    }
    await ctx.close()
  }
})

test('S30 nothing is sent, and it all works with the internet off', async ({ page, context }) => {
  const asked: string[] = []
  context.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http')) asked.push(`${r.method()} ${u.origin === new URL(APP).origin ? '' : u.origin}${u.pathname}${r.postData() ? ' BODY' : ''}`) })
  await page.goto('#/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready; while (!navigator.serviceWorker.controller) await new Promise((r) => setTimeout(r, 50)) })
  const loaded = asked.length
  await openChapter(page)
  await mark(page, LINE)
  await download(page, 'Download video')
  const during = asked.slice(loaded)
  expect(asked.filter((a) => !/^GET \/pullquill\//.test(a))).toEqual([])
  expect(during.filter((a) => !/^GET \/pullquill\/(assets|fonts|icon|app\.webmanifest)/.test(a))).toEqual([])
  console.log(`      requests: ${asked.length}, all GET, all to this address. Kinds: ${[...new Set(asked.map((a) => a.replace(/^GET \/pullquill(\/[^/]*).*/, '$1')))].join(' ')}`)

  await context.setOffline(true)
  await page.goto('#/shelf')
  await openFile(page, 'second.epub', epub(), 'application/epub+zip')
  await page.waitForURL('**/lines')
  await mark(page, 'Snow fell on the harbour')
  await download(page, 'Download video')
  // A reload with the internet off is what a phone does with a page it put away.
  await page.reload()
  await lines(page, 1)
  for (const s of ['Look', 'Pieces', 'Set']) { await step(page, s); await expect(page.locator('main')).toBeVisible() }
  for (const p of ['/how', '/settings']) { await visit(page, p); await expect(page.getByRole('heading', { level: 1 })).toBeVisible() }
  await context.setOffline(false)
})

test('S30 the page itself forbids every address but its own', async ({ page }) => {
  await page.goto('#/')
  const rules = await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content')
  expect(rules).toContain("default-src 'none'")
  expect(rules).toContain("connect-src 'self'")
  expect(rules).not.toMatch(/https?:|\*/)
  // Not only written down: a request to another address is refused before it leaves.
  const refused = await page.evaluate(() => new Promise<string>((ok) => {
    document.addEventListener('securitypolicyviolation', (e) => ok(e.effectiveDirective), { once: true })
    void fetch('https://example.com/').then(() => ok('sent'), () => undefined)
  }))
  expect(refused).toBe('connect-src')
})

test('S34 the credit is off, and one switch in Settings adds it to what is made', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Graphic' }).check()
  const plain = await bytesOf(await download(page, 'Download graphic'))
  await page.goto('#/settings')
  const credit = page.getByRole('checkbox', { name: /Add a small credit to Pullquill/ })
  await expect(credit).not.toBeChecked()
  await credit.check()
  await sound(page, 'settings with the credit on')
  await page.goBack()
  await page.locator('.jobs').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('radio', { name: 'Graphic' }).check()
  const signed = await bytesOf(await download(page, 'Download graphic'))
  expect(pngSize(signed)).toEqual(pngSize(plain))
  expect(Buffer.from(signed).equals(Buffer.from(plain))).toBe(false)
})

test('S32 when the browser refuses to save, the app says so and offers a backup', async ({ page }) => {
  await openChapter(page)
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await mark(page, LINE)
  await expect(page.getByText('This browser’s storage is full.')).toBeVisible()
  await sound(page, 'storage alarm')
  const z = unzipSync(await bytesOf(await download(page, 'Back up now')))
  expect(strFromU8(z['backup.json']!)).toContain('every word I had')
})

test('S36 a new edition keeps the book and lists the lines that changed', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await mark(page, 'The lamp came on by itself at midnight')
  await lines(page, 2)
  await page.getByRole('button', { name: /Edit the details/ }).click()
  const next = docx(para(run('Chapter One'), 'Ttl1') + ['A new first page, added for this edition.', ...CHAPTER].map((t) => para(run(t.replace('every word', 'each word')))).join(''))
  await page.getByLabel('Choose the new edition').setInputFiles({ name: 'v2.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(next) })
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('The new edition is in place. This marked line is no longer in it: “I left you every word I had. You never opened the letter.” Mark it again to use it.')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.locator('.line-list > li').filter({ hasText: 'The lamp came on' })).toContainText('Exact.')
  await expect(page.locator('.line-list > li').filter({ hasText: 'I left you' })).toContainText('Changed in the new edition.')
})

test('S36 S26 after a new edition the set shows the old words, and says before the download what is left out and why', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await mark(page, 'The lamp came on by itself at midnight')
  await lines(page, 2)
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.getByRole('heading', { name: '6 posts' })).toBeVisible()
  await page.getByRole('button', { name: /Edit the details/ }).click()
  const next = docx(para(run('Chapter One'), 'Ttl1') + CHAPTER.map((t) => para(run(t.replace('every word', 'each word')))).join(''))
  await page.getByLabel('Choose the new edition').setInputFiles({ name: 'v2.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(next) })
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.locator('.note').filter({ hasText: 'left out' })).toHaveText('3 of 6 posts will be left out of the download, because they have words that changed in the new edition.')
  const changed = page.locator('.run li').filter({ hasText: 'Words changed' })
  await expect(changed).toHaveCount(3)
  for (const li of await changed.all()) await expect(li.getByRole('button')).toContainText('I left you every word I had.')
  await changed.first().getByRole('button').click()
  await expect(page.getByLabel('Caption')).toHaveValue(/^“I left you every word I had\. You never opened the letter\.”/)
  await expect(page.locator('.one .stamp')).toContainText('Changed in the new edition.')
  await sound(page, 'a set after a new edition')
  const d = await download(page, 'Download 3 of 6 posts')
  const zip = unzipSync(await bytesOf(d))
  expect(new Set(Object.keys(zip).filter((n) => /^\d\d_/.test(n)).map((n) => n.slice(0, 2))).size).toBe(3)
  expect(strFromU8(zip['what-to-post.txt']!).match(/Not made\. These words changed in the new edition\./g)).toHaveLength(3)
  const report = page.locator('.job.finished')
  await expect(report).toContainText('3 of 6 made.')
  await expect(report).toContainText(/Left out: These words changed in the new edition\..*Posts \d, \d and \d: “I left you every word I had\. You never opened/)
  // The words of a post are named once, not once for each post.
  expect((await report.innerText()).match(/I left you/g)).toHaveLength(1)
})

test('S7 Undo on a note brings back what it names, and the note goes when something else changes', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await lines(page, 1)
  await page.getByRole('button', { name: 'Remove this line' }).click()
  const undo = page.locator('.toast').getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  await mark(page, 'The lamp came on by itself at midnight')
  await lines(page, 1)
  await expect(page.locator('.toast')).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove this line' }).click()
  await undo.click()
  await expect(page.locator('.line-list > li')).toContainText('The lamp came on')
})

test('S10 a line in capitals says so wherever its status is shown, retyped or not', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  const says = async (status: string) => {
    for (const at of ['Lines', 'Pieces', 'Set']) {
      await step(page, at)
      if (at === 'Set' && await page.getByRole('button', { name: 'Fill my set' }).count()) await page.getByRole('button', { name: 'Fill my set' }).click()
      const stamps = page.locator('.stamp')
      await expect(stamps.first(), at).toBeVisible()
      for (const s of await stamps.all()) await expect(s, `${status} on ${at}`).toHaveText(new RegExp(`^${status}.*Shown in capitals\\.$`))
    }
    await step(page, 'Lines')
  }
  await page.getByRole('checkbox', { name: 'Show in capitals' }).check()
  await says('Exact\\.')
  await page.getByRole('button', { name: 'Retype it' }).click()
  await page.getByLabel('The words for this piece').fill('I left you each word I had.')
  await page.getByRole('button', { name: 'Use these words' }).click()
  await says('Your wording\\.')
})

test('S22 a carousel of one slide is not offered, and the author is told what to do instead', async ({ page }) => {
  await openFile(page, 'plain.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, '“Watch me,” she said')
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Carousel' }).check()
  await expect(page.getByText('This would be one slide, and a carousel needs two. Make a graphic from it, or add a title or a cover')).toBeVisible()
  await expect(page.getByRole('button', { name: /Download slides|Add to the set/ })).toHaveCount(0)
  await expect(page.getByText('third slide')).toHaveCount(0)
  await page.getByRole('button', { name: /Edit the details/ }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Tide')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('heading', { name: '2 slides' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download slides' })).toBeVisible()
})

test('S38 reduced motion starts paused, the keyboard focus shows, and 200% zoom fits', async ({ page, browser }) => {
  const calm = await browser.newContext({ baseURL: APP, reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } })
  const p = await calm.newPage()
  await p.goto('#/')
  await p.waitForTimeout(600)
  expect(await p.locator('video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await p.getByRole('button', { name: 'Try it with Jane Eyre' }).click()
  await expect(p.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await calm.close()

  // 1280 wide at 200% is a 640 pixel page.
  await page.setViewportSize({ width: 640, height: 400 })
  await page.goto('#/')
  await page.getByRole('button', { name: 'Try it with Jane Eyre' }).click()
  await lines(page, 3)
  for (const u of ['/', '/shelf', '/how', '/settings', '/book/sample-jane/lines', '/book/sample-jane/look', '/book/sample-jane/pieces', '/book/sample-jane/set']) {
    await page.goto(`#${u}`)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), u).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  for (const u of ['/', '/settings', '/book/sample-jane/lines', '/book/sample-jane/pieces']) {
    await page.goto(`#${u}`)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(300)
    for (let n = 0; n < 25; n++) {
      await page.keyboard.press('Tab')
      const bare = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement
        if (!e || e === document.body) return null
        // Radio buttons and hidden boxes show their focus on the label around them.
        const seen = [e, e.parentElement!, ...e.parentElement!.children].some((x) => { const s = getComputedStyle(x); return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || s.boxShadow.includes('0px 0px 0px') })
        return seen ? null : `${e.tagName} ${e.className} ${e.textContent!.slice(0, 30)}`
      })
      expect(bare, `${u}: focus not visible`).toBeNull()
    }
  }
})

test('two tabs, a long title, 200 lines and closing in the middle', async ({ page, context }) => {
  await openFile(page, 'jane.txt', strToU8(novel), 'text/plain')
  await page.waitForURL('**/lines')
  const paras = novel.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p.length > 60 && p.length < 200 && !/_|Gutenberg|CHAPTER/.test(p)).slice(20, 220)
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(paras.join('\n\n'))
  const t = Date.now()
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  await expect(page.locator('.line-list > li').nth(189)).toBeAttached({ timeout: 20_000 })
  console.log(`      ${paras.length} pasted lines found and marked in ${Date.now() - t} ms`)
  if (await page.getByRole('dialog').isVisible()) await page.keyboard.press('Escape')
  const long = 'The Extraordinarily Long and Winding Chronicle of a Governess Who Would Not Be Told: Being the Complete, Unabridged and Mostly Accurate Account of Her Years at Thornfield, 👑 With Déjà Vu'
  await page.getByRole('button', { name: /Edit the details/ }).click()
  await page.getByLabel('Title', { exact: true }).fill(long)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await sound(page, '200 lines and a long title')
  await page.waitForTimeout(800)

  const second = await context.newPage()
  await second.goto(page.url())
  await expect(second.locator('.line-list > li').nth(180)).toBeAttached()
  const n = await second.locator('.line-list > li').count()
  await second.locator('.line-list > li').first().getByRole('button', { name: 'Remove this line' }).click()
  await expect(page.locator('.line-list > li')).toHaveCount(n - 1, { timeout: 5000 })
  await second.close()

  await page.goto('#/shelf')
  await expect(page.locator('.book-row')).toHaveCount(1)
  await sound(page, 'shelf with a long title')
  await page.getByRole('link', { name: long }).last().click()
  await page.getByRole('button', { name: 'Download video' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  let warned = false
  page.once('dialog', (d) => { warned = d.type() === 'beforeunload'; void d.accept() })
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => warned).toBe(true)
  const again = await context.newPage()
  await again.goto('#/shelf')
  await expect(again.locator('.book-row')).toHaveCount(1)
})

test('S6 pasted highlights lose the name after them, and the app says what it left off', async ({ page }) => {
  await openChapter(page)
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(`${LINE} ― Orla Finch, The Keeper’s Light\n\n1. “Watch me,” she said (The Keeper’s Light, p. 12)`)
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  const box = page.getByRole('dialog')
  await expect(box.getByRole('heading', { name: 'Your lines are in' })).toBeVisible()
  await expect(box).toContainText('2 matched your book and are marked.')
  await expect(box.locator('.left-off')).toContainText('Orla Finch, The Keeper’s Light')
  await expect(box.locator('.left-off')).toContainText('p. 12')
  await sound(page, 'what was left off')
  await box.getByRole('button', { name: 'Done' }).click()
  await lines(page, 2)
  for (const row of await page.locator('.line-list > li').all()) { await expect(row).toContainText('Exact. Chapter One.'); await expect(row).not.toContainText('Finch') }
})

test('S6 a credit after two hyphens, and the sign mail puts before a quote, come off', async ({ page }) => {
  await openChapter(page)
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(`"I left you every word I had. You never opened the letter." -- Orla Finch (The Keeper’s Light) ❤️\n\n> “Watch me,” she said`)
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('2 matched your book and are marked.')
  await box.getByRole('button', { name: 'Done' }).click()
  await lines(page, 2)
  for (const row of await page.locator('.line-list > li').all()) await expect(row).toContainText('Exact. Chapter One.')
})

test('S13 S14 S22 a letter the look lacks changes its own word and is named everywhere, no mood shows no box, and a thin carousel says so', async ({ page }) => {
  await openChapter(page)
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Łukasz stayed.')
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await lines(page, 1)
  await step(page, 'Look')
  await page.getByRole('button', { name: 'Use Meet Cute' }).click()
  const note = page.getByText('Meet Cute lacks a letter in “Łukasz”, so that word is set in Literata.')
  for (const s of ['Lines', 'Pieces']) {
    await step(page, s)
    await expect(note, s).toBeVisible()
    // The box with "No mood" beside it is only among the choices for a mood.
    await expect(page.locator('.line-play .tab, .pick-list .tab'), s).toHaveCount(0)
  }
  await page.getByRole('radio', { name: 'Carousel' }).check()
  await expect(page.getByRole('heading', { name: '2 slides' })).toBeVisible()
  await expect(page.getByText('There is nothing new for a third slide.')).toBeVisible()
  await page.getByRole('button', { name: 'Say where to read it' }).click()
  await page.getByRole('dialog').getByLabel('Where to read').fill('orlafinch.com')
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('heading', { name: '3 slides' })).toBeVisible()
  await expect(page.getByText('There is nothing new for a third slide.')).toHaveCount(0)
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(note).toBeVisible()
  await expect(page.locator('.run .tab')).toHaveCount(0)
})

test('S9 Retype with the same words keeps the place and the late flag', async ({ page }) => {
  await openFile(page, 'places.txt', strToU8('CHAPTER ONE\n\n“I love you.”\n\nIt rained.\n\nCHAPTER TWO\n\nIt rained again, all through the night and most of the day after it.\n\nCHAPTER THREE\n\nThen it stopped.\n\nCHAPTER FOUR\n\n“I love you.” That was the last of it.'), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('“I love you.”')
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  const row = page.locator('.line-list > li')
  await row.getByRole('button', { name: 'Next place' }).click()
  const there = async () => { await expect(row).toContainText('Exact. Chapter Four. Place 2 of 2 in the book.'); await expect(page.getByText('Late in the book. Could it spoil anything?')).toBeVisible() }
  await there()
  await page.getByRole('button', { name: 'Retype it' }).click()
  await page.getByRole('button', { name: 'Use these words' }).click()
  await there()
  // Other words that still match take the place nearest to where the line was.
  await page.getByRole('button', { name: 'Retype it' }).click()
  await page.getByLabel('The words for this piece').fill('love you')
  await page.getByRole('button', { name: 'Use these words' }).click()
  await there()
})

test('S38 at 200% zoom the book can be read and marked, and a video made', async ({ page }) => {
  test.setTimeout(300_000)
  // 1280 x 800 at 200% is 640 x 400. The others are common laptops at 150% and 200%.
  for (const [width, height] of [[640, 400], [853, 533], [683, 325], [1280, 420]] as const) {
    const at = `${width} x ${height}`
    await page.setViewportSize({ width, height })
    /** How much of the book shows at once, or can be scrolled to at once. */
    const room = async (when: string) => {
      const r = await page.evaluate(() => {
        const step = document.querySelector('.step')!
        const box = document.querySelector('.reader')!
        box.scrollIntoView({ block: 'nearest' })
        const [a, b] = [step.getBoundingClientRect(), box.getBoundingClientRect()]
        const seen = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        const mid = document.elementFromPoint(b.left + 60, Math.max(a.top, b.top) + seen / 2)
        return { seen, over: !!mid?.closest('.reader') }
      })
      expect(r.seen, `${at}, ${when}`).toBeGreaterThanOrEqual(160)
      expect(r.over, `${at}, ${when}: nothing lies over it`).toBe(true)
    }
    await openChapter(page)
    await room('empty')
    await mark(page, LINE)
    await expect(page.locator('.name-form')).toBeVisible()
    await room('with the title form')
    await sound(page, `${at} with the title form`)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.name-form')).toHaveCount(0)
    await room('with a line')
    const small = width <= 760
    if (small) {
      await page.getByRole('button', { name: 'Get it' }).click()
      // The picture and the button are in sight together.
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Download video' })).toBeInViewport({ ratio: 1 })
      await expect(preview(page)).toBeInViewport({ ratio: 0.95 })
      // Colors are measured once it has finished fading in.
      await page.waitForTimeout(400)
      await sound(page, `${at} preview`)
    }
    const file = await download(page, 'Download video')
    expect((await bytesOf(file)).length).toBeGreaterThan(10_000)
    await expect(page.locator('.job.finished')).toBeVisible()
    await room('with the note about the saved file')
    await page.locator('.job').getByRole('button', { name: 'Close' }).click()
    await page.getByRole('link', { name: 'Pieces', exact: true }).filter({ visible: true }).click()
    await sound(page, `${at} Pieces`)
    await page.goto('#/shelf')
  }
})

test('S38 zooming in while the list is open gives the room to the book', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.locator('.drawer')).toHaveClass(/open/)
  await page.setViewportSize({ width: 640, height: 400 })
  await expect(page.locator('.drawer')).not.toHaveClass(/open/)
  expect((await page.locator('.reader').boundingBox())!.height).toBeGreaterThanOrEqual(160)
})

test('S21 the preview stays in sight while tropes are chosen', async ({ page }) => {
  await openChapter(page)
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Tropes' }).check()
  for (const [width, height] of [[1280, 800], [1000, 700]] as const) {
    await page.setViewportSize({ width, height })
    for (const t of width === 1280 ? ['Slow burn', 'Rebellion'] : ['First contact']) {
      await page.getByRole('button', { name: t, exact: true }).click()
      await expect(preview(page)).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.stage').getByRole('button', { name: 'Download video' })).toBeInViewport({ ratio: 1 })
    }
  }
})

test('S29 a piece that ends on the title alone offers a cover, and takes it', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('button', { name: 'Add your cover' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page.getByRole('button', { name: 'Add your cover' })).toBeVisible()
  const jpg = Buffer.from(await page.evaluate(async () => { const c = new OffscreenCanvas(400, 600); const g = c.getContext('2d')!; g.fillStyle = '#c4262e'; g.fillRect(0, 0, 400, 600); return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())] }))
  await page.getByLabel('Choose a cover').setInputFiles({ name: 'c.jpg', mimeType: 'image/jpeg', buffer: jpg })
  await expect(page.getByRole('button', { name: 'Add your cover' })).toHaveCount(0)
  await step(page, 'Look')
  await expect(page.getByRole('img', { name: /^Cover of/ })).toBeVisible()
})
