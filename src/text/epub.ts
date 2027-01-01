import { buildChapters, isOther, looksLikeHeading, titlePage } from './chapters.ts'
import { ParaBuilder } from './para.ts'
import { OpenError, type Opened, type Para } from './types.ts'
import { unpack, utf8 } from './unpack.ts'
import { walkXml } from './xml.ts'

const BLOCK = new Set(['p', 'div', 'li', 'blockquote', 'section', 'article', 'td', 'dt', 'dd', 'figcaption', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'aside', 'header', 'footer', 'pre'])
const ITALIC = new Set(['i', 'em', 'cite', 'dfn'])
const SILENT = new Set(['head', 'script', 'style', 'svg', 'math', 'nav', 'rt', 'rp', 'audio', 'video'])
const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'wbr', 'image', 'col'])
const NOT_STORY = /\b(?:frontmatter|backmatter|toc|copyright-page|titlepage|halftitlepage|dedication|acknowledgments|acknowledgements|colophon|imprint|index|landmarks|loi|epigraph|other-credits)\b/
const NOTE = /\b(?:noteref|footnote|footnotes|endnote|endnotes|rearnote|rearnotes|pagebreak)\b/

const local = (name: string) => name.slice(name.indexOf(':') + 1).toLowerCase()

export function readEpub(bytes: Uint8Array): Opened {
  const files = unpack(bytes, (n) => /\.(?:opf|xhtml?|xht|html?|xml|ncx|css|jpe?g|png)$/i.test(n) || /(?:^|\/)[^./]+$/.test(n))
  const container = utf8(files.get('META-INF/container.xml'))
  let opfPath = ''
  walkXml(container, { open(n, a) { if (local(n) === 'rootfile') opfPath ||= a('full-path') ?? '' } })
  const opf = utf8(files.get(opfPath))
  if (!opf) throw new OpenError('This EPUB is damaged: its contents page is missing. Try exporting it again.')
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const items = new Map<string, { href: string; type: string; props: string }>()
  const spine: string[] = []
  let title = ''
  let author = ''
  let coverId = ''
  const skipHrefs = new Set<string>()
  let tag = ''
  walkXml(opf, {
    open(name, a) {
      const n = local(name)
      tag = name.startsWith('dc:') ? n : ''
      if (n === 'item') items.set(a('id') ?? '', { href: resolvePath(base, a('href') ?? ''), type: a('media-type') ?? '', props: a('properties') ?? '' })
      else if (n === 'itemref' && a('linear') !== 'no') spine.push(a('idref') ?? '')
      else if (n === 'meta' && a('name') === 'cover') coverId = a('content') ?? ''
      else if (n === 'reference' && /^(?:cover|toc|title-page|copyright-page|dedication|acknowledgements|colophon)$/.test(a('type') ?? '')) skipHrefs.add(resolvePath(base, a('href') ?? ''))
    },
    close() { tag = '' },
    text(v) {
      if (tag === 'title') title ||= v.trim()
      if (tag === 'creator') author ||= v.trim()
    },
  })
  if (!spine.length) throw new OpenError('This EPUB lists no chapters. Try exporting it again.')
  checkLocks(utf8(files.get('META-INF/encryption.xml')), new Set([...items.values()].filter((i) => /html/.test(i.type)).map((i) => i.href)))

  const navTitles = readNav(files, items)
  const italicClasses = new Set<string>()
  for (const [name, data] of files) {
    if (!/\.css$/i.test(name)) continue
    for (const m of utf8(data).matchAll(/([^{}]*)\{[^}]*font-style\s*:\s*(?:italic|oblique)[^}]*\}/g)) {
      for (const c of m[1]!.matchAll(/\.([\w-]+)/g)) italicClasses.add(c[1]!)
    }
  }

  // A broken reference might be a stray, not a chapter. Name what the file
  // tells us, without guessing a reading position or rejecting the other pages.
  const listed = new Set([...items.values()].map((item) => item.href))
  const unknown = new Set(spine.filter((id) => id && !items.has(id)))
  for (const path of navTitles.keys()) {
    if (path && !listed.has(path) && !path.includes(':')) unknown.add(path)
  }
  const note = unknown.size ? `Not in this EPUB’s file list: ${[...unknown].map((id) => `“${id}”`).join(', ')}. Check for missing chapters.` : ''
  const paras: Para[] = []
  for (const id of spine) {
    const item = items.get(id)
    if (!item || item.props.split(/\s+/).includes('nav') || skipHrefs.has(item.href) || !/html|xml/.test(item.type) || item.type.startsWith('image/')) continue
    if (!files.get(item.href)?.length) throw new OpenError(`This EPUB is missing “${item.href || id}” from its reading order. Export it again, then open the new file.`)
    const page = readPage(utf8(files.get(item.href)), italicClasses)
    if (page.skip || !page.paras.length) continue
    const navTitle = navTitles.get(item.href)
    if (navTitle && isOther(navTitle) && !page.paras.some((p) => p.h && !isOther(p.t))) {
      if (/^(?:contents|table of contents|copyright|title page|cover)/i.test(navTitle)) continue
    }
    if (page.paras[0]!.h && /^(?:contents|table of contents|copyright)/i.test(page.paras[0]!.t)) continue
    if (/^copyright\b|^©/i.test(page.paras[0]!.t) || (page.paras.length < 30 && page.paras.some((p) => /all rights reserved/i.test(p.t)))) continue
    if (!page.paras.some((p) => p.h) && navTitle) paras.push({ t: navTitle, h: true })
    paras.push(...page.paras)
  }
  if (!paras.length) throw new OpenError(note || 'No story text was found in this EPUB.')

  const coverItem = items.get(coverId) ?? [...items.values()].find((i) => i.props.includes('cover-image'))
  const cover = coverItem && /^image\/(?:jpeg|png)$/.test(coverItem.type) ? files.get(coverItem.href) : undefined
  const top = titlePage(paras)
  return {
    text: buildChapters(top.paras),
    title: title || top.title,
    author: author || top.author,
    cover: cover?.length ? { bytes: cover, type: coverItem!.type } : undefined,
    notes: note ? [note] : [],
  }
}

function checkLocks(xml: string, pages: Set<string>): void {
  if (!xml) return
  let locked = false
  walkXml(xml, {
    open(n, a) {
      if (local(n) !== 'cipherreference') return
      const uri = decodeURIComponent(a('URI') ?? '')
      if (pages.has(uri) || /\.x?html?$/i.test(uri)) locked = true
    },
  })
  if (locked) throw new OpenError('This ebook is locked by the shop that sold it. Open the copy you exported from Vellum, Atticus or Word instead.')
}

function readNav(files: Map<string, Uint8Array>, items: Map<string, { href: string; type: string; props: string }>): Map<string, string> {
  const out = new Map<string, string>()
  for (const item of items.values()) {
    const isNav = item.props.includes('nav')
    if (!isNav && !/ncx/.test(item.type)) continue
    const dir = item.href.includes('/') ? item.href.slice(0, item.href.lastIndexOf('/') + 1) : ''
    let href = ''
    let label = ''
    walkXml(utf8(files.get(item.href)), {
      open(n, a) {
        const t = local(n)
        if (t === 'a' && isNav) { href = a('href') ?? ''; label = '' }
        if (t === 'navpoint') label = ''
        if (t === 'content') {
          const src = a('src') ?? ''
          if (!src || src.startsWith('#')) return
          const target = resolvePath(dir, src)
          if (label.trim() && !out.has(target)) out.set(target, label.trim())
        }
      },
      close(n) {
        if (local(n) !== 'a' || !isNav || !href || href.startsWith('#')) return
        const target = resolvePath(dir, href)
        if (label.trim() && !out.has(target)) out.set(target, label.trim())
      },
      text(v) { label += v.replace(/\s+/g, ' ') },
    })
  }
  return out
}

function readPage(xml: string, italicClasses: Set<string>): { paras: Para[]; skip: boolean } {
  const paras: Para[] = []
  let para = new ParaBuilder()
  let silent = 0
  let heading = 0
  let skip = false
  const stack: { name: string; italic: boolean; silent: boolean; heading: boolean }[] = []
  const flush = () => {
    const p = para.done(heading > 0)
    if (p) {
      if (!p.h && looksLikeHeading(p.t)) p.h = true
      paras.push(p)
    }
    para = new ParaBuilder()
  }
  walkXml(xml, {
    open(raw, attr) {
      const name = local(raw)
      if (name === 'br') { para.push(' ', false); return }
      if (VOID.has(name)) { if (name === 'hr') flush(); return }
      const kind = `${attr('epub:type') ?? ''} ${attr('role')?.replace(/doc-/g, '') ?? ''}`
      const cls = (attr('class') ?? '').split(/\s+/)
      const style = attr('style') ?? ''
      if ((name === 'body' || name === 'section') && !stack.some((s) => s.name === 'section') && NOT_STORY.test(kind)) skip = true
      const quiet = SILENT.has(name) || NOTE.test(kind) || attr('hidden') !== undefined || /display\s*:\s*none/.test(style)
      const above = stack.at(-1)?.italic ?? false
      const italic = ITALIC.has(name) || cls.some((c) => italicClasses.has(c)) || /font-style\s*:\s*italic/.test(style) ? true : /font-style\s*:\s*normal/.test(style) ? false : above
      const head = /^h[1-3]$/.test(name)
      if (BLOCK.has(name)) flush()
      if (quiet) silent++
      if (head) heading++
      stack.push({ name, italic, silent: quiet, heading: head })
    },
    close(raw) {
      const name = local(raw)
      if (VOID.has(name)) return
      const at = stack.findLastIndex((s) => s.name === name)
      if (at < 0) return
      if (BLOCK.has(name)) flush()
      for (const s of stack.splice(at)) {
        if (s.silent) silent--
        if (s.heading) heading--
      }
    },
    text(v) { if (!silent) para.push(v, stack.at(-1)?.italic ?? false) },
  })
  flush()
  return { paras, skip }
}

function resolvePath(base: string, href: string): string {
  const clean = decodeSafe(href.split('#')[0]!)
  const out: string[] = []
  for (const part of (base + clean).split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

function decodeSafe(s: string): string {
  try { return decodeURIComponent(s) } catch { return s }
}
