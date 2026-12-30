import { paraAt, type Book } from './book.ts'

/** Decides which quotation marks a line needs. When the rules can't decide, nothing is changed and the author is asked. */

type Family = 'curly2' | 'curly1' | 'straight2' | 'straight1' | 'low' | 'angle' | 'angleIn'

interface Mark {
  at: number
  family: Family
  open: boolean
  sure: boolean
}

const PAIR: Record<Family, [string, string]> = {
  curly2: ['“', '”'], curly1: ['‘', '’'], straight2: ['"', '"'], straight1: ["'", "'"],
  low: ['„', '“'], angle: ['«', '»'], angleIn: ['»', '«'],
}

const ELISION = /^(?:t(?:is|was|were|ill|il|will|would)|em|cause|bout|round|neath|gainst|fraid|course|scuse|specially|n|un|er|im|ere|appen|ave|ad|e|\d0s)(?![\p{L}\p{N}])/iu
const letter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)
const before = (c: string | undefined) => c === undefined || /[\s—–\-(\[“‘"'«„…]/.test(c)

/** Finds the real quotation marks in one paragraph. Apostrophes are never among them. */
export function marksIn(t: string): Mark[] {
  const out: Mark[] = []
  const lowStyle = t.includes('„')
  const inward = /^\s*»/.test(t)
  let open1 = 0
  let open2: boolean = false
  // Whether single marks are this paragraph's main marks, as in most British books.
  const singleFirst = /^\s*[‘']/.test(t) || (!/[“”"«»„]/.test(t) && /(?:^|[\s—(])[‘']\p{L}/u.test(t))
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    const prev = t[i - 1]
    const next = t[i + 1]
    if (c === '“') out.push(lowStyle ? { at: i, family: 'low', open: false, sure: true } : { at: i, family: 'curly2', open: true, sure: true })
    else if (c === '”') out.push({ at: i, family: lowStyle ? 'low' : 'curly2', open: false, sure: true })
    else if (c === '„') out.push({ at: i, family: 'low', open: true, sure: true })
    else if (c === '«' || c === '»') {
      out.push({ at: i, family: inward ? 'angleIn' : 'angle', open: inward ? c === '»' : c === '«', sure: true })
    } else if (c === '"') {
      const canOpen = before(prev) && next !== undefined && !/\s/.test(next)
      const canClose = prev !== undefined && !/\s/.test(prev)
      const open: boolean = canOpen && !canClose ? true : canClose && !canOpen ? false : !open2
      out.push({ at: i, family: 'straight2', open, sure: canOpen !== canClose || prev === undefined })
      open2 = open
    } else if (c === '‘' || c === "'" || c === '’') {
      const straight = c === "'"
      const family: Family = straight ? 'straight1' : 'curly1'
      const rest = t.slice(i + 1, i + 14)
      if (c !== '’' && before(prev) && next !== undefined && !/\s/.test(next)) {
        // ’tis typed as ‘tis is a common slip. It opens speech only where single marks do.
        if (ELISION.test(rest) && !singleFirst) continue
        if (ELISION.test(rest) && open1 > 0) continue
        out.push({ at: i, family, open: true, sure: !ELISION.test(rest) })
        open1++
        continue
      }
      if (c === '‘') continue
      if (letter(next)) continue
      if (!open1 && !singleFirst) continue
      const afterMark = !!prev && /[.,!?;:…—–\-”")*]/.test(prev)
      if (afterMark) {
        out.push({ at: i, family, open: false, sure: open1 > 0 })
        open1 = Math.max(0, open1 - 1)
        continue
      }
      // After a letter it may close speech or be the dogs’ apostrophe. A clear close later on settles it.
      if (!open1 || closesLater(t, i + 1)) continue
      out.push({ at: i, family, open: false, sure: !/[sS]/.test(prev ?? '') })
      open1--
    }
  }
  return out
}

function closesLater(t: string, from: number): boolean {
  for (let i = from; i < t.length; i++) {
    const c = t[i]!
    if ((c === '‘' || c === "'") && before(t[i - 1]) && letter(t[i + 1])) return false
    if ((c === '’' || c === "'") && !letter(t[i + 1]) && /[.,!?;:…—–\-”")]/.test(t[i - 1] ?? '')) return true
  }
  return false
}

export interface QuoteReading {
  /** Marks the rules would add at each end. */
  open: string
  close: string
  /** The line is wholly speech and shows no marks. */
  spoken: [string, string] | null
  /** The rules can't decide. Nothing is added until the author chooses. */
  unsure: boolean
}

export function readQuotes(book: Book, start: number, end: number): QuoteReading {
  const first = paraAt(book, start)
  const last = paraAt(book, Math.max(start, end - 1))
  const needOpen: Family[] = []
  let stack: Family[] = []
  let openAtStart: Family[] = []
  let unsure = false
  let outer = 0

  for (let p = first; p <= last; p++) {
    const base = book.starts[p]!
    const t = book.paras[p]!.t
    const marks = marksIn(t)
    const from = p === first ? start - base : 0
    const to = p === last ? end - base : t.length
    if (p === first) {
      const s: Family[] = []
      for (const m of marks) {
        if (m.at >= from) break
        if (m.open) s.push(m.family)
        else if (s.includes(m.family)) s.length = s.lastIndexOf(m.family)
      }
      openAtStart = s
    }
    for (const m of marks) {
      if (m.at < from || m.at >= to) continue
      if (!m.sure) unsure = true
      if (openAtStart.length === 0 || m.family === openAtStart[0]) outer++
      if (m.open) {
        // The same mark opening twice means one was never closed. Only the author knows where.
        if (stack.includes(m.family)) unsure = true
        else stack.push(m.family)
        continue
      }
      const at = stack.lastIndexOf(m.family)
      if (at >= 0) stack.length = at
      else {
        if (p !== first || !openAtStart.includes(m.family)) unsure = true
        needOpen.push(m.family)
      }
    }
    if (p < last && stack.length) {
      // Speech that runs over several paragraphs opens each one and closes only the last.
      const next = marksIn(book.paras[p + 1]!.t)[0]
      if (!(next?.open && next.at === 0 && next.family === stack[0])) unsure = true
      stack = []
    }
  }

  const reading: QuoteReading = {
    open: [...needOpen].reverse().map((f) => PAIR[f][0]).join(''),
    close: [...stack].reverse().map((f) => PAIR[f][1]).join(''),
    spoken: openAtStart.length && !outer && !needOpen.length && first === last && stillOpen(book, first, start, end) ? PAIR[openAtStart[0]!] : null,
    unsure,
  }
  if (unsure && !reading.open && !reading.close) reading.unsure = false
  return reading
}

/** True when speech open at the start of the range is not closed before its end. */
function stillOpen(book: Book, p: number, start: number, end: number): boolean {
  const base = book.starts[p]!
  return !marksIn(book.paras[p]!.t).some((m) => m.at + base >= start && m.at + base < end)
}

/** The pair this book uses for speech, for when the author asks to add marks. */
export function housePair(book: Book, near: number): [string, string] {
  const from = paraAt(book, near)
  for (let d = 0; d < 400; d++) {
    for (const p of d ? [from - d, from + d] : [from]) {
      const m = book.paras[p] && marksIn(book.paras[p]!.t).find((x) => x.open && x.at === 0)
      if (m) return PAIR[m.family]
    }
  }
  return PAIR.curly2
}

/** Speech ranges in one paragraph, used to suggest conversations. */
export function speechIn(t: string): [number, number][] {
  const out: [number, number][] = []
  let from = -1
  let family: Family | null = null
  for (const m of marksIn(t)) {
    if (m.open && family === null) {
      from = m.at
      family = m.family
    } else if (!m.open && m.family === family) {
      out.push([from, m.at + 1])
      family = null
    }
  }
  if (family !== null) out.push([from, t.length])
  return out
}
