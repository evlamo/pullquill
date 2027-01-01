import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { CHAPTER, docx, para, run } from '../files.ts'
import { APP, bytesOf, download, expect, mark, openChapter, openFile, sound, test } from './help.ts'

/** Nothing the author made is lost without a word. */

const LINE = '“I left you every word I had. You never opened the letter.”'

test('a deleted book comes back whole with Undo, even when a second tab was opened in between', async ({ page, context }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  // A fresh start, so the manuscript is not in this tab's memory when the book is deleted from the shelf.
  await page.waitForTimeout(1000)
  await page.goto('#/shelf')
  await page.reload()
  await page.getByRole('button', { name: /^Delete / }).click()
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  await page.waitForTimeout(1000)
  const other = await context.newPage()
  await other.goto(`${APP}#/shelf`)
  await expect(other.getByText('Nothing here yet')).toBeVisible()
  await other.waitForTimeout(500)
  await other.close()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('link', { name: 'The Keeper’s Light' })).toBeVisible()
  await page.waitForTimeout(1000)
  await page.reload()
  await page.getByRole('link', { name: 'The Keeper’s Light' }).click()
  await expect(page.locator('.page')).toContainText('The lighthouse had been dark')
})

for (const two of [false, true]) {
  test(`a restore that is undone stays undone when the page goes at once${two ? ', and with a second tab open the browser asks first' : ''}`, async ({ page, context }) => {
    await openChapter(page)
    await mark(page, LINE)
    await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
    await page.goto('#/shelf')
    const buffer = Buffer.from(await bytesOf(await download(page, 'Back up')))
    const title = async (to?: string) => {
      await page.getByRole('button', { name: 'Details' }).click()
      const field = page.getByRole('dialog').getByLabel('Title', { exact: true })
      if (to) await field.fill(to)
      const is = await field.inputValue()
      await page.keyboard.press('Escape')
      return is
    }
    await title('Another Lamp')
    await page.waitForTimeout(1000)
    await page.reload()
    await page.getByLabel('Choose a backup').waitFor({ state: 'attached' })
    const other = two ? await context.newPage() : undefined
    await other?.goto(`${APP}#/shelf`)
    await other?.getByRole('link', { name: 'Another Lamp' }).waitFor()
    await page.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer })
    await page.getByRole('button', { name: 'Restore backup' }).click()
    const undo = page.locator('.shelf-foot .note').getByRole('button', { name: 'Undo' })
    await expect(undo).toBeVisible()
    let asked = 0
    page.on('dialog', (d) => { asked++; void d.dismiss() })
    // The click and the leaving in one go, quicker than any hand.
    await undo.evaluate((b: HTMLElement) => { b.click(); location.reload() })
    await page.waitForTimeout(1500)
    expect(asked).toBe(two ? 1 : 0)
    await page.reload()
    expect(await title()).toBe('Another Lamp')
  })
}

test('a backup without one manuscript brings back the other books, names that one, and takes its file again', async ({ page, browser }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  const second = docx(para(run('Chapter One'), 'Ttl1') + ['Snow fell on the harbour.', 'Nobody had come for the boat.'].map((t) => para(run(t))).join(''))
  await openFile(page, 'harbour.docx', second)
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toContainText('Snow fell')
  await page.goto('#/shelf')
  await expect(page.locator('.book-row')).toHaveCount(2)
  const files = unzipSync(await bytesOf(await download(page, 'Back up')))
  const { doc } = JSON.parse(strFromU8(files['backup.json']!)) as { doc: { books: Record<string, { title: string }> } }
  const lamp = Object.entries(doc.books).find(([, b]) => b.title === 'The Keeper’s Light')![0]
  delete files[`texts/${lamp}.json`]

  const context = await browser.newContext({ viewport: page.viewportSize()!, baseURL: APP })
  const fresh = await context.newPage()
  await fresh.goto('#/shelf')
  await fresh.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) })
  await expect(fresh.getByRole('dialog')).toContainText('The manuscript of “The Keeper’s Light” is not whole in this backup.')
  await fresh.getByRole('button', { name: 'Restore backup' }).click()
  await expect(fresh.getByRole('alert')).toHaveText('1 book restored. The manuscript of “The Keeper’s Light” is not whole in this backup. Its marks and captions are back. Open the book and add the file again.')
  await expect(fresh.locator('.book-row')).toHaveCount(2)
  await expect(fresh.locator('.book-row').filter({ hasText: 'The Keeper’s Light' })).toContainText('No manuscript, 1 line')
  await sound(fresh, 'a backup with a part missing')
  await fresh.locator('.book-row').filter({ hasText: 'The Keeper’s Light' }).getByRole('button', { name: 'Details' }).click()
  // The author's file has moved on. The line that is not in it is named, as with a new edition.
  const changed = docx(para(run('Chapter One'), 'Ttl1') + CHAPTER.map((t) => para(run(t.replace('every word', 'each word')))).join(''))
  await fresh.getByLabel('Choose the new edition').setInputFiles({ name: 'v2.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(changed) })
  await expect(fresh.getByRole('dialog').getByRole('alert')).toHaveText(`The manuscript is in place. This marked line is not in it: ${LINE} Mark it again to use it.`)
  await context.close()
})

test('a book split by hand comes back from its backup with the same cards', async ({ page, browser }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.goto(page.url().replace(/lines$/, 'pieces'))
  await page.locator('.breaks').getByRole('button', { name: 'Split' }).first().click()
  await page.getByRole('button', { name: 'Add to the set' }).click()
  await expect(page.getByRole('button', { name: 'Remove this break' }).first()).toBeVisible()
  const cards = await page.getByRole('button', { name: 'Remove this break' }).count()
  await page.goto('#/shelf')
  const file = Buffer.from(await bytesOf(await download(page, 'Back up')))
  const context = await browser.newContext({ viewport: page.viewportSize()!, baseURL: APP })
  const fresh = await context.newPage()
  await fresh.goto('#/shelf')
  await fresh.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: file })
  await expect(fresh.getByRole('status').filter({ hasText: '1 book restored.' })).toBeVisible()
  await fresh.goto((await fresh.getByRole('link', { name: 'The Keeper’s Light' }).first().getAttribute('href'))!.replace(/lines$/, 'pieces'))
  await expect(fresh.getByRole('button', { name: 'Remove this break' })).toHaveCount(cards)
  await context.close()
})

test('a book whose manuscript is damaged in the backup stays as it is, and the question says so before anything is done', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await openFile(page, 'harbour.docx', docx(para(run('Chapter One'), 'Ttl1') + ['Snow fell on the harbour.', 'Nobody had come for the boat.'].map((t) => para(run(t))).join('')))
  await page.waitForURL('**/lines')
  await mark(page, 'Snow fell on the harbour.')
  await page.goto('#/shelf')
  const files = unzipSync(await bytesOf(await download(page, 'Back up')))
  const { doc } = JSON.parse(strFromU8(files['backup.json']!)) as { doc: { books: Record<string, { title: string }> } }
  const lamp = Object.entries(doc.books).find(([, b]) => b.title === 'The Keeper’s Light')![0]
  const other = Object.keys(doc.books).find((id) => id !== lamp)!
  files[`texts/${lamp}.json`] = files[`texts/${lamp}.json`]!.slice(0, 40)
  // Both books get large lettering after the backup.
  for (const id of [lamp, other]) {
    await page.goto(`#/book/${id}/look`)
    await page.getByRole('radio', { name: 'Large' }).first().check()
  }
  await page.goto('#/shelf')
  await page.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) })
  const ask = page.getByRole('dialog')
  await expect(ask).toContainText('“The Keeper’s Light” stays as it is here, because its manuscript is not whole in this backup.')
  await sound(page, 'the question with a book that stays')
  await ask.getByRole('button', { name: 'Restore backup' }).click()
  await expect(page.locator('.shelf-foot .note')).toContainText('1 book restored. The manuscript of “The Keeper’s Light” is not whole in this backup, so your copy here was not changed.')
  await page.goto(`#/book/${other}/look`)
  await expect(page.getByRole('radio', { name: 'Large' }).first()).not.toBeChecked()
  await page.goto(`#/book/${lamp}/look`)
  await expect(page.getByRole('radio', { name: 'Large' }).first()).toBeChecked()
})

test('a manuscript that did not fit keeps the warning up, and a restart names it', async ({ page }) => {
  await page.goto('#/shelf')
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...a) { if (this.name === 'texts') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a) }
  })
  await page.reload()
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(page.getByText('This browser’s storage is full.')).toBeVisible()
  await page.goto('#/shelf')
  await page.reload()
  await expect(page.getByText('This browser did not keep the manuscript of “The Keeper’s Light”. The marks and captions are here. Open the book and add the file again.')).toBeVisible()
  await expect(page.locator('.book-row')).toContainText('No manuscript, 1 line')
  await sound(page, 'a manuscript that was not kept')
  const file = unzipSync(await bytesOf(await download(page, 'Back up')))
  await expect(page.getByText('This backup is not complete. Check what won’t come back: the manuscript of “The Keeper’s Light”. Keep the originals.')).toBeVisible()
  expect(strFromU8(file['READ-ME.txt']!)).toContain('Not in this backup: the manuscript of “The Keeper’s Light”.')
})

test('a late line that is retyped, or pasted and kept in the author’s words, is still asked about', async ({ page }) => {
  await openFile(page, 'jane.txt', strToU8(readFileSync('tests/fixtures/jane-eyre.txt', 'utf8')), 'text/plain')
  await page.waitForURL('**/lines')
  const paste = async (words: string) => {
    await page.getByRole('button', { name: 'Paste lines' }).click()
    await page.getByRole('dialog').getByRole('textbox').fill(words)
    await page.getByRole('button', { name: 'Find them in my book' }).click()
  }
  const asks = page.getByText('Late in the book. Could it spoil anything?')
  await paste('Reader, I married him.')
  await expect(asks).toBeVisible()
  await page.getByRole('button', { name: 'Retype it' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Reader, I wedded him.')
  await page.getByRole('button', { name: 'Use these words' }).click()
  await expect(page.locator('.line-list')).toContainText('Your wording.')
  await expect(asks).toBeVisible()
  // The answer was about these words. Other words are asked about again.
  await page.getByRole('button', { name: 'It gives nothing away' }).click()
  await expect(asks).toHaveCount(0)
  await paste('I have now been married ten years. I know what it is to live entirely for and with what I love best on the earth.')
  await page.getByRole('button', { name: 'Keep my wording' }).click()
  await expect(page.locator('.line-list')).toContainText('love best on the earth')
  await expect(asks).toBeVisible()
  await sound(page, 'a retyped late line')
})

for (const failure of ['read', 'write', 'both']) {
  test(`opening a shelf with a repair when storage refuses ${failure}`, async ({ page }) => {
    await openFile(page, 'lake.txt', strToU8('The water rose that night. The road was gone by dawn.'), 'text/plain')
    await page.waitForURL('**/lines')
    await page.goto('#/shelf')
    await expect(page.locator('.book-row')).toHaveCount(1)
    await page.evaluate(async () => {
      const d = await new Promise<IDBDatabase>((ok) => { const q = indexedDB.open('pullquill'); q.onsuccess = () => ok(q.result) })
      const t = d.transaction('meta', 'readwrite')
      t.objectStore('meta').put([], 'shelf')
      await new Promise<void>((ok) => { t.oncomplete = () => ok() })
      d.close()
    })
    await page.addInitScript((mode) => {
      if (mode !== 'write') IDBObjectStore.prototype.getAll = () => { throw new DOMException('blocked', 'SecurityError') }
      if (mode !== 'read') IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
    }, failure)
    await page.reload()
    const alarm = page.locator('.alarm').first()
    if (failure === 'write') {
      await expect(page.locator('.book-row')).toHaveCount(1)
      await expect(alarm).toContainText('could not save the repairs')
      const zip = unzipSync(await bytesOf(await download(page, 'Back up now')))
      expect(Object.keys(JSON.parse(strFromU8(zip['backup.json']!)).doc.books)).toHaveLength(1)
    } else {
      await expect(alarm).toContainText('could not read your shelf')
      await page.getByRole('button', { name: 'Back up now' }).click()
      await expect(page.locator('.toast')).toContainText('No backup was made')
    }
    await expect(page.getByText('Nothing here yet')).toHaveCount(0)
  })
}
