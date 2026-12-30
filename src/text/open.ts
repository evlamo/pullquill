import { readDocx } from './docx.ts'
import { readEpub } from './epub.ts'
import { CODES, readPlain, readTxt, RTF } from './txt.ts'
import { OpenError, type BookText, type Opened } from './types.ts'
import { MAX_FILE } from './unpack.ts'

const NOT_BOOK = 'This is a data or program file, not a book. Open a Word file (.docx), an EPUB or plain text.'

const REFUSED: Record<string, string> = {
  pdf: 'PDF files break words and lines apart, so we can’t promise your exact words. Export a Word file (.docx) or an EPUB instead.',
  doc: 'This is the old Word format. In Word, choose Save As and pick .docx.',
  pages: 'Pages files can’t be opened here. In Pages, choose File, Export To, Word or EPUB.',
  mobi: 'Kindle files can’t be opened here. Export an EPUB or a Word file from the program you write in.',
  azw: 'Kindle files can’t be opened here. Export an EPUB or a Word file from the program you write in.',
  azw3: 'Kindle files can’t be opened here. Export an EPUB or a Word file from the program you write in.',
  kfx: 'Kindle files can’t be opened here. Export an EPUB or a Word file from the program you write in.',
  acsm: 'This is a shop download ticket, not a book. Export an EPUB or a Word file from the program you write in.',
  rtf: RTF,
  html: CODES,
  htm: CODES,
  xhtml: CODES,
  mht: CODES,
  mhtml: CODES,
  xml: CODES,
  tex: CODES,
  json: NOT_BOOK,
  csv: NOT_BOOK,
  js: NOT_BOOK,
  ts: NOT_BOOK,
  css: NOT_BOOK,
  odt: 'OpenDocument files can’t be opened here. Save it as Word (.docx) from the same program.',
  vellum: 'This is a Vellum project. In Vellum, choose Generate Ebooks and open the EPUB it makes.',
  scriv: 'This is a Scrivener project. In Scrivener, choose Compile and pick Word (.docx) or EPUB.',
}

const LOCKED = 'This Word file is locked with a password. Open it in Word, choose File, Info, Protect Document, Encrypt with Password, delete the password there and save the file. Then open it here.'

/** How pictures, videos and sounds begin. A few letters are enough: a file cut short is no book either. */
const MEDIA = [
  /^\xff\xd8/, // JPG
  /^\x89PNG/, /^GIF8/, /^(?:II\*\0|MM\0\*)/, /^8BPS/,
  /^RIFF[^]{4}(?:WEBP|AVI |WAVE)/,
  /^[^]{4}ftyp/, // MP4, MOV, M4A, HEIC and AVIF
  /^\x1a\x45\xdf\xa3/, // WebM and MKV
  /^OggS/, /^ID3[\0-\x0f]/,
]

/** Opens a manuscript. Throws OpenError with a plain message; never changes anything. */
export function openManuscript(name: string, bytes: Uint8Array): Opened {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (bytes.length > MAX_FILE) throw new OpenError('This file is over 50 MB. Books that size are mostly pictures. Export a version without them.')
  if (!bytes.length) throw new OpenError('This file is empty.')
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46])) throw new OpenError(REFUSED.pdf!)
  if (starts(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    // Word puts a locked .docx in the same kind of box as its old format, which keeps its text in a part with this name.
    const locked = hasWide(bytes, 'EncryptedPackage') || (/^doc[xm]$/.test(ext) && !hasWide(bytes, 'WordDocument'))
    throw new OpenError(locked ? LOCKED : REFUSED.doc!)
  }
  const head = String.fromCharCode(...bytes.subarray(0, 12))
  if (MEDIA.some((m) => m.test(head))) throw new OpenError('This is a picture, a video or a sound, not a text file. Open a Word file (.docx), an EPUB or plain text.')
  const refusal = REFUSED[ext]
  if (refusal) throw new OpenError(refusal)
  let opened: Opened
  if (starts(bytes, [0x50, 0x4b])) {
    if (ext === 'epub') opened = readEpub(bytes)
    else if (ext === 'docx' || ext === 'docm') opened = readDocx(bytes)
    else throw new OpenError('We can’t open this kind of file. Open a Word file (.docx), an EPUB or plain text.')
  } else if (ext === 'docx' || ext === 'epub') {
    throw new OpenError('This file is damaged and could not be read. Try saving or exporting it again.')
  } else opened = readTxt(bytes, /^(?:md|markdown|mdown)$/.test(ext))
  checkScript(opened.text)
  return opened
}

export function openPasted(text: string): Opened {
  const opened = readPlain(text)
  checkScript(opened.text)
  return opened
}

const FAR = /[֐-ࣿ぀-ヿ㐀-鿿가-힯฀-๿ऀ-෿]/g

/** True when text uses letters none of our lettering can set. */
export function unsupportedScript(t: string): boolean {
  const far = t.match(FAR)?.length ?? 0
  return far > 0 && far > (t.match(/\p{L}/gu)?.length ?? 0) * 0.2
}

function checkScript(text: BookText): void {
  let sample = ''
  for (const p of text.paras) {
    sample += p.t
    if (sample.length > 20_000) break
  }
  if (unsupportedScript(sample)) throw new OpenError('Pullquill can’t set right-to-left or Asian scripts yet, so this book was not opened.')
}

const starts = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v)

function hasWide(b: Uint8Array, word: string): boolean {
  const first = word.charCodeAt(0)
  outer: for (let i = 0; i <= b.length - word.length * 2; i++) {
    if (b[i] !== first || b[i + 1] !== 0) continue
    for (let k = 0; k < word.length; k++) if (b[i + k * 2] !== word.charCodeAt(k)) continue outer
    return true
  }
  return false
}
