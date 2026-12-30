import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Download, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { wordChapter } from '../files.ts'

/** Every test fails if the page throws, or prints an error of its own. One test asks for example.com to see it refused, and the browser reports that. */
export const test = base.extend<{ quiet: void }>({
  quiet: [async ({ page }, use) => {
    const heard: string[] = []
    page.on('pageerror', (e) => heard.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|https:\/\/example\.com\//.test(m.text())) heard.push(m.text()) })
    await use()
    expect(heard, 'errors on the page').toEqual([])
  }, { auto: true }],
})
export { expect }

/** Where the built app is served: a folder of its own, as on GitHub Pages. */
export const APP = 'http://localhost:4352/pullquill/'
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const isPhone = (page: Page) => page.viewportSize()!.width < 600

export async function openFile(page: Page, name = 'keepers-light.docx', bytes: Uint8Array = wordChapter(), mimeType = DOCX) {
  if (!page.url().endsWith('/shelf')) await page.goto('#/shelf')
  await page.getByLabel('Choose a manuscript').first().setInputFiles({ name, mimeType, buffer: Buffer.from(bytes) })
}
export async function openChapter(page: Page) {
  await openFile(page)
  await page.waitForURL('**/lines')
  await expect(page.locator('.page')).toBeVisible()
}

/** Where the letters are on the screen, after bringing them into view. */
export async function spot(page: Page, words: string, end = false) {
  const find = () => page.evaluate(([w, e]) => {
    for (const p of document.querySelectorAll<HTMLElement>('.page > *')) {
      const at = p.textContent!.indexOf(w as string)
      if (at < 0) continue
      p.scrollIntoView({ block: 'center' })
      const want = e ? at + (w as string).length - 1 : at
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      let n = 0
      while (walk.nextNode()) {
        const t = walk.currentNode as Text
        if (want < n + t.length) {
          const r = document.createRange()
          r.setStart(t, want - n)
          r.setEnd(t, want - n + 1)
          const b = r.getBoundingClientRect()
          return { x: b.left, y: b.top + b.height / 2, w: b.width }
        }
        n += t.length
      }
    }
    return null
  }, [words, end] as const)
  await expect.poll(find, { message: `on the page: ${words}` }).not.toBeNull()
  await page.waitForTimeout(120)
  const r = await find()
  if (!r) throw new Error(`not on the page: ${words}`)
  return end ? { x: r.x + r.w - 1, y: r.y } : { x: r.x + 1, y: r.y }
}

/** Marks from the first letter to the last: a drag on a computer, two taps on a phone. */
export async function mark(page: Page, words: string) {
  if (isPhone(page)) {
    const a = await spot(page, words)
    await page.touchscreen.tap(a.x + 2, a.y)
    await expect(page.getByText('Now tap the last word.')).toBeVisible()
    const b = await spot(page, words, true)
    await page.touchscreen.tap(b.x - 2, b.y)
  } else {
    const a = await spot(page, words)
    const b = await spot(page, words, true)
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
    await page.mouse.move(b.x, b.y, { steps: 4 })
    await page.mouse.up()
  }
}

export const preview = (page: Page) => page.getByRole('img', { name: /^Preview/ }).last()

/** On a phone the full preview opens over the page. */
export async function toStage(page: Page) {
  if (isPhone(page) && page.url().endsWith('/lines')) await page.getByRole('button', { name: 'Get it' }).click()
}

export async function download(page: Page, button: string | RegExp): Promise<Download> {
  const [d] = await Promise.all([
    page.waitForEvent('download', { timeout: 90_000 }),
    page.getByRole('button', { name: button }).click(),
  ])
  return d
}
export const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!))

/** Pictures and previews that are not drawn in the shape of their file, by more than one part in a hundred. */
export const squeezed = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLCanvasElement | HTMLImageElement | HTMLVideoElement>('canvas, img, video')].flatMap((e) => {
  const [w, h] = e instanceof HTMLCanvasElement ? [e.width, e.height] : e instanceof HTMLImageElement ? [e.naturalWidth, e.naturalHeight] : [e.videoWidth, e.videoHeight]
  const box = { w: e.offsetWidth, h: e.offsetHeight }
  // A picture that has not come into view yet is not drawn. Its box is a whole number of pixels, so a small one is given one.
  if (!e.checkVisibility() || !w || !h || (e instanceof HTMLCanvasElement && w === 300 && h === 150)) return []
  const off = Math.abs(box.w - (box.h * w) / h)
  return off > Math.max(1, box.w * 0.01) ? [`${e.tagName} in ${e.closest('[class]:not(canvas, img, video)')?.className}: ${box.w} x ${box.h} for ${w} x ${h}`] : []
}))

/** Text that runs off the side of the window. A strip that is meant to be swiped sideways is no fault, and neither is text cut with dots. */
export const offSide = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')].flatMap((e) => {
  const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim())
  if (!texts.length || e.closest('.hide, .scroll-x, .run, .looks, .home-looks ul, .home-set ol') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return []
  return texts.flatMap((t) => {
    const words = document.createRange()
    words.selectNode(t)
    const box = (getComputedStyle(e).textOverflow === 'ellipsis' ? e : words).getBoundingClientRect()
    return box.width < 2 || (box.right <= innerWidth + 1 && box.left >= -1) ? [] : [`${e.tagName}.${e.className} from ${Math.round(box.left)} to ${Math.round(box.right)}: ${t.textContent!.trim().slice(0, 50)}`]
  })
}))

/**
 * Controls a thumb can miss: where a tap really lands on them is under 44 px high, or under 44 px wide.
 * Words that are a link, or can be pressed one by one, are as wide as they are long, but at least the 24 px of WCAG 2.5.8.
 */
export const smallTaps = (page: Page) => page.evaluate(() => {
  const root = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1) ?? document
  const seen = [...root.querySelectorAll<HTMLElement>('a, button, select, summary, textarea, input:not(.hide), [role=slider]')].filter((e) => !e.matches('.skip, :disabled') && !e.closest('[inert], [aria-hidden=true]') && e.checkVisibility({ opacityProperty: false, visibilityProperty: true }))
  return seen.flatMap((e) => {
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    // A tap on the words beside a box or a round button works too.
    const all = e.closest('label') ?? e
    const box = e.getBoundingClientRect()
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    const lands = (dx: number, dy: number) => { const hit = document.elementFromPoint(x + dx, y + dy); return !!hit && all.contains(hit) }
    const reach = (dx: number, dy: number) => { let n = 0; while (n < 50 && lands(dx * (n + 0.25), dy * (n + 0.25))) n += 0.25; return n }
    const what = `${e.tagName} ${e.className} ${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 40)}`
    if (!lands(0, 0)) return [`${what}: covered`]
    const [w, h] = [reach(-1, 0) + reach(1, 0), reach(0, -1) + reach(0, 1)]
    return h < 43.5 || w < (e.matches('a, .link, .word') ? 24 : 43.5) ? [`${what}: ${w} x ${h}`] : []
  })
})

/** The words "Late in the book" on the strip: cut off at an edge of the screen, or with something of the strip drawn over them. */
export const lateLabel = (page: Page) => page.evaluate(() => {
  const label = document.querySelector('.edge .late b')
  if (!label) return ['no label']
  const r = label.getBoundingClientRect()
  const strip = document.querySelector('.edge')!.getBoundingClientRect()
  const out = r.left < strip.left || r.right > Math.min(innerWidth, strip.right) || r.top < strip.top || r.bottom > strip.bottom ? [`from ${Math.round(r.left)}, ${Math.round(r.top)} to ${Math.round(r.right)}, ${Math.round(r.bottom)}`] : []
  // The strip takes the taps itself, so the paint order is read from what lies at each point.
  const over = [...document.querySelectorAll('.edge .notch')].filter((n) => {
    const m = n.getBoundingClientRect()
    const [x, y] = [(Math.max(m.left, r.left) + Math.min(m.right, r.right)) / 2, (Math.max(m.top, r.top) + Math.min(m.bottom, r.bottom)) / 2]
    if (Math.min(m.right, r.right) <= Math.max(m.left, r.left) || Math.min(m.bottom, r.bottom) <= Math.max(m.top, r.top)) return false
    const here = document.elementsFromPoint(x, y)
    return here.indexOf(n) >= 0 && here.indexOf(n) < here.indexOf(label)
  })
  return [...out, ...over.map(() => 'a chapter mark crosses it')]
})

/** Opens a screen by its address. A new hash loads no page, and React hides the old screen until the next one has come, so this waits for a heading that shows. */
export async function visit(page: Page, path: string) {
  await page.goto(`#${path}`)
  await page.evaluate(() => new Promise<void>((ok) => { requestAnimationFrame(() => requestAnimationFrame(() => ok())) }))
  await expect(page.locator('h1').filter({ visible: true }).first()).toBeAttached()
}

/** No automatic faults, and nothing wider than the window. Colors are measured once everything has finished fading in. */
export async function sound(page: Page, where: string) {
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)).then(() => undefined))
  const r = await new AxeBuilder({ page }).analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(wide, `${where} scrolls sideways`).toBeLessThanOrEqual(0)
  // The window can be still while a part of it moves.
  const parts = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')].filter((e) => !e.matches('.run, .looks, .scroll-x, .home-looks ul, .home-set ol, textarea') && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.tagName}.${e.className} by ${e.scrollWidth - e.clientWidth}`))
  expect(parts, `${where}: a part scrolls sideways`).toEqual([])
  expect(await offSide(page), `${where}: text off the side`).toEqual([])
}

/** Width, height and length, read by the browser's own player. */
export const watch = (page: Page, bytes: Uint8Array, type = 'video/mp4') => page.evaluate(async ([b64, t]) => {
  const v = document.createElement('video')
  v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0))], { type: t! }))
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error(v.error?.message)) })
  return { w: v.videoWidth, h: v.videoHeight, s: v.duration }
}, [Buffer.from(bytes).toString('base64'), type] as const)

export const pngSize = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset); return [v.getUint32(16), v.getUint32(20)] }
