/** The core flows, run once at 1280 wide with a mouse and once at 390 wide by touch. */
import { strFromU8, unzipSync } from 'fflate'
import type { Page } from '@playwright/test'
import { APP, bytesOf, download, expect, isPhone, mark, openChapter, preview, smallTaps, sound, test, toStage, visit, watch } from './help.ts'

const LINE = '“I left you every word I had. You never opened the letter.”'

test('S1 the first screen says what it does, with a playing video and one main button', async ({ page }) => {
  await page.goto('#/')
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
  await expect(page.getByText(/^Mark a line in your novel\..*No AI/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Open a chapter' }).first()).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Try it with Jane Eyre' })).toBeInViewport({ ratio: 1 })
  await expect(page.locator('video')).toBeInViewport({ ratio: 0.9 })
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3)
})

test('S1 the front page shows a whole set, every picture in its own shape', async ({ page }) => {
  await page.goto('#/')
  const posts = page.getByRole('list', { name: 'Twelve posts made from five lines of Jane Eyre' })
  await posts.scrollIntoViewIfNeeded()
  await expect(posts.getByRole('listitem')).toHaveCount(12)
  for (const img of await posts.locator('img').all()) {
    await img.scrollIntoViewIfNeeded()
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth > 0 && Math.abs(i.naturalWidth / i.naturalHeight - i.width / i.height) < 0.01)).toBe(true)
  }
  if (isPhone(page)) return
  const rows = await posts.getByRole('listitem').evaluateAll((l) => new Set(l.map((x) => Math.round(x.getBoundingClientRect().bottom))).size)
  expect(rows).toBe(2)
})

test('S2 the sample opens with three lines and a playing video, and downloads in one click', async ({ page }) => {
  await page.goto('#/')
  await page.getByRole('button', { name: 'Try it with Jane Eyre' }).click()
  await expect(page.getByRole('heading', { name: '3 lines' })).toBeVisible()
  await expect.poll(async () => Number(await preview(page).getAttribute('data-drawn'))).toBeGreaterThan(300)
  await expect(page.getByText('Exact.').first()).toBeVisible()
  await toStage(page)
  const d = await download(page, 'Download video')
  expect(d.suggestedFilename()).toMatch(/^jane-eyre_.*\.mp4$/)
  const seen = await watch(page, await bytesOf(d))
  expect([seen.w, seen.h]).toEqual([1080, 1920])
  expect(seen.s).toBeGreaterThan(8)
})

test('S3 a Word chapter becomes a video in under two minutes', async ({ page }) => {
  await page.goto('#/')
  const t = Date.now()
  await openChapter(page)
  await mark(page, LINE)
  await expect(preview(page)).toHaveAttribute('aria-label', /I left you every word I had/)
  await toStage(page)
  const d = await download(page, 'Download video')
  const took = Date.now() - t
  console.log(`      open, mark, download: ${(took / 1000).toFixed(1)} s`)
  expect(took).toBeLessThan(120_000)
  expect(d.suggestedFilename()).toMatch(/^the-keepers-light_/)
  const seen = await watch(page, await bytesOf(d))
  expect([seen.w, seen.h]).toEqual([1080, 1920])
  await expect(page.getByText(/Silent on purpose/)).toBeVisible()
})

test('S7 a marked line plays within half a second, and undo works', async ({ page }) => {
  await openChapter(page)
  await mark(page, '“Watch me,” she said')
  await expect(preview(page)).toHaveAttribute('aria-label', /Watch me/)
  await page.evaluate(() => {
    const w = window as unknown as { took?: number }
    document.addEventListener('mouseup', () => {
      const t = performance.now()
      const look = () => { const c = [...document.querySelectorAll('canvas[role=img]')].at(-1) as HTMLCanvasElement; if (c?.getAttribute('aria-label')?.includes('never once kept') && c.dataset.drawn) w.took = performance.now() - t; else requestAnimationFrame(look) }
      look()
    }, { capture: true })
  })
  await mark(page, 'no more, and she had never once kept a promise')
  await expect(preview(page)).toHaveAttribute('aria-label', /never once kept/)
  await expect.poll(() => page.evaluate(() => (window as unknown as { took?: number }).took)).toBeDefined()
  const took = await page.evaluate(() => (window as unknown as { took: number }).took)
  console.log(`      marked to playing: ${Math.round(took)} ms`)
  expect(took).toBeLessThan(500)
  await expect(page.getByRole('heading', { name: '2 lines' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(page.getByRole('heading', { name: '2 lines' })).toBeVisible()
})

test('S33 to S36 everything is free: no price, no lock, no account, on any screen or in any chapter', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(preview(page)).toHaveAttribute('aria-label', /I left you/)
  const saved = page.url()
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await toStage(page)
  await download(page, 'Download video')
  expect(page.url()).toBe(saved)
  await expect(page.getByRole('dialog', { name: /chapter|unlock/i })).toHaveCount(0)
  for (const p of ['/', '/shelf', '/how', '/settings', saved.split('#')[1]!, saved.split('#')[1]!.replace('/lines', '/pieces'), saved.split('#')[1]!.replace('/lines', '/set')]) {
    await visit(page, p)
    expect(await page.locator('body').innerText(), p).not.toMatch(/\$\d|unlock|refund|checkout|free sample|free chapter|sign up/i)
  }
})

test('S32 a backup from the time when the app was sold opens, with its cover and its set', async ({ page }) => {
  await page.goto('#/shelf')
  await page.getByLabel('Choose a backup').setInputFiles('tests/fixtures/old-paid-backup.zip')
  await expect(page.getByText('1 book restored.')).toBeVisible()
  await page.getByRole('link', { name: 'The Tide House' }).last().click()
  await expect(page.getByRole('heading', { name: '3 lines' })).toBeVisible()
  await page.getByRole('link', { name: 'Set', exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole('heading', { name: '9 posts' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download the set' })).toBeEnabled()
  await sound(page, 'a set from an old backup')
})

test('S19 breaks can be added, moved and removed, and the words never change', async ({ page }) => {
  await openChapter(page)
  await mark(page, 'The lamp came on by itself at midnight, and neither of them had touched it.')
  await expect(preview(page)).toHaveAttribute('aria-label', /The lamp came on/)
  await page.getByRole('link', { name: 'Pieces' }).filter({ visible: true }).click()
  const words = async () => (await page.locator('.card [data-w]').allTextContents()).join(' ')
  const cards = page.locator('.card')
  await expect(cards.first()).toBeVisible()
  const before = await words()
  const n = await cards.count()
  // The button quotes its card once.
  for (const name of await page.getByRole('button', { name: /^Split/ }).allTextContents()) expect(name).not.toMatch(/““|””|\s”/)
  await page.getByRole('button', { name: /^Split/ }).first().click()
  await expect(cards).toHaveCount(n + 1)
  const first = await cards.first().textContent()
  await page.getByRole('button', { name: 'One word later' }).first().click()
  await expect(cards.first()).not.toHaveText(first!)
  expect(await words()).toBe(before)
  await page.getByRole('button', { name: 'Remove this break' }).first().click()
  await expect(cards).toHaveCount(n)
  expect(await words()).toBe(before)
})

test('S17 the author chooses the stressed words, by touch, mouse or keyboard', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(preview(page)).toHaveAttribute('aria-label', /I left you/)
  await page.getByRole('link', { name: 'Look', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Use Thorn' }).click()
  await page.getByRole('link', { name: 'Pieces', exact: true }).filter({ visible: true }).click()
  const on = () => page.locator('.word[aria-pressed=true]').allTextContents()
  await expect(page.locator('.word').first()).toBeVisible()
  // What the look does by itself is shown, and can be changed from there.
  await expect.poll(on).toContain('letter.”')
  const natural = await on()
  const every = page.locator('.word').filter({ hasText: /^every$/ })
  const press = () => (isPhone(page) ? every.tap() : every.click())
  // The first press takes the place of what the look picked.
  await press()
  await expect.poll(on).toEqual(['every'])
  await page.getByRole('button', { name: 'Stress no words' }).click()
  await expect.poll(on).toEqual([])
  await press()
  await expect.poll(on).toEqual(['every'])
  // One Tab stop, then the arrows.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect.poll(on).toEqual(['every', 'word'])
  expect(await page.locator('.word[tabindex="0"]').count()).toBe(1)
  await sound(page, 'stressed words')
  // The same in the other kinds of file, and after a reload.
  for (const kind of ['Carousel', 'Graphic']) { await page.getByRole('radio', { name: kind }).check(); await expect.poll(on, kind).toEqual(['every', 'word']) }
  await page.waitForTimeout(1000)
  await page.reload()
  await expect.poll(on).toEqual(['every', 'word'])
  await page.getByRole('button', { name: 'Back to natural stress' }).click()
  await expect.poll(on).toEqual(natural)
  await expect(page.getByRole('button', { name: 'Back to natural stress' })).toHaveCount(0)
})

test('S26 S27 the set fills, reorders, takes dates and has captions', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await mark(page, '“Watch me,” she said')
  await expect(page.getByRole('heading', { name: '2 lines' })).toBeVisible()
  await page.getByRole('link', { name: 'Set', exact: true }).filter({ visible: true }).click()
  await sound(page, 'empty set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(page.getByRole('heading', { name: '6 posts' })).toBeVisible()
  const caption = page.getByLabel('Caption')
  await expect(caption).toHaveValue(/The Keeper’s Light, Orla Finch/)
  const label = async (n: number) => (await page.getByRole('button', { name: new RegExp(`^Post ${n}:`) }).textContent())!.replace(/^Post \d+: /, '')
  const [one, two] = [await label(1), await label(2)]
  await page.getByRole('button', { name: /^Post 1:/ }).click()
  await page.getByRole('button', { name: 'Later', exact: true }).click()
  await expect.poll(() => label(1)).toBe(two)
  expect(await label(2)).toBe(one)
  await page.getByLabel('First post').fill('2027-01-31')
  await expect(page.getByRole('heading', { name: /Feb 2/ })).toBeVisible()
  await caption.fill('My own words')
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('heading', { name: '5 posts' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download the set' })).toBeVisible()
  const zip = unzipSync(await bytesOf(await download(page, 'Download the set')))
  expect(new Set(Object.keys(zip).filter((n) => /^\d\d_/.test(n)).map((n) => n.slice(0, 2))).size).toBe(5)
})

test('S27 a set whose captions lack a place to read asks for one, once', async ({ page }) => {
  for (const answer of ['Add to every caption', 'Skip']) {
    await openChapter(page)
    await mark(page, LINE)
    await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
    await page.getByRole('link', { name: 'Set', exact: true }).filter({ visible: true }).click()
    const ask = page.locator('.where-form')
    await expect(page.getByRole('button', { name: 'Fill my set' })).toBeVisible()
    await expect(ask).toHaveCount(0)
    await page.getByRole('button', { name: 'Fill my set' }).click()
    const field = ask.getByLabel('None of these posts says where to read the book. Where is it?')
    await expect(field).toBeVisible()
    await sound(page, 'where to read')
    if (isPhone(page)) for (const c of await ask.locator('input, button').all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    await expect(ask.getByRole('button', { name: 'Add to every caption' })).toBeDisabled()
    if (answer !== 'Skip') await field.fill('orlafinch.com')
    await ask.getByRole('button', { name: answer }).click()
    await expect(ask).toHaveCount(0)
    for (const n of [1, 2]) {
      await page.getByRole('button', { name: new RegExp(`^Post ${n}:`) }).click()
      if (answer === 'Skip') await expect(page.getByLabel('Caption')).not.toHaveValue(/orlafinch/)
      else await expect(page.getByLabel('Caption')).toHaveValue(/orlafinch\.com/)
    }
    await page.waitForTimeout(1000)
    await page.reload()
    await expect(page.getByLabel('Caption')).toBeVisible()
    await expect(ask).toHaveCount(0)
    await page.goto('#/')
  }
})

test('S32 work is there after a reload, a backup restores it, and delete everything empties it', async ({ page, browser }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  await page.goto('#/shelf')
  const file = await bytesOf(await download(page, 'Back up'))

  const other = await browser.newContext({ viewport: page.viewportSize()!, baseURL: APP })
  const fresh = await other.newPage()
  await fresh.goto('#/shelf')
  await fresh.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: Buffer.from(file) })
  await expect(fresh.getByText('1 book restored.')).toBeVisible()
  await expect(fresh.getByRole('link', { name: 'The Keeper’s Light' })).toBeVisible()
  await fresh.getByLabel('Choose a backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: Buffer.from('not a backup') })
  await expect(fresh.getByRole('alert')).toBeVisible()
  await other.close()

  await page.goto('#/settings')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.getByRole('button', { name: 'Delete it all' }).click()
  await expect(page.getByText('Everything was deleted from this browser.')).toBeVisible()
  await page.goto('#/shelf')
  await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible()
  const left = await page.evaluate(async () => {
    const out: string[] = []
    for (const d of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(d.name!); r.onsuccess = () => ok(r.result) })
      for (const s of db.objectStoreNames) { const n = await new Promise<number>((ok) => { const r = db.transaction(s).objectStore(s).count(); r.onsuccess = () => ok(r.result) }); if (n) out.push(`${s} ${n}`) }
      db.close()
    }
    return [...out, ...Object.keys(localStorage), ...Object.keys(sessionStorage)]
  })
  expect(left).toEqual([])
})

test('S37 S38 every screen passes the accessibility check, with big enough controls', async ({ page }) => {
  for (const p of ['/', '/shelf', '/how', '/settings', '/nothing', '/book/none/lines']) {
    await visit(page, p)
    // One spelling all through the app: "color" and "license".
    expect(await page.locator('body').innerText(), p).not.toMatch(/licence|colour/i)
    await sound(page, p)
    if (isPhone(page)) expect.soft(await smallTaps(page), `${p}: under 44 px where a tap lands`).toEqual([])
  }
  await page.goto('#/')
  await page.getByRole('button', { name: 'Try it with Jane Eyre' }).click()
  await expect(page.getByRole('heading', { name: '3 lines' })).toBeVisible()
  for (const s of ['lines', 'look', 'pieces', 'set']) {
    await visit(page, `/book/sample-jane/${s}`)
    await expect(preview(page)).toHaveAttribute('data-drawn', /\d/)
    await sound(page, s)
    if (isPhone(page)) {
      // A word of a sentence is as wide as it is long. It must be 44 px high, and at least the 24 px that WCAG 2.5.8 asks for.
      expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.word')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 24 }).map((e) => e.textContent)), `${s}: words too small to press`).toEqual([])
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button:not(.word), select, a.btn, .choice-row label, input:not(.hide):not([type=radio]):not([type=checkbox])')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.classList.contains('link') && (r.height < 43.5 || r.width < 43.5) }).map((e) => `${e.className} ${e.textContent!.slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`))
      expect(small, `${s}: controls under 44 px`).toEqual([])
      expect.soft(await smallTaps(page), `${s}: under 44 px where a tap lands`).toEqual([])
    }
  }
  for (const kind of ['Conversation', 'Tropes', 'Series']) {
    await visit(page, '/book/sample-jane/pieces')
    await page.getByRole('radio', { name: kind }).check()
    await sound(page, kind)
    if (isPhone(page)) expect.soft(await smallTaps(page), `${kind}: under 44 px where a tap lands`).toEqual([])
  }
})

const step = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true }).click()

test('S20 S21 S26 one idea is one post, however often its words are changed, and only a press puts it in the set', async ({ page }) => {
  test.setTimeout(240_000)
  const posts = (n: number) => expect(page.locator('.run li')).toHaveCount(n)
  const hook = page.getByLabel('Opening hook, in your own words')
  const add = page.getByRole('button', { name: 'Add to the set' })
  const inSet = page.getByText('In your set.')
  const outOfSet = page.getByText('This post is out of your set for now.')
  await openChapter(page)
  await mark(page, 'The lamp came on by itself at midnight')
  await mark(page, '“You left without a word,” he said.')
  await expect(page.getByRole('heading', { name: '2 lines' })).toBeVisible()
  await step(page, 'Pieces')

  // Words typed and wiped, and a typo put right, before anything is added.
  await page.getByRole('radio', { name: 'Tropes' }).check()
  await hook.pressSequentially('Oops', { delay: 30 })
  await expect(add).toBeVisible()
  await hook.fill('')
  await expect(page.getByText(/^Pick up to five tropes/)).toBeVisible()
  await hook.fill('She came for teh money.')
  await expect(inSet).toHaveCount(0)
  await step(page, 'Set')
  await posts(0)
  await expect(page.getByText(/^A trope piece you made is not in this set: She came for teh money/)).toBeVisible()
  // It waits as it was left, also after the page is loaded again.
  await page.waitForTimeout(1200)
  await page.reload()
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Tropes' }).check()
  await expect(hook).toHaveValue('She came for teh money.')
  await page.getByRole('radio', { name: 'Carousel' }).check()
  await page.getByRole('radio', { name: 'Video' }).check()
  await add.click()
  await expect(inSet).toBeVisible()

  // Wiped and typed again in the set: the same post, in the same place.
  await page.getByRole('radio', { name: 'One line' }).check()
  await add.click()
  await step(page, 'Set')
  await posts(2)
  await page.locator('.run button').first().click()
  await page.getByRole('button', { name: 'Change it' }).click()
  await hook.fill('')
  await expect(outOfSet).toBeVisible()
  await sound(page, 'a post without words')
  await hook.pressSequentially('She came for the money.', { delay: 20 })
  await expect(inSet).toBeVisible()
  await step(page, 'Set')
  await posts(2)
  await expect(page.getByRole('button', { name: /^Post 1: Tropes, video\. She came for the money\.$/ })).toBeVisible()

  // A conversation changed three times is one conversation.
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Conversation' }).check()
  const first = page.getByRole('checkbox', { name: /You left without/ })
  if (!(await first.isChecked())) await first.check()
  await page.getByRole('button', { name: 'Add the next paragraph' }).click()
  await add.click()
  await expect(inSet).toBeVisible()
  await page.getByRole('checkbox', { name: /I left you every word/ }).uncheck()
  await expect(outOfSet).toBeVisible()
  await page.getByRole('checkbox', { name: /I left you every word/ }).check()
  await expect(inSet).toBeVisible()
  await page.getByRole('checkbox', { name: /The lamp came on/ }).check()
  await first.uncheck()
  await expect(inSet).toBeVisible()
  await step(page, 'Set')
  await posts(3)
  await expect(page.getByRole('button', { name: /^Post 3: Conversation, video\. 2 lines, from “I left you/ })).toBeVisible()
  await expect(page.getByText(/not in this set/)).toHaveCount(0)

  const zip = unzipSync(await bytesOf(await download(page, 'Download the set')))
  const said = strFromU8(zip['captions.txt']!)
  expect(said).toContain('She came for the money.')
  expect(said).not.toMatch(/teh|Oops/)
  expect(Object.keys(zip).filter((n) => /\.(?:mp4|png)$/.test(n))).toHaveLength(3)

  // Another one is asked for. The one in the set stays.
  await step(page, 'Pieces')
  await page.getByRole('radio', { name: 'Tropes' }).check()
  await expect(hook).toHaveValue('')
  await page.getByRole('button', { name: 'Slow burn', exact: true }).click()
  await add.click()
  await page.getByRole('button', { name: 'Start another' }).click()
  await expect(hook).toHaveValue('')
  await expect(page.getByText(/^Pick up to five tropes/)).toBeVisible()
  await step(page, 'Set')
  await posts(4)
})
