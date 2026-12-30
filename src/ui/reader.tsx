import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react'
import type { Line } from '../store/model.ts'
import { chapterAt, paraAt, markWords, type Book } from '../text/book.ts'
import { sentencesIn, widenToSentence } from '../text/sentences.ts'
import type { Para } from '../text/types.ts'
import { Button, useMedia } from './bits.tsx'

/** The book on the page. Drag across words, tap the first and last, or use the arrow keys. */

export interface ReaderHandle { goTo(pos: number, o?: { center?: boolean; end?: number }): void }

interface Mark { a: number; b: number; kind: 'line' | 'on' | 'first' | 'cursor'; id?: string }

export function Reader({ book, lines, selected, size, onMark, onSelect, onPlace, handle }: {
  book: Book; lines: Line[]; selected?: string; size: 0 | 1 | 2
  onMark: (start: number, end: number) => void
  onSelect: (id: string) => void
  onPlace: (pos: number) => void
  handle: Ref<ReaderHandle>
}) {
  const box = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const [first, setFirst] = useState<[number, number] | null>(null)
  const [cursor, setCursor] = useState<{ a: number; b: number; from: number } | null>(null)
  const [touched, setTouched] = useState<[number, number] | null>(null)
  const [said, setSaid] = useState('')
  const touch = useMedia('(pointer: coarse)')

  const marks = useMemo(() => {
    const by = new Map<number, Mark[]>()
    const put = (m: Mark) => {
      for (let p = paraAt(book, m.a); p < book.paras.length && book.starts[p]! < m.b; p++) {
        const base = book.starts[p]!
        const a = Math.max(0, m.a - base)
        const b = Math.min(book.paras[p]!.t.length, m.b - base)
        if (b > a) by.set(p, [...(by.get(p) ?? []), { ...m, a, b }])
      }
    }
    for (const l of lines) if (l.source === 'book' && l.end > l.start) put({ a: l.start, b: l.end, kind: l.id === selected ? 'on' : 'line', id: l.id })
    if (first) put({ a: first[0], b: first[1], kind: 'first' })
    if (cursor) put({ a: cursor.a, b: cursor.b, kind: 'cursor' })
    return by
  }, [book, lines, selected, first, cursor])

  const going = useRef(0)
  const goTo = useCallback((pos: number, o: { center?: boolean; end?: number } = {}) => {
    const p = paraAt(book, Math.min(pos, book.text.length - 1))
    const scroller = box.current
    const el = page.current?.children[p] as HTMLElement | undefined
    if (!scroller || !el) return
    const put = () => {
      const r = el.getBoundingClientRect()
      const s = scroller.getBoundingClientRect()
      const inside = ((pos - book.starts[p]!) / Math.max(1, book.paras[p]!.t.length)) * r.height
      const want = o.center ? s.top + s.height * 0.4 : s.top + 24
      scroller.scrollTop += r.top + inside - want
    }
    // Rows near the target take their real height only once they are in view.
    const turn = ++going.current
    let left = 24
    let still = 0
    const settle = () => {
      if (turn !== going.current) return
      const before = scroller.scrollTop
      put()
      still = Math.abs(scroller.scrollTop - before) > 1 ? 0 : still + 1
      if (--left > 0 && still < 4) requestAnimationFrame(settle)
    }
    settle()
  }, [book])
  useImperativeHandle(handle, () => ({ goTo }), [goTo])

  // Tell the edge where the page is.
  const waiting = useRef(false)
  const place = useRef(0)
  const scrolled = () => {
    if (waiting.current) return
    waiting.current = true
    requestAnimationFrame(() => {
      waiting.current = false
      const kids = page.current?.children
      const top = box.current?.getBoundingClientRect().top
      if (!kids || top === undefined) return
      let lo = 0
      let hi = book.paras.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (kids[mid]!.getBoundingClientRect().bottom > top + 24) hi = mid
        else lo = mid + 1
      }
      place.current = book.starts[lo]!
      const r = kids[lo]!.getBoundingClientRect()
      const into = Math.min(1, Math.max(0, (top + 24 - r.top) / Math.max(1, r.height)))
      const end = box.current!.scrollTop + box.current!.clientHeight >= box.current!.scrollHeight - 2
      onPlace(end ? book.text.length - 1 : Math.floor(book.starts[lo]! + into * book.paras[lo]!.t.length))
    })
  }

  const mark = (a: number, b: number) => {
    const r = markWords(book.text, a, b)
    setFirst(null)
    setTouched(null)
    getSelection()?.removeAllRanges()
    if (!r) return
    onMark(r[0], r[1])
    setSaid(`Marked: ${book.text.slice(r[0], r[1]).slice(0, 300)}`)
  }

  const lifted = (e: globalThis.MouseEvent) => {
    if (e.button) return
    if (e.detail === 2) {
      // A double click takes the whole sentence.
      const at = placeAt(e.clientX, e.clientY)
      return at === null ? undefined : mark(...widenToSentence(book, at, at + 1))
    }
    const picked = selectionIn(page.current!)
    if (picked && !touch) return mark(picked[0], picked[1])
    if (picked) return
    const pos = placeAt(e.clientX, e.clientY)
    if (pos === null) return
    const hit = lines.find((l) => l.source === 'book' && pos >= l.start && pos < l.end)
    if (hit && !first) return onSelect(hit.id)
    const word = markWords(book.text, pos, pos)
    if (!word) return
    if (!first) { setFirst(word); setCursor(null); setSaid(`First word: ${book.text.slice(...word)}. Now choose the last word.`); return }
    mark(Math.min(first[0], word[0]), Math.max(first[1], word[1]))
  }

  const up = useRef(lifted)
  up.current = lifted
  // The pointer may be let go outside the page, so listen everywhere.
  const pressed = (e: MouseEvent) => { if (!e.button) document.addEventListener('mouseup', (x) => up.current(x), { once: true }) }

  // A long press on a phone selects text the phone's own way. Offer to mark that.
  useEffect(() => {
    if (!touch) return
    const f = () => setTouched(page.current ? selectionIn(page.current) : null)
    document.addEventListener('selectionchange', f)
    return () => document.removeEventListener('selectionchange', f)
  }, [touch])

  const keys = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Escape') { setFirst(null); setCursor(null); return }
    if (e.key === 'Enter' && cursor) { e.preventDefault(); return mark(cursor.a, cursor.b) }
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key] as 1 | -1 | undefined
    if (!by) return
    e.preventDefault()
    let next: { a: number; b: number; from: number }
    if (!cursor) {
      const [a, b] = sentenceFrom(book, place.current)
      next = { a, b, from: a }
    } else if (e.shiftKey) {
      // The sentence where it began stays in. The other end moves.
      if (by > 0 && cursor.a < cursor.from) { const s = step(book, cursor.a, 1); next = { ...cursor, a: s ? s[0] : cursor.a } }
      else if (by > 0) { const s = step(book, cursor.b - 1, 1); next = { ...cursor, b: s ? s[1] : cursor.b } }
      else if (sentenceFrom(book, cursor.b - 1)[0] > cursor.from) { const s = step(book, cursor.b - 1, -1); next = { ...cursor, b: s ? s[1] : cursor.b } }
      else { const s = step(book, cursor.a, -1); next = { ...cursor, a: s ? s[0] : cursor.a } }
    } else {
      const s = step(book, by > 0 ? cursor.b - 1 : cursor.a, by) ?? [cursor.a, cursor.b]
      next = { a: s[0], b: s[1], from: s[0] }
    }
    setCursor(next)
    setSaid(book.text.slice(next.a, next.b).replace(/\n/g, ' '))
    goTo(next.a, { center: true })
  }

  // The bar that asks for the last word takes room from the page, and the first word stays in sight.
  useEffect(() => { if (first) box.current?.querySelector('.m-first')?.scrollIntoView({ block: 'nearest' }) }, [first])
  const chapter = (pos: number) => book.chapters[chapterAt(book, pos)]!.title
  return (
    <div className="reader-wrap">
      <div className={`reader size-${size}`} ref={box} onScroll={scrolled} onWheel={() => { going.current++ }} onTouchStart={() => { going.current++ }}>
        <div ref={page} className="page" tabIndex={0} role="application" aria-roledescription="book page" aria-label={`Your book. ${chapter(0)}`} aria-describedby="reader-help" onMouseDown={pressed} onKeyDown={keys} onBlur={() => setCursor(null)}>
          {book.paras.map((p, n) => <Paragraph key={n} para={p} at={book.starts[n]!} marks={marks.get(n)} />)}
        </div>
      </div>
      <p id="reader-help" className="hide">Arrow keys move by sentence. Hold Shift to take in more sentences. Enter marks them. The marked line then plays in the preview.</p>
      <p className="hide" role="status" aria-live="polite">{said}</p>
      {first && (
        <div className="reader-bar">
          <span>Now tap the last word.</span>
          <Button small onClick={() => mark(...widenToSentence(book, first[0], first[1]))}>Whole sentence</Button>
          <Button small quiet onClick={() => setFirst(null)}>Cancel</Button>
        </div>
      )}
      {touched && !first && (
        <div className="reader-bar">
          <Button small main onClick={() => mark(touched[0], touched[1])}>Mark these words</Button>
          <Button small quiet onClick={() => { getSelection()?.removeAllRanges(); setTouched(null) }}>Cancel</Button>
        </div>
      )}
    </div>
  )
}

const Paragraph = memo(function Paragraph({ para, at, marks }: { para: Para; at: number; marks?: Mark[] }) {
  if (!para.i && !marks) return para.h ? <h2 data-at={at}>{para.t}</h2> : <p data-at={at}>{para.t}</p>
  const cuts = new Set([0, para.t.length])
  for (const [a, b] of para.i ?? []) { cuts.add(a); cuts.add(b) }
  for (const m of marks ?? []) { cuts.add(m.a); cuts.add(m.b) }
  const at2 = [...cuts].filter((c) => c <= para.t.length).sort((x, y) => x - y)
  const inside = at2.slice(0, -1).map((a, k) => {
    const b = at2[k + 1]!
    const mine = marks?.filter((m) => m.a <= a && m.b >= b) ?? []
    const kinds = mine.map((m) => `m-${m.kind}`).join(' ')
    const Tag = para.i?.some(([x, y]) => x <= a && y >= b) ? 'em' : 'span'
    return <Tag key={a} data-at={at + a} className={kinds || undefined}>{para.t.slice(a, b)}</Tag>
  })
  return para.h ? <h2 data-at={at}>{inside}</h2> : <p data-at={at}>{inside}</p>
}, (x, y) => x.para === y.para && x.at === y.at && same(x.marks, y.marks))

const same = (a?: Mark[], b?: Mark[]) => a === b || (!!a && !!b && a.length === b.length && a.every((m, i) => m.a === b[i]!.a && m.b === b[i]!.b && m.kind === b[i]!.kind && m.id === b[i]!.id))

/** Turns a spot in the page into a place in the text. */
function offsetOf(node: Node, offset: number): number | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const el = node.parentElement?.closest<HTMLElement>('[data-at]')
    return el ? Number(el.dataset.at) + offset : null
  }
  const el = node as HTMLElement
  const child = el.childNodes[offset]
  const next = (child as HTMLElement | undefined)?.closest?.<HTMLElement>('[data-at]') ?? (child as HTMLElement | undefined)?.querySelector?.<HTMLElement>('[data-at]')
  if (next) return Number(next.dataset.at)
  const own = el.closest<HTMLElement>('[data-at]')
  return own ? Number(own.dataset.at) + (offset ? (own.textContent?.length ?? 0) : 0) : null
}

function selectionIn(page: HTMLElement): [number, number] | null {
  const s = getSelection()
  if (!s || s.isCollapsed || !s.rangeCount) return null
  const r = s.getRangeAt(0)
  if (!page.contains(r.startContainer) && !page.contains(r.endContainer)) return null
  const a = page.contains(r.startContainer) ? offsetOf(r.startContainer, r.startOffset) : 0
  const b = page.contains(r.endContainer) ? offsetOf(r.endContainer, r.endOffset) : null
  return a === null || b === null || a === b ? null : [Math.min(a, b), Math.max(a, b)]
}

function placeAt(x: number, y: number): number | null {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
  const c = d.caretPositionFromPoint?.(x, y)
  if (c) return c.offsetNode.nodeType === Node.TEXT_NODE ? offsetOf(c.offsetNode, c.offset) : null
  const r = document.caretRangeFromPoint?.(x, y)
  return r && r.startContainer.nodeType === Node.TEXT_NODE ? offsetOf(r.startContainer, r.startOffset) : null
}

function sentenceFrom(book: Book, pos: number): [number, number] {
  for (let p = paraAt(book, pos); p < book.paras.length; p++) {
    const base = book.starts[p]!
    const s = sentencesIn(book.paras[p]!.t).find(([, b]) => base + b > pos)
    if (s) return [base + s[0], base + s[1]]
  }
  return [0, sentencesIn(book.paras[0]!.t)[0]?.[1] ?? 1]
}

function step(book: Book, pos: number, by: 1 | -1): [number, number] | null {
  let p = paraAt(book, pos)
  const list = sentencesIn(book.paras[p]!.t)
  const rel = pos - book.starts[p]!
  let n = list.findIndex(([, b]) => b > rel)
  if (n < 0) n = list.length - 1
  n += by
  if (list[n]) return [book.starts[p]! + list[n]![0], book.starts[p]! + list[n]![1]]
  for (p += by; p >= 0 && p < book.paras.length; p += by) {
    const s = sentencesIn(book.paras[p]!.t)
    if (s.length) { const [a, b] = by > 0 ? s[0]! : s.at(-1)!; return [book.starts[p]! + a, book.starts[p]! + b] }
  }
  return null
}
