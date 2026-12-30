import { useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { isLost, type BookRec, type Line } from '../store/model.ts'
import { chapterAt, LATE_FROM, type Book } from '../text/book.ts'

/** The whole novel seen from the side: page lines, chapter notches, a tab for every marked line. */
export function Edge({ book, rec, lines, at, selected, flat, onMove, onLine }: {
  book: Book; rec: BookRec; lines: Line[]
  /** Where the page is, as a place in the text. */
  at: number
  selected?: string
  /** Lying down across the top, for Set and for phones. */
  flat?: boolean
  onMove: (pos: number) => void
  onLine: (id: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef(false)
  const size = book.text.length
  const part = (pos: number) => (pos / size) * 100
  const notches = useMemo(() => book.chapters.map((c) => ({ id: c.id, at: part(book.starts[c.start]!), other: c.kind === 'other' })), [book])
  const late = useMemo(() => (rec.scope === 'whole' ? lateFrom(book) : null), [book, rec.scope])
  const marked = lines.filter((l) => l.source === 'book' && !isLost(l))
  const chapter = book.chapters[chapterAt(book, Math.min(at, size - 1))]
  const place = (pct: number): CSSProperties => (flat ? { left: `${pct}%` } : { top: `${pct}%` })

  const where = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, flat ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height))
  }
  const down = (e: PointerEvent) => {
    if (e.button) return
    const x = where(e)
    const r = ref.current!.getBoundingClientRect()
    const near = marked.map((l) => ({ l, d: Math.abs(l.start / size - x) * (flat ? r.width : r.height) })).sort((a, b) => a.d - b.d)[0]
    if (near && near.d < 9) return onLine(near.l.id)
    drag.current = true
    ref.current!.setPointerCapture(e.pointerId)
    onMove(Math.floor(x * (size - 1)))
  }
  const keys = (e: KeyboardEvent) => {
    const n = chapterAt(book, Math.min(at, size - 1))
    const step = size / 100
    const to = { ArrowDown: at + step, ArrowRight: at + step, ArrowUp: at - step, ArrowLeft: at - step, Home: 0, End: size - 1, PageDown: book.starts[book.chapters[Math.min(n + 1, book.chapters.length - 1)]!.start]!, PageUp: book.starts[book.chapters[Math.max(0, n - 1)]!.start]! }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onMove(Math.min(size - 1, Math.max(0, Math.round(to))))
  }

  return (
    <div className={`edge ${flat ? 'flat' : ''}`} style={{ ['--paint' as string]: rec.accent ?? '#D5D6E8' }}>
      <div ref={ref} className="edge-pages" role="slider" tabIndex={0} aria-label="Place in the book" aria-orientation={flat ? 'horizontal' : 'vertical'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part(at))} aria-valuetext={`${chapter?.title ?? ''}, ${Math.round(part(at))} percent through`}
        onPointerDown={down} onPointerMove={(e) => { if (drag.current) onMove(Math.floor(where(e) * (size - 1))) }} onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }} onKeyDown={keys}>
        {late !== null && <span className="late" style={flat ? { left: `${part(late)}%` } : { top: `${part(late)}%` }}><b>Late in the book</b></span>}
        {notches.map((c) => <i key={c.id} className="notch" style={place(c.at)} />)}
        <span className="here" style={place(part(at))} />
        {marked.map((l) => <span key={l.id} className={`tab tab-${l.mood ?? 'none'} ${l.id === selected ? 'on' : ''}`} style={place(part(l.start))} />)}
      </div>
    </div>
  )
}

function lateFrom(book: Book): number {
  const want = book.storyLength * LATE_FROM
  for (let n = 0; n < book.chapters.length; n++) {
    const from = book.starts[book.chapters[n]!.start]!
    const next = book.chapters[n + 1]
    const to = next ? book.starts[next.start]! : book.text.length
    if (book.chapters[n]!.kind === 'story' && book.storyBefore[n]! + (to - from) >= want) return from + (want - book.storyBefore[n]!)
  }
  return book.text.length
}
