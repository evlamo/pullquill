import { buildChapters, looksLikeHeading, titlePage } from './chapters.ts'
import { fromMarkdown, headingIn, readEmphasis, settingsOf, unhide } from './marks.ts'
import { ParaBuilder } from './para.ts'
import { OpenError, type Opened, type Para } from './types.ts'

export const CODES = 'This is a web page or a file with codes in it, and the codes would end up in your words. Export a Word file (.docx) or an EPUB from the program you write in.'
export const RTF = 'RTF files can’t be opened here. Open it in Word and save it as .docx.'

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export function readTxt(bytes: Uint8Array, markdown = false): Opened {
  const raw = decodeText(bytes)
  const head = raw.slice(0, 4000)
  // Letters no text has. One in a hundred is too many, and so is any handful of the first one.
  const odd = head.match(/[\0-\x08\x0e-\x19\x1b-\x1f]/g)?.length ?? 0
  if (odd > head.length / 100 || head.split('\0').length > 5) throw new OpenError('This is not a text file. Open a Word file (.docx), an EPUB or plain text.')
  return readPlain(raw, markdown)
}

export function readPlain(raw: string, markdown = false): Opened {
  const text = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  if (/^\s*<(?:!doctype|\?xml|html|head|body)\b/i.test(text)) throw new OpenError(CODES)
  if (/^\s*\{\\rtf/.test(text)) throw new OpenError(RTF)
  const { body, title, author } = trimGutenberg(markdown ? fromMarkdown(text) : text)
  const paras: Para[] = []
  for (const block of toBlocks(body)) paras.push(...toParas(block))
  if (!paras.length) throw new OpenError('There is no text in this file.')
  for (const p of paras) if (looksLikeHeading(p.t)) p.h = true
  const top = titlePage(paras)
  const said = markdown ? settingsOf(text) : {}
  return { text: buildChapters(top.paras), title: title ?? said.title ?? top.title, author: author ?? said.author ?? top.author, notes: [] }
}

function trimGutenberg(t: string): { body: string; title?: string; author?: string } {
  const start = /^\*\*\* ?START OF.*?\*\*\*\s*$/m.exec(t)
  if (!start) return { body: t }
  const end = /^\*\*\* ?END OF.*$/m.exec(t)
  const head = t.slice(0, start.index)
  return {
    body: t.slice(start.index + start[0].length, end ? end.index : undefined),
    title: /^Title:\s*(.+)$/m.exec(head)?.[1]?.trim(),
    author: /^Author:\s*(.+)$/m.exec(head)?.[1]?.trim(),
  }
}

/** Splits into paragraphs. Files wrapped at a fixed width have their line ends joined. */
function toBlocks(t: string): string[] {
  const lines = t.split('\n')
  const filled = lines.filter((l) => l.trim())
  const blanks = lines.length - filled.length
  const lengths = filled.map((l) => l.trimEnd().length).sort((a, b) => a - b)
  const longest = lengths[Math.floor(lengths.length * 0.97)] ?? 0
  const middle = lengths[Math.floor(lengths.length * 0.6)] ?? 0
  const wrapped = filled.length > 3 && longest <= 100 && middle >= longest * 0.7 && middle > 40
  if (blanks > filled.length * 0.08 && (wrapped || lengths.at(-1)! <= 100)) return t.split(/\n[ \t]*\n+/)
  if (wrapped && lines.some((l) => /^(?: {2,}|\t)\S/.test(l))) {
    const out: string[] = []
    for (const l of lines) {
      if (!l.trim() || /^(?: {2,}|\t)\S/.test(l) || !out.length) out.push(l)
      else out[out.length - 1] += `\n${l}`
    }
    return out
  }
  return lines
}

/** One paragraph, or more when a line with a heading stands right above or below it. */
function toParas(block: string): Para[] {
  const rows = block.split('\n')
  const at = rows.findIndex((r) => headingIn(r))
  if (at < 0) return [toPara(block)].filter((p) => !!p)
  const head = toPara(headingIn(rows[at]!)!)
  return [toPara(rows.slice(0, at).join('\n')), head && { ...head, h: true as const }, ...toParas(rows.slice(at + 1).join('\n'))].filter((p) => !!p)
}

function toPara(block: string): Para | null {
  // A word split across lines at a hyphen or long dash joins without a space.
  const t = block.trim().replace(/([-—–])[ \t]*\n[ \t]*(?=\S)/g, '$1').replace(/\s+/g, ' ')
  if (!t) return null
  const b = new ParaBuilder()
  for (const s of readEmphasis(t)) b.push(unhide(s.t), s.i)
  return b.done()
}
