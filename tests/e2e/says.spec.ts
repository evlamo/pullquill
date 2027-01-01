import { strToU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { docx, para, run } from '../files.ts'
import { APP, bytesOf, download, expect, isPhone, mark, openChapter, openFile, sound, test, toStage } from './help.ts'

/** What the author is told, or asked, at the moment it matters. */

const LINE = '“I left you every word I had. You never opened the letter.”'

test('before updating, back up and close other tabs', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {}, register: async () => ({ waiting: {}, addEventListener() {} }) } })
  })
  await page.goto('#/shelf')
  await expect(page.locator('.alarm.calm')).toContainText('Keep writing in this tab only.')
  await expect(page.locator('.alarm.calm')).toContainText('Back up and close other Pullquill tabs first.')
  await expect(page.getByRole('button', { name: 'Use it now' })).toBeVisible()
})

test('the first screen says it costs nothing', async ({ page }) => {
  await page.goto('')
  await expect(page.getByText('Free, no account, no watermark.')).toBeInViewport({ ratio: 1 })
  await sound(page, 'the front page')
})

test('the Set screen says how many captions are different, and marks the repeats', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.goto(page.url().replace('/lines', '/set'))
  await page.getByRole('button', { name: 'Fill my set' }).click()
  const posts = await page.locator('.run > li').count()
  expect(posts).toBeGreaterThan(1)
  await expect(page.getByText(`1 caption for ${posts} posts.`)).toBeVisible()
  await expect(page.locator('.run-under').filter({ hasText: 'Same caption' })).toHaveCount(posts - 1)
  await sound(page, 'a set with shared captions')
})

test('a first day in the past is pointed out', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.goto(page.url().replace('/lines', '/set'))
  await page.getByRole('button', { name: 'Fill my set' }).click()
  const says = page.getByText('This date has passed.')
  await page.getByLabel('First post').fill('2099-01-04')
  await expect(page.locator('.run-under').first()).toContainText('Jan 4')
  await expect(says).toHaveCount(0)
  await page.getByLabel('First post').fill('2020-01-04')
  await expect(says).toBeVisible()
  await sound(page, 'a date that has passed')
})

test('a video that names no book says so by the button', async ({ page }) => {
  await openFile(page, 'x.txt', strToU8('The rain had been at the window for days.\n\nInes counted the lamps that night.'), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, 'Ines counted the lamps that night.')
  // The form for the name is on the Lines screen only, so Pieces says it from the start.
  await page.goto(page.url().replace('/lines', '/pieces'))
  await expect(page.getByText('This video does not name your book.')).toBeVisible()
  await page.goto(page.url().replace('/pieces', '/lines'))
  await toStage(page)
  await expect(page.getByText('This video does not name your book.')).toHaveCount(0)
  await page.getByLabel('Book title').fill('')
  await page.getByLabel('Pen name').fill('')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('This video does not name your book.')).toBeVisible()
  await sound(page, 'a video without a name')
})

test('a Word file with tracked changes says how it was read', async ({ page }) => {
  const tracked = docx(para(run('Chapter One'), 'Ttl1') + para(run('The rain had been at the window ') + `<w:ins w:id="1" w:author="Editor">${run('for days.')}</w:ins>`) + para(run('Nobody had come for the boat.')))
  await openFile(page, 'tracked.docx', tracked)
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toContainText('The rain had been')
  await expect(page.getByText('This file has tracked changes. It was read as if you accepted them all.')).toBeVisible()
  await sound(page, 'a file with tracked changes')
})

test('a browser built on WebKit is asked to make a backup today', async ({ browser }, info) => {
  const context = await browser.newContext({ ...info.project.use, baseURL: APP, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' })
  const page = await context.newPage()
  for (const at of ['#/shelf', '#/settings']) {
    await page.goto(at)
    await expect(page.getByText('This browser may clear it after 7 days without a visit. Make a backup today.')).toBeVisible()
    await sound(page, `${at} in WebKit`)
  }
  await context.close()
})

test('going back to an old backup is asked first, and Undo stands in the note', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.goto('#/shelf')
  const old = Buffer.from(await bytesOf(await download(page, 'Back up')))
  await expect(page.getByText('Your browser is saving the backup. Check your downloads.')).toBeVisible()
  await page.getByRole('link', { name: 'The Keeper’s Light' }).first().click()
  await mark(page, 'The lighthouse had been dark')
  await page.goto('#/shelf')
  const row = page.locator('.book-row')
  await expect(row).toContainText('2 lines')
  await page.goto(`${(await page.getByRole('link', { name: 'The Keeper’s Light' }).first().getAttribute('href'))!.replace(/lines$/, 'set')}`)
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.locator('.run > li').first()).toBeVisible()
  await page.goto('#/shelf')
  const posts = (await row.textContent())!.match(/[1-9]\d* pieces?/)![0]
  const restore = () => page.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: old })
  await restore()
  const ask = page.getByRole('dialog')
  await expect(ask).toContainText('“The Keeper’s Light” here is not the same as in this backup.')
  await sound(page, 'the question before going back')
  await ask.getByRole('button', { name: 'Keep what is here' }).click()
  await expect(page.getByText('Nothing was changed.')).toBeVisible()
  await expect(row).toContainText(posts)
  await download(page, 'Back up')
  const saving = page.getByText('Your browser is saving the backup. Check your downloads.')
  await expect(saving).toBeVisible()
  await restore()
  // It would lie over the note that says what came back.
  await expect(ask).toBeVisible()
  await expect(saving).toHaveCount(0, { timeout: 300 })
  await ask.getByRole('button', { name: 'Restore backup' }).click()
  // The posts go back to how they were. A line marked since then is kept, as the question says.
  await expect(row).toContainText('2 lines, 0 pieces')
  const note = page.locator('.note').filter({ hasText: '1 book restored.' })
  await sound(page, 'a restored backup with Undo')
  await note.getByRole('button', { name: 'Undo' }).click()
  await expect(row).toContainText(`2 lines, ${posts}`)
  await expect(note).toHaveCount(0)
})

test('pasted lines that were not read, or still wait for an answer, are not dropped in silence', async ({ page }) => {
  await openChapter(page)
  const box = page.getByRole('dialog')
  const paste = async (words: string) => {
    await page.getByRole('button', { name: 'Paste lines' }).click()
    await box.getByRole('textbox').fill(words)
    await page.getByRole('button', { name: 'Find them in my book' }).click()
  }
  await paste('I left you every word I have. You never opened the letter.')
  await expect(box).toContainText('Not the same as your book')
  await page.keyboard.press('Escape')
  await expect(box.getByRole('alert')).toContainText('1 line still waits for your answer.')
  await sound(page, 'a line that waits for an answer')
  await box.getByRole('button', { name: 'Leave it out' }).click()
  await expect(box).toHaveCount(0)
  await paste(Array.from({ length: 230 }, () => LINE).join('\n'))
  await expect(box).toContainText('30 lines were not read. Pullquill reads 200 at a time, so paste those again.')
  await sound(page, 'lines that were not read')
})

test('the download says what is known: the browser is saving it', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.goto(page.url().replace('/lines', '/set'))
  await page.getByRole('button', { name: 'Fill my set' }).click()
  const d = await download(page, 'Download the set')
  expect(d.suggestedFilename()).toMatch(/\.zip$/)
  const job = page.locator('.job')
  await expect(job).toContainText('Your browser is saving it. Check your downloads.')
  const zip = job.getByText('This is a ZIP. On a phone, save posts one by one.')
  if (isPhone(page)) await expect(zip).toBeVisible()
  else await expect(zip).toHaveCount(0)
  await sound(page, 'a finished set')
})

test('marking an idea leaves the list of ideas where it is', async ({ page }) => {
  await openFile(page, 'jane.txt', strToU8(readFileSync('tests/fixtures/jane-eyre.txt', 'utf8')), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Show me some lines' }).click()
  const ideas = page.locator('.ideas')
  await expect(ideas.getByRole('button', { name: 'Mark it' }).first()).toBeVisible()
  // Within its own list: on a phone the panel below grows once, when the first line gets its preview.
  const top = () => ideas.evaluate((e) => Math.round(e.getBoundingClientRect().top - e.closest('.drawer')!.getBoundingClientRect().top))
  const before = await top()
  for (let n = 1; n < 4; n++) {
    await ideas.getByRole('button', { name: 'Mark it' }).first().click()
    await expect(page.locator('.line-list > li')).toHaveCount(n)
    await page.waitForTimeout(300)
    expect(Math.abs(await top() - before)).toBeLessThan(4)
  }
})

test('moods say what they are for', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  const lines = page.getByRole('button', { name: '1 line' })
  if (await lines.getAttribute('aria-expanded') === 'false') await lines.click()
  await expect(page.getByText('Only used to mix your set.').first()).toBeVisible()
  await sound(page, 'a line with its moods')
})

test('the way to more chapters carries its name', async ({ page }) => {
  await openChapter(page)
  await page.goto('#/shelf')
  await page.getByRole('button', { name: 'Details' }).click()
  await expect(page.getByRole('button', { name: 'Add chapters or a new edition' })).toBeVisible()
  await sound(page, 'the details of a book')
})
