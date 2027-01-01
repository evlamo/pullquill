/** Things that only happen on a phone. */
import type { Page } from '@playwright/test'
import { strToU8 } from 'fflate'
import { CHAPTER } from '../files.ts'
import { download, expect, lateLabel, mark, offSide, openChapter, openFile, smallTaps, sound, spot, test, toStage } from './help.ts'

const LINE = '“I left you every word I had. You never opened the letter.”'
/** A whole book of twelve chapters. */
const NOVEL = Array.from({ length: 12 }, (_, n) => `Chapter ${n + 1}\n\n${CHAPTER.join('\n\n')}\n\nShe counted ${n + 2} lamps on the road that night.`).join('\n\n')
const LATE = 'She counted 13 lamps on the road that night.'
const openNovel = async (page: Page) => {
  await openFile(page, 'novel.txt', strToU8(NOVEL), 'text/plain')
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toBeVisible()
}
const step = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true }).click()

test('a finished file opens the phone’s own share sheet', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: string[] }
    w.shared = []
    Object.assign(navigator, { canShare: (d: ShareData) => !!d.files?.length, share: async (d: ShareData) => { w.shared.push(...d.files!.map((f) => `${f.name} ${f.type} ${f.size > 1000}`)) } })
  })
  await openChapter(page)
  await mark(page, LINE)
  await toStage(page)
  await sound(page, 'full preview')
  await page.getByRole('button', { name: 'Download video' }).click()
  const share = page.getByRole('button', { name: 'Save or share' })
  await expect(share).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await share.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual([expect.stringMatching(/^the-keepers-light_.*\.mp4 video\/mp4 true$/)])
  await expect(page.getByText(/Silent on purpose/)).toBeVisible()
})

test('when the share sheet fails or is closed, the file can still be saved, and so can a whole set', async ({ page }) => {
  test.setTimeout(240_000)
  await page.addInitScript(() => {
    const w = window as unknown as { how: string }
    w.how = 'AbortError'
    Object.assign(navigator, { canShare: (d: ShareData) => !!d.files?.length, share: async () => { throw new DOMException('no', w.how) } })
  })
  const files: string[] = []
  page.on('download', (d) => files.push(d.suggestedFilename()))
  const job = page.locator('.job.finished')
  /** A closed sheet is quiet. A sheet that never opened leads to the plain file. */
  const tries = async (name: RegExp) => {
    const share = page.getByRole('button', { name: 'Save or share' })
    await expect(share).toBeVisible({ timeout: 180_000 })
    files.length = 0
    await page.evaluate(() => { (window as unknown as { how: string }).how = 'AbortError' })
    await share.tap()
    await page.waitForTimeout(300)
    await expect(page.getByRole('button', { name: 'Save the file' })).toHaveCount(0)
    await expect(job).not.toContainText('did not open')
    await page.evaluate(() => { (window as unknown as { how: string }).how = 'NotAllowedError' })
    await share.tap()
    await expect(job).toContainText('Your phone did not open its share sheet. Save the file instead, or try once more.')
    await sound(page, 'after a failed share')
    expect(await smallTaps(page)).toEqual([])
    expect(files).toEqual([])
    const d = await download(page, 'Save the file')
    expect(d.suggestedFilename()).toMatch(name)
    await expect(job).toContainText('Your browser is saving it. Check your downloads.')
    await expect(job).not.toContainText('did not open')
    await job.getByRole('button', { name: 'Close' }).tap()
  }
  await openChapter(page)
  await mark(page, LINE)
  await step(page, 'Pieces')
  await page.locator('.stage .choice-row label').filter({ hasText: 'Carousel' }).tap()
  await page.getByRole('button', { name: 'Download slides' }).tap()
  await tries(/^the-keepers-light_carousel_.*_slides\.zip$/)
  await page.locator('.stage .choice-row label').filter({ hasText: 'Graphic' }).tap()
  await page.getByRole('button', { name: 'Download graphic' }).tap()
  await tries(/^the-keepers-light_graphic_.*\.png$/)
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Download the set' }).tap()
  await tries(/^the-keepers-light_set\.zip$/)
})

test('the page, the preview and the lines never cover each other', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await expect(page.getByRole('heading', { name: '1 line' })).toBeVisible()
  for (const open of [false, true]) {
    if (open) await page.getByRole('button', { name: '1 line' }).click()
    const boxes = await page.evaluate(() => ['.top', '.edge', '.reader', '.drawer', '.dock', '.bottom'].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { s, top: Math.round(r.top), bottom: Math.round(r.bottom) } }))
    boxes.forEach((b, n) => { if (n) expect(b.top, `${b.s} under ${boxes[n - 1]!.s}`).toBeGreaterThanOrEqual(boxes[n - 1]!.bottom - 1); expect(b.bottom - b.top).toBeGreaterThan(40) })
    expect(boxes.at(-1)!.bottom).toBeLessThanOrEqual(844)
  }
})

test('the small preview and its corner are whole while the title form is open, on short phones too', async ({ page }) => {
  await openFile(page, 'no-title.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, LINE)
  await expect(page.locator('.dock .name-form')).toBeVisible()
  for (const [width, height] of [[360, 640], [375, 667], [360, 740], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.evaluate(() => {
      const [bar, thumb, corner, tabs] = ['.dock', '.dock .thumb', '.dock .thumb-full', '.bottom'].map((s) => document.querySelector(s)!.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect, DOMRect]
      return [thumb, corner].every((r) => r.top >= bar.top && r.left >= bar.left && r.right <= bar.right && r.bottom <= Math.min(bar.bottom, tabs.top))
    }), `${width} x ${height}`).toBe(true)
  }
})

test('nothing on Lines covers anything else at any height, with the title form open and the note about a saved file at its fullest', async ({ page }) => {
  test.setTimeout(240_000)
  await openFile(page, 'no-title.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, LINE)
  await toStage(page)
  await download(page, 'Download video')
  const note = page.locator('.job.finished')
  await expect(note).toBeVisible()
  await expect(page.locator('.dock .name-form')).toBeVisible()
  const bad: string[] = []
  let least = Infinity
  const look = async (state: string) => {
    for (let height = 900; height >= 560; height -= 20) {
      await page.setViewportSize({ width: 390, height })
      const boxes = await page.evaluate(() => {
        const step = document.querySelector('.step-lines')!
        step.scrollTop = 0
        const end = step.getBoundingClientRect().bottom
        // What sits in the scrolling part is cut off at its edge, and is reached by scrolling.
        return ['.top', '.edge', '.reader', '.drawer', '.dock', '.jobs', '.bottom'].flatMap((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect()
          return r ? [{ s, top: r.top, bottom: step.querySelector(s) ? Math.min(r.bottom, end) : r.bottom, whole: r.height }] : []
        })
      })
      boxes.forEach((b, n) => { if (n && b.bottom > b.top && b.top < boxes[n - 1]!.bottom - 1) bad.push(`${state}, ${height}: ${b.s} lies ${Math.round(boxes[n - 1]!.bottom - b.top)} px over ${boxes[n - 1]!.s}`) })
      const drawer = boxes.find((b) => b.s === '.drawer')!
      if (height >= 780 && drawer.bottom - drawer.top < 44) bad.push(`${state}, ${height}: only ${Math.round(drawer.bottom - drawer.top)} px of the bar with the lines shows`)
      least = Math.min(least, boxes.find((b) => b.s === '.reader')!.whole)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
  // It stays open while it has the focus, so it can't shrink in the middle of the measuring.
  const hold = () => note.getByRole('button', { name: 'Close' }).focus()
  await hold()
  await expect(note).not.toHaveClass(/slim/)
  await look('full note, title form')
  await page.getByRole('button', { name: '1 line' }).click()
  await hold()
  await look('full note, title form, list open')
  await page.locator('.dock').getByRole('button', { name: 'Skip' }).click()
  await hold()
  await look('full note, list open')
  await expect(note).not.toHaveClass(/slim/)
  await note.getByRole('button', { name: 'Close' }).click()
  await look('no note, list open')
  console.log(`      the book keeps at least ${Math.round(least)} px`)
  expect(bad).toEqual([])
  expect(least).toBeGreaterThanOrEqual(150)
})

test('the note about a saved file fits every phone, and only the name of the file is cut short', async ({ page }) => {
  test.setTimeout(240_000)
  await openFile(page, 'no-title.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, LINE)
  await toStage(page)
  await page.getByRole('dialog').getByLabel('Book title').fill('A Guest of Winter')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  const note = page.locator('.job.finished')
  const look = async (kind: string) => {
    if (await note.evaluate((n) => n.classList.contains('slim'))) await note.getByRole('button', { name: 'More' }).click()
    await note.getByRole('button', { name: 'Close' }).focus()
    for (const [width, height] of [[360, 800], [375, 667], [390, 844], [430, 932]] as const) {
      await page.setViewportSize({ width, height })
      const at = `${kind}, ${width}`
      expect(await offSide(page), at).toEqual([])
      const r = await note.evaluate((n) => {
        const bar = n.closest('.jobs')!
        const name = n.querySelector('.file-name')!
        const size = document.createRange()
        size.selectNode(name.lastChild!)
        const box = (e: Element | Range) => { const { left, right, height } = e.getBoundingClientRect(); return { left, right, height } }
        const cut = [...n.querySelectorAll<HTMLElement>('*:not(.hide)')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className)
        return { sideways: bar.scrollWidth - bar.clientWidth, parts: [...n.querySelectorAll('*')].map((e) => box(e).right), clip: name.querySelector('.clip')!.textContent, close: box(n.querySelector('button:last-of-type')!), name: box(name.querySelector('.clip')!), size: { ...box(size), text: size.toString() }, cut }
      })
      expect(r.sideways, at).toBeLessThanOrEqual(0)
      expect(Math.max(...r.parts), at).toBeLessThanOrEqual(width)
      expect(r.size.text, at).toMatch(/^[\d.,]+ [KM]B$/)
      expect(r.size.right, at).toBeLessThanOrEqual(width - 16)
      expect(r.name.right - r.name.left, at).toBeGreaterThan(120)
      expect(r.cut, at).toEqual(['clip'])
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
  await download(page, 'Download video')
  await expect(note).toContainText('Silent on purpose. Add a sound in the app where you post, and check its music rules.')
  await look('video')
  await note.getByRole('button', { name: 'Close' }).click()
  await page.goto(page.url().replace('/lines', '/pieces'))
  await page.getByRole('radio', { name: 'Graphic' }).check({ force: true })
  await download(page, 'Download graphic')
  await look('graphic')
})

test('Undo ends at the opened book, and what went away comes back by touch', async ({ page }) => {
  await openFile(page, 'no-title.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  const count = (n: number) => expect(page.locator('.drawer-toggle')).toContainText(n === 1 ? '1 line' : `${n} lines`)
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).first()
  // Opening the book is no step.
  await expect(undo).toBeDisabled()
  await mark(page, LINE)
  await mark(page, 'The lamp came on by itself at midnight')
  await count(2)
  await page.locator('.dock').getByLabel('Book title').fill('The Hat')
  await page.locator('.dock').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.book-title')).toContainText('The Hat')
  let taps = 0
  while (await undo.isEnabled()) { await undo.tap(); taps++ }
  expect(taps).toBe(3)
  await count(0)
  await expect(page.locator('.page')).toBeVisible()
  for (let n = 0; n < taps; n++) await page.getByRole('button', { name: 'Redo', exact: true }).tap()
  await count(2)
  await expect(page.locator('.book-title')).toContainText('The Hat')
  // Deleted, brought back, and deleted again by Redo while the book is on the screen.
  await page.locator('.home-link').click()
  await page.waitForURL('**/shelf')
  await page.getByRole('button', { name: /^Delete/ }).click()
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap()
  await page.locator('.book-row h2 a, .book-row .book-cover').first().click()
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Redo', exact: true }).first().tap()
  await expect(page.getByRole('heading', { name: 'This book is not here' })).toBeVisible()
  await sound(page, 'a missing book')
  await page.getByRole('button', { name: 'Bring it back' }).tap()
  await count(2)
  await expect(page.locator('.book-title')).toContainText('The Hat')
})

test('a late line is asked about above every Download, with the way to clear it', async ({ page }) => {
  await openNovel(page)
  await mark(page, LATE)
  const ask = page.getByText('Late in the book. Could it spoil anything?')
  for (const form of [true, false]) {
    if (!form) { await toStage(page); await page.getByRole('dialog').getByRole('button', { name: 'Skip' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click() }
    for (const [width, height] of [[390, 844], [375, 667], [320, 640]] as const) {
      await page.setViewportSize({ width, height })
      await toStage(page)
      await expect(ask).toHaveCount(1)
      const [a, b] = [(await ask.boundingBox())!, (await page.getByRole('button', { name: 'Download video' }).boundingBox())!]
      expect(a.y + a.height, `${width}: the question stands above Download`).toBeLessThanOrEqual(b.y)
      if (height === 844) expect(b.y + b.height, `${width}: Download is in sight`).toBeLessThanOrEqual(height)
      await sound(page, `late line, ${width}`)
      expect(await smallTaps(page), `late line, ${width}`).toEqual([])
      if (width === 390) await page.screenshot({ path: `shots/10-p-late-sheet-${form ? 'form' : 'named'}.png` })
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await step(page, 'Set')
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await expect(ask).toBeVisible()
  await sound(page, 'late post')
  await step(page, 'Pieces')
  await expect(ask).toBeVisible()
  await page.getByRole('button', { name: 'It gives nothing away' }).tap()
  await expect(ask).toHaveCount(0)
  await step(page, 'Lines')
  await toStage(page)
  await expect(page.getByRole('button', { name: 'Download video' })).toBeVisible()
  await expect(ask).toHaveCount(0)
})

test('“Late in the book” is whole on every phone, and no chapter mark crosses it', async ({ page }) => {
  await openNovel(page)
  await mark(page, LATE)
  await page.locator('.dock').getByRole('button', { name: 'Skip' }).click()
  for (const screen of ['Lines', 'Set']) {
    if (screen === 'Set') { await step(page, 'Set'); await page.getByRole('button', { name: 'Fill my set' }).click() }
    for (const width of [320, 344, 360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await lateLabel(page), `${screen}, ${width}`).toEqual([])
      expect(await offSide(page), `${screen}, ${width}`).toEqual([])
    }
    await page.screenshot({ path: `shots/10-p-late-label-${screen.toLowerCase()}.png` })
  }
})

test('every note in the dark bar can be read', async ({ page }) => {
  test.setTimeout(120_000)
  const TALE = 'Chapter One\n\n“Then I’ll row slower,” he said, “until you learn to swim or learn to like me.”\n\nThe rain went on.\n\nCome home before dark.\n\nChapter Two\n\nNobody found the hat.\n\nThe rain went on.'
  await openFile(page, 'hat.txt', strToU8(TALE), 'text/plain')
  await page.waitForURL('**/lines')
  const bar = page.locator('.dock')
  const row = page.locator('.line-list > li.on')
  const says = async (note: RegExp) => { await expect(bar).toContainText(note); await sound(page, `the bar with ${note.source}`) }
  await expect(bar).toContainText('Tap the first word')
  await sound(page, 'the bar with nothing marked')
  await mark(page, 'learn to swim or learn to like me.”')
  await sound(page, 'the bar with the title form')
  await bar.getByRole('button', { name: 'Skip' }).click()
  await says(/Opening quotation mark added\./)
  await page.screenshot({ path: 'shots/10-p-bar-added.png' })
  await page.locator('.drawer-toggle').click()
  await row.getByText('Show in capitals').click()
  await says(/Shown in capitals\./)
  await page.locator('.drawer-toggle').click()
  await mark(page, 'The rain went on.')
  await says(/Place 1 of 2 in the book\./)
  await mark(page, 'Nobody found the hat.')
  await page.locator('.drawer-toggle').click()
  await row.getByRole('button', { name: 'Retype it' }).click()
  await page.getByLabel('The words for this piece').fill('Nobody ever found the hat.')
  await page.getByRole('button', { name: 'Use these words' }).click()
  await says(/Your wording\./)
  await page.locator('.drawer-toggle').click()
  await mark(page, 'Come home before dark.')
  await page.getByRole('button', { name: /Edit the details/ }).click()
  await page.getByRole('dialog').locator('input[type=file]').last().setInputFiles({ name: 'v2.txt', mimeType: 'text/plain', buffer: Buffer.from(TALE.replace('before dark', 'before the dark')) })
  await expect(page.getByRole('dialog')).toContainText('Come home before dark.')
  await page.keyboard.press('Escape')
  await says(/Come home before dark\.\s*Changed in the new edition\. Mark it again to use it\./)
  await page.screenshot({ path: 'shots/10-p-bar-changed.png' })
})

test('a tap finds every control in the notes, the dialogs and the open list too', async ({ page }) => {
  test.setTimeout(180_000)
  const fits = async (where: string) => expect.soft(await smallTaps(page), `${where}: under 44 px where a tap lands`).toEqual([])
  const close = () => page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await openChapter(page)
  await mark(page, '“Watch me,” she said')
  await mark(page, 'The lamp came on by itself at midnight')
  await page.locator('.drawer-toggle').click()
  await fits('the open list')
  await page.getByRole('button', { name: 'Remove this line' }).last().click()
  const undo = (await page.locator('.toast').getByRole('button', { name: 'Undo' }).boundingBox())!
  expect(Math.min(undo.width, undo.height)).toBeGreaterThanOrEqual(43.5)
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 })
  await page.getByRole('button', { name: 'Show me some lines' }).click()
  await fits('ideas')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await fits('pasting')
  await close()
  await page.getByRole('button', { name: /Edit the details/ }).click()
  await fits('details')
  await close()
  await toStage(page)
  await fits('the full preview')
  await download(page, 'Download video')
  await expect(page.locator('.job.finished')).toBeVisible()
  await fits('the note about a saved file')
  await page.screenshot({ path: 'shots/8-p-note-and-list.png' })
  await page.getByRole('link', { name: 'Set', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Fill my set' }).click()
  await fits('a set of the author’s own')
})

test('the heading over the lines stays on one row, from 1 line to 99', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.getByRole('button', { name: '1 line' }).click()
  const heading = page.getByRole('heading', { name: '1 line' })
  for (const width of [360, 375, 390, 412]) {
    await page.setViewportSize({ width, height: 800 })
    const tall = await heading.evaluate((h) => {
      const old = h.textContent!
      const all = Array.from({ length: 99 }, (_, n) => { h.textContent = `${n + 1} line${n ? 's' : ''}`; return Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)) })
      h.textContent = old
      return all.flatMap((rows, n) => (rows > 1 ? [n + 1] : []))
    })
    expect(tall, `${width}`).toEqual([])
    expect(await offSide(page), `${width}`).toEqual([])
  }
})

test('on the narrowest phones the buttons over the lines never touch and are never cut off, from 1 line to 999', async ({ page }) => {
  // A book with no title yet, so the form is open and the list has the least room.
  await openFile(page, 'no-title.txt', strToU8(`Chapter One\n\n${CHAPTER.join('\n\n')}`), 'text/plain')
  await page.waitForURL('**/lines')
  await mark(page, LINE)
  const heading = page.getByRole('heading', { name: '1 line' })
  await expect(heading).toBeVisible()
  await expect(page.locator('.dock .name-form')).toBeVisible()
  for (const width of [320, 330, 340, 360, 375, 389, 390, 412]) for (const height of [600, 640, 844]) for (const count of ['1 line', '12 lines', '99 lines', '999 lines']) {
    await page.setViewportSize({ width, height })
    const faults = await heading.evaluate((h, count) => {
      const old = h.textContent!
      h.textContent = count
      const head = document.querySelector<HTMLElement>('.drawer > header')!
      head.scrollIntoView({ block: 'nearest' })
      const boxes = [...head.children].map((e) => ({ e, name: e.textContent!.trim(), r: e.getBoundingClientRect() }))
      const out = boxes.flatMap((a, n) => boxes.slice(n + 1).flatMap((b) => (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5 ? [`${a.name} and ${b.name}`] : [])))
      for (const { e, name, r } of boxes) {
        if (r.left < 0 || r.right > innerWidth || r.height < 44) out.push(`${name} from ${Math.round(r.left)} to ${Math.round(r.right)}, ${Math.round(r.height)} high`)
        // A tap lands on it from its top to its bottom.
        for (const y of [r.top + 2, r.bottom - 2]) if (!e.contains(document.elementFromPoint(r.left + r.width / 2, y))) out.push(`${name} is covered at ${Math.round(y - r.top)} px of ${Math.round(r.height)}`)
      }
      // In one row from 390 px, and in two under it, whatever the count, so the room kept for it is always right.
      const rows = new Set(boxes.map((b) => Math.round(b.r.top))).size
      if (rows !== (innerWidth < 390 ? 2 : 1)) out.push(`${rows} rows`)
      h.textContent = old
      return out
    }, count)
    expect(faults, `${width} x ${height}, ${count}`).toEqual([])
    expect(await offSide(page), `${width} x ${height}`).toEqual([])
  }
})

test('the note after a download leaves the chapter of the line in sight on the narrowest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('./')
  await page.getByRole('button', { name: 'Try it with Jane Eyre' }).first().click()
  await page.waitForURL('**/lines')
  await toStage(page)
  await download(page, 'Download video')
  await expect(page.locator('.job.finished')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.dock .stamp')).toContainText('Chapter')
  await expect(page.locator('.dock .stamp')).toBeInViewport({ ratio: 1 })
})

test('the bar for marking by touch fits the narrowest phones', async ({ page }) => {
  await openChapter(page)
  for (const width of [320, 340, 360, 375, 390]) {
    await page.setViewportSize({ width, height: 700 })
    const at = await spot(page, LINE)
    await page.touchscreen.tap(at.x + 2, at.y)
    const bar = page.locator('.reader-bar')
    await expect(bar).toContainText('Now tap the last word.')
    const faults = await bar.evaluate((b) => {
      const boxes = [...b.children].map((e) => ({ name: e.textContent!.trim(), r: e.getBoundingClientRect() }))
      const out = boxes.flatMap((x, n) => boxes.slice(n + 1).flatMap((y) => (x.r.left < y.r.right && y.r.left < x.r.right && x.r.top < y.r.bottom && y.r.top < x.r.bottom ? [`${x.name} and ${y.name}`] : [])))
      const all = b.getBoundingClientRect()
      return [...out, ...boxes.flatMap((x) => (x.r.left < all.left || x.r.right > all.right ? [`${x.name} from ${Math.round(x.r.left)} to ${Math.round(x.r.right)}`] : [])), ...(all.left < 0 || all.right > innerWidth ? [`the bar from ${all.left} to ${all.right}`] : [])]
    })
    expect(faults, `${width}`).toEqual([])
    expect(await offSide(page), `${width}`).toEqual([])
    expect(await smallTaps(page), `${width}`).toEqual([])
    await bar.getByRole('button', { name: 'Cancel' }).tap()
    await expect(bar).toHaveCount(0)
  }
})

test('two links in one paragraph each take the taps on their own words, on the narrowest phones too', async ({ page }) => {
  for (const width of [320, 340, 360, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('#/how')
    const wrong = await page.evaluate(() => [...document.querySelectorAll('p')].flatMap((p) => {
      const links = [...p.querySelectorAll<HTMLElement>(':scope > a, :scope > .link')]
      if (links.length < 2) return []
      return links.flatMap((l) => {
        l.scrollIntoView({ block: 'center', behavior: 'instant' })
        const r = l.getBoundingClientRect()
        // From the top of its letters to the bottom of them.
        return [2, r.height / 2, r.height - 2].flatMap((dy) => { const hit = document.elementFromPoint(r.left + r.width / 2, r.top + dy); return hit === l ? [] : [`${l.textContent} at ${Math.round(dy)} px: ${hit?.textContent?.slice(0, 20)}`] })
      })
    }))
    expect(wrong, `${width}`).toEqual([])
    expect(await page.locator('p:has(> a ~ a)').count(), 'a paragraph with two links').toBeGreaterThan(0)
  }
})

test('“Get it” shows the form, the video and Download together, before the book has a name', async ({ page }) => {
  for (const [name, text] of [['no-title.txt', `Chapter One\n\n${CHAPTER.join('\n\n')}`], ['word', '']] as const) {
    if (text) { await openFile(page, name, strToU8(text), 'text/plain'); await page.waitForURL('**/lines') } else await openChapter(page)
    await mark(page, LINE)
    await page.getByRole('button', { name: 'Get it' }).click()
    const box = page.getByRole('dialog')
    await expect(box.getByRole('button', { name: 'Download video' })).toBeEnabled()
    // Nothing is scrolled here: these are the places on the screen as it opens.
    const at = await box.evaluate((d) => Object.fromEntries([['form', '.name-form'], ['title', '.name-form input'], ['video', '.screen canvas'], ['bar', '.transport'], ['get', '.get .btn']].map(([k, s]) => { const r = d.querySelector(s!)!.getBoundingClientRect(); return [k, { top: r.top, bottom: r.bottom, h: r.height }] })))
    const height = page.viewportSize()!.height
    expect(at.form!.h, 'the form is one small block').toBeLessThan(130)
    for (const [k, r] of Object.entries(at)) { expect(r.top, k).toBeGreaterThanOrEqual(0); expect(r.bottom, k).toBeLessThanOrEqual(height) }
    expect(at.video!.top).toBeGreaterThanOrEqual(at.form!.bottom)
    expect(at.video!.h).toBeGreaterThan(260)
    expect(at.get!.top).toBeGreaterThan(at.video!.bottom)
    await sound(page, 'full preview with the title form')
    await box.getByLabel('Book title').fill('The Harbor Wall')
    await box.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(box.locator('.name-form')).toHaveCount(0)
    await expect(box.getByRole('button', { name: 'Download video' })).toBeInViewport({ ratio: 1 })
    await page.goto('#/shelf')
  }
})

test('the first pages name the phone, not a computer', async ({ page }) => {
  await page.goto('#/')
  await expect(page.getByText(/your book never leaves this phone\./)).toBeVisible()
  await page.goto('#/shelf')
  await expect(page.getByText(/It stays on this phone\./)).toBeVisible()
})

test('a word of 80 letters wraps in its column, and all four buttons can be used', async ({ page }) => {
  const long = `N${'o'.repeat(78)}!`
  await openFile(page, 'long.txt', strToU8(`Chapter One\n\n“${long}”\n\nThe lamp came on.`), 'text/plain')
  await page.waitForURL('**/lines')
  await page.getByRole('button', { name: 'Paste lines' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(long)
  await page.getByRole('button', { name: 'Find them in my book' }).click()
  for (const s of ['Pieces', 'Set', 'Look', 'Lines']) { await page.getByRole('link', { name: s, exact: true }).filter({ visible: true }).click(); await sound(page, `long word, ${s}`) }
  await page.getByRole('link', { name: 'Pieces', exact: true }).filter({ visible: true }).click()
  for (const k of ['Conversation', 'Tropes', 'Series', 'One line']) { await page.locator('.pick .choice-row label').filter({ hasText: k }).tap(); await expect(page.getByRole('radio', { name: k })).toBeChecked() }
})

test('the full preview keeps its picture, controls and button apart', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await toStage(page)
  await page.waitForTimeout(400)
  const tops = await page.getByRole('dialog').evaluate((d) => ['.name-form', '.screen canvas', '.transport', '.look-switch', '.get'].map((s) => { const r = d.querySelector(s)!.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] }))
  tops.forEach((t, n) => { if (n) expect(t[0]).toBeGreaterThanOrEqual(tops[n - 1]![1]!) })
})

test('a small preview stays in sight while choosing, and steps aside for the large one', async ({ page }) => {
  await openChapter(page)
  await mark(page, LINE)
  await page.getByRole('link', { name: 'Pieces', exact: true }).filter({ visible: true }).click()
  await page.locator('.pick .choice-row label').filter({ hasText: 'Tropes' }).tap()
  for (const t of ['Slow burn', 'Rebellion', 'Heist']) {
    await page.getByRole('button', { name: t, exact: true }).tap()
    const large = page.locator('.stage .screen canvas')
    const little = page.locator('.peek .thumb canvas')
    await expect.poll(async () => { const seen = await large.evaluate((c) => { const r = c.getBoundingClientRect(); return (Math.min(innerHeight - 60, r.bottom) - r.top) / r.height }); return seen > 0.35 || (await little.isVisible()) }, { message: `a preview shows after ${t}` }).toBe(true)
  }
  await page.locator('.step').evaluate((s) => { s.scrollTop = 0 })
  const thumb = page.getByRole('button', { name: 'Go to the large preview' })
  await expect(thumb).toBeVisible()
  await expect(page.locator('.peek .thumb canvas')).toHaveAttribute('data-drawn', /\d/)
  const [dock, bottom] = [(await page.locator('.peek').boundingBox())!, (await page.locator('.bottom').boundingBox())!]
  expect(dock.y + dock.height).toBeLessThanOrEqual(bottom.y + 1)
  await sound(page, 'small preview in Pieces')
  await thumb.tap()
  await expect(thumb).toBeHidden()
  await expect(page.locator('.stage .screen canvas')).toBeInViewport({ ratio: 0.9 })
})

test('a phone on its side, or with little room, still shows the book', async ({ page }) => {
  for (const [width, height] of [[390, 480], [480, 320], [320, 256]] as const) {
    await page.setViewportSize({ width, height })
    await openChapter(page)
    await mark(page, LINE)
    await expect(page.locator('.name-form')).toBeVisible()
    await page.locator('.reader').evaluate((r) => r.scrollIntoView({ block: 'nearest' }))
    const seen = await page.evaluate(() => { const [a, b] = ['.step', '.reader'].map((s) => document.querySelector(s)!.getBoundingClientRect()); return Math.min(a!.bottom, b!.bottom) - Math.max(a!.top, b!.top) })
    expect(seen, `${width} x ${height}`).toBeGreaterThanOrEqual(160)
    await sound(page, `${width} x ${height}`)
    await page.goto('#/shelf')
  }
})
