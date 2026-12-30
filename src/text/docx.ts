import { buildChapters, looksLikeHeading, titlePage } from './chapters.ts'
import { ParaBuilder } from './para.ts'
import { OpenError, type Opened, type Para } from './types.ts'
import { unpack, utf8 } from './unpack.ts'
import { walkXml } from './xml.ts'

interface Style {
  heading: boolean
  italic: boolean
  basedOn?: string
}

/** Text inside these is never part of the story. Tracked deletions and the old place of moved text are here too. */
const SKIP = new Set(['w:del', 'w:moveFrom', 'w:instrText', 'w:delText', 'w:delInstrText', 'mc:Fallback', 'w:footnote', 'w:endnote', 'w:comment', 'w:txbxContent', 'w:object', 'w:fldData', 'w:ruby'])

/** The number a page had on the day the file was saved. */
const isPageNumber = (f: { code: string; result: boolean }) => f.result && /^\s*(?:PAGE|PAGEREF|NUMPAGES)\b/i.test(f.code)

const off = (v: string | undefined) => v === '0' || v === 'false' || v === 'off' || v === 'none'

export function readDocx(bytes: Uint8Array): Opened {
  const files = unpack(bytes, (n) => n === 'word/document.xml' || n === 'word/styles.xml' || n === 'docProps/core.xml')
  const xml = utf8(files.get('word/document.xml'))
  if (!xml) throw new OpenError('This is not a Word document we can read. Save it as .docx and try again.')
  const styles = readStyles(utf8(files.get('word/styles.xml')))
  const paras: Para[] = []
  const pageBreaks: number[] = []
  let para = new ParaBuilder()
  let depth = 0
  let heading = false
  let paraItalic = false
  let runItalic: boolean | null = null
  let hidden = false
  let inRun = false
  let inParaProps = false
  let inText = false
  let mergeNext = false
  let revised = false
  /** Fields the text is inside of, such as a page number. The words Word worked out for one come after its middle mark. */
  let fields: { code: string; result: boolean }[] = []
  let inCode = false

  walkXml(xml, {
    open(name, attr) {
      if (name === 'w:del' || name === 'w:ins' || name === 'w:moveTo') revised = true
      if (inParaProps && name === 'w:del') {
        // The paragraph mark itself was deleted, so this paragraph joins the next one.
        mergeNext = true
        depth++
        return
      }
      if (name === 'w:instrText' && !depth) inCode = true
      if (depth || SKIP.has(name)) {
        if (SKIP.has(name)) depth++
        return
      }
      switch (name) {
        case 'w:p':
          if (!mergeNext) {
            para = new ParaBuilder()
            heading = false
            paraItalic = false
          }
          mergeNext = false
          break
        case 'w:pPr': inParaProps = true; break
        case 'w:pStyle': {
          const s = resolve(styles, attr('w:val') ?? '')
          heading ||= s.heading
          paraItalic = s.italic
          break
        }
        case 'w:outlineLvl': if (Number(attr('w:val')) < 3) heading = true; break
        case 'w:pageBreakBefore': if (!off(attr('w:val'))) pageBreaks.push(paras.length); break
        case 'w:r': inRun = true; runItalic = null; hidden = false; break
        case 'w:rStyle': if (inRun && resolve(styles, attr('w:val') ?? '').italic) runItalic = true; break
        case 'w:i': if (inRun) runItalic = !off(attr('w:val')); break
        case 'w:vanish': if (inRun) hidden = !off(attr('w:val')); break
        case 'w:t': inText = true; break
        case 'w:fldSimple': fields.push({ code: attr('w:instr') ?? '', result: true }); break
        case 'w:fldChar': {
          const kind = attr('w:fldCharType')
          if (kind === 'begin') fields.push({ code: '', result: false })
          else if (kind === 'separate' && fields.length) fields.at(-1)!.result = true
          else if (kind === 'end') fields.pop()
          break
        }
        case 'w:tab': if (inRun) para.push(' ', false); break
        case 'w:br':
          if (attr('w:type') === 'page') pageBreaks.push(paras.length + (para.empty ? 0 : 1))
          para.push(' ', false)
          break
        case 'w:cr': para.push(' ', false); break
        case 'w:noBreakHyphen': para.push('-', runItalic ?? paraItalic); break
      }
    },
    close(name) {
      if (name === 'w:instrText') inCode = false
      if (depth) {
        if (SKIP.has(name)) depth--
        return
      }
      if (name === 'w:t') inText = false
      else if (name === 'w:fldSimple') fields.pop()
      else if (name === 'w:pPr') inParaProps = false
      else if (name === 'w:r') inRun = false
      else if (name === 'w:p' && !mergeNext) {
        const p = para.done(heading)
        if (p) paras.push(p)
        para = new ParaBuilder()
        // A page number never runs on into the next paragraph, so one left open by a broken file hides no story.
        fields = fields.filter((f) => !isPageNumber(f))
      }
    },
    text(value) {
      if (inCode && fields.length) fields.at(-1)!.code += value
      if (inText && !depth && !hidden && !fields.some(isPageNumber)) para.push(value, runItalic ?? paraItalic)
    },
  })
  const last = para.done(heading)
  if (last && mergeNext) paras.push(last)
  if (!paras.length) throw new OpenError('This Word file has no text in it.')

  for (const p of paras) if (!p.h && looksLikeHeading(p.t)) p.h = true
  const meta = readCore(utf8(files.get('docProps/core.xml')))
  const top = titlePage(paras)
  return {
    text: buildChapters(top.paras, pageBreaks),
    // What is typed on the page is surer than what Word wrote down about the file.
    title: top.title ?? meta.title,
    author: top.author ?? meta.author,
    notes: revised ? ['This file has tracked changes. It was read as if you accepted them all.'] : [],
  }
}

function readStyles(xml: string): Map<string, Style> {
  const out = new Map<string, Style>()
  let id = ''
  let style: Style = { heading: false, italic: false }
  walkXml(xml, {
    open(name, attr) {
      if (name === 'w:style') {
        id = attr('w:styleId') ?? ''
        style = { heading: /^(heading[1-3]|title)$/i.test(id), italic: false }
      } else if (name === 'w:name') {
        if (/^(heading [1-3]|title|chapter( ?(title|heading|number|name))?)$/i.test(attr('w:val') ?? '')) style.heading = true
      } else if (name === 'w:basedOn') style.basedOn = attr('w:val')
      else if (name === 'w:i') style.italic = !off(attr('w:val'))
    },
    close(name) {
      if (name === 'w:style' && id) out.set(id, style)
    },
  })
  return out
}

function resolve(styles: Map<string, Style>, id: string): Style {
  const own = styles.get(id)
  if (!own) return { heading: /^heading[1-3]$/i.test(id), italic: /^emphasis$/i.test(id) }
  let base = own.basedOn
  let heading = own.heading
  for (let i = 0; base && i < 10 && !heading; i++) {
    const s = styles.get(base)
    heading = s?.heading ?? false
    base = s?.basedOn
  }
  return { heading, italic: own.italic }
}

function readCore(xml: string): { title?: string; author?: string } {
  const out: { title?: string; author?: string } = {}
  let tag = ''
  walkXml(xml, {
    open(name) { tag = name },
    close() { tag = '' },
    text(v) {
      const s = v.trim()
      if (!s) return
      if (tag === 'dc:title') out.title = s
      if (tag === 'dc:creator') out.author = s
    },
  })
  return out
}
