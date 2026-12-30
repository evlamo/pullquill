/** A small forgiving reader for the XML inside Word and EPUB files. It yields text and tag names, never HTML. */
export interface XmlHandler {
  open?(name: string, attr: (key: string) => string | undefined): void
  close?(name: string): void
  text?(value: string): void
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '­',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', sbquo: '‚',
  ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  copy: '©', reg: '®', trade: '™', deg: '°', middot: '·', bull: '•', dagger: '†',
  euro: '€', pound: '£', cent: '¢', sect: '§', times: '×', frac12: '½', frac14: '¼', frac34: '¾',
  iexcl: '¡', iquest: '¿', oelig: 'œ', OElig: 'Œ', aelig: 'æ', AElig: 'Æ', szlig: 'ß',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å',
  ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '',
}
const ACCENTS: Record<string, string> = { grave: '̀', acute: '́', circ: '̂', tilde: '̃', uml: '̈' }

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const n = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
    }
    if (name in NAMED) return NAMED[name]!
    const m = /^([A-Za-z])(grave|acute|circ|tilde|uml)$/.exec(name)
    return m ? (m[1]! + ACCENTS[m[2]!]!).normalize('NFC') : whole
  })
}

export function walkXml(xml: string, on: XmlHandler): void {
  let at = 0
  const end = xml.length
  while (at < end) {
    const lt = xml.indexOf('<', at)
    if (lt < 0) {
      on.text?.(decodeEntities(xml.slice(at)))
      return
    }
    if (lt > at) on.text?.(decodeEntities(xml.slice(at, lt)))
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4)
      at = e < 0 ? end : e + 3
      continue
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9)
      on.text?.(xml.slice(lt + 9, e < 0 ? end : e))
      at = e < 0 ? end : e + 3
      continue
    }
    const gt = tagEnd(xml, lt + 1)
    if (gt < 0) return
    const c = xml[lt + 1]
    at = gt + 1
    if (c === '?' || c === '!') continue
    if (c === '/') {
      on.close?.(xml.slice(lt + 2, gt).trim())
      continue
    }
    const selfClosed = xml[gt - 1] === '/'
    const body = xml.slice(lt + 1, selfClosed ? gt - 1 : gt)
    const nameEnd = body.search(/\s/)
    const name = nameEnd < 0 ? body : body.slice(0, nameEnd)
    const rest = nameEnd < 0 ? '' : body.slice(nameEnd)
    on.open?.(name, (key) => {
      const m = new RegExp(`(?:^|\\s)${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(rest)
      return m ? decodeEntities(m[1] ?? m[2] ?? '') : undefined
    })
    if (selfClosed) on.close?.(name)
  }
}

/** The closing bracket of a tag, ignoring any inside quoted values. */
function tagEnd(s: string, from: number): number {
  const gt = s.indexOf('>', from)
  if (gt < 0) return -1
  const inside = s.slice(from, gt)
  if (!inside.includes('=')) return gt
  let quote = ''
  for (let i = from; i < s.length; i++) {
    const ch = s[i]!
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '>') return i
  }
  return gt
}
