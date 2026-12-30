import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { anyOf, inMarks, pieceLabel, shorten } from '../../kit/caption.ts'
import { missingFrom } from '../../kit/fill.ts'
import { stopOf } from '../../kit/ready.ts'
import { LOOKS } from '../../looks/index.ts'
import { breaksIn, linesIn, lineToks, MOST_SLIDES } from '../../scene/compose.ts'
import type { Format, LookId, SizeId, Step, Tok } from '../../scene/types.ts'
import { stopAt, TOO_LONG_MS } from '../../scene/words.ts'
import { addLine, changePiece, editLine, freshPiece, keepPiece, pieceFor } from '../../store/actions.ts'
import { booksOf, isEnough, isLost, linesOf, linesShown, titleOf, type Line, type Piece, type PieceKind } from '../../store/model.ts'
import { bookOf, saveSettings, useStore } from '../../store/store.ts'
import { paraAt, trimEnds } from '../../text/book.ts'
import { showLine } from '../../text/shown.ts'
import { Button, Check, Choice, Field, Icon, MoodTab, once, usePhone } from '../bits.tsx'
import { Borrowed, DownloadPiece, Stamp, type Work } from '../common.tsx'
import { go, Link } from '../router.tsx'
import { Player, seconds, usePrepared } from '../stage.tsx'
import { pickLine, pickPiece, setUi, useUi } from '../state.ts'

const TROPES = ['Enemies to lovers', 'Friends to lovers', 'Slow burn', 'Grumpy and sunshine', 'Forced proximity', 'Only one bed', 'Fake dating', 'Second chance', 'Marriage of convenience', 'Forbidden love', 'Secret identity', 'Found family', 'Small town', 'Morally gray hero', 'Who did this to you', 'Touch her and die', 'He falls first', 'Opposites attract', 'Brother’s best friend', 'Single dad', 'Age gap', 'Love triangle', 'Chosen one', 'Fated mates', 'Locked room', 'Unreliable narrator', 'Amateur sleuth', 'Heist', 'First contact', 'Rebellion']
const FAR_APART = 3

const SIZES: Record<Format, { id: SizeId; name: string }[]> = {
  video: [{ id: 'story', name: '1080 × 1920' }],
  carousel: [{ id: 'feed', name: 'Feed, 1080 × 1350' }, { id: 'story', name: 'Tall, 1080 × 1920' }],
  graphic: [{ id: 'feed', name: 'Feed, 1080 × 1350' }, { id: 'square', name: 'Square, 1080 × 1080' }, { id: 'story', name: 'Tall, 1080 × 1920' }, { id: 'wide', name: 'Newsletter, 1200 × 628' }],
}

export function Pieces({ w }: { w: Work }) {
  const { rec, series, lines } = w
  const doc = useStore((s) => s.doc)
  const overlay = useStore((s) => s.settings.overlay)
  const work = useUi((s) => s.work)
  const pickedPiece = useUi((s) => s.piece[rec.id])
  const pickedLine = useUi((s) => s.line[rec.id])
  const [says, setSays] = useState('')
  const good = lines.filter((l) => !isLost(l))
  const line = good.find((l) => l.id === pickedLine) ?? good[0]
  const books = booksOf(doc, series.id)

  const isSeries = work.kind.startsWith('series')
  const format = isSeries && work.format === 'graphic' ? 'carousel' : work.format
  const piece = useMemo(() => pieceFor(doc, rec, work.kind, format, pickedPiece, line), [doc, rec, work.kind, format, pickedPiece, line])

  const { p } = usePrepared(piece)
  const video = useStore((s) => s.video)
  const [cue, setCue] = useState(0)

  const update = (change: Partial<Piece>, label: string) => { if (piece) pickPiece(rec.id, changePiece(piece, change, label)) }
  const choose = (kind: PieceKind, format: Format, id = '') => {
    setSays('')
    pickPiece(rec.id, id)
    setUi({ work: { kind, format } })
    setCue((n) => n + 1)
  }
  /** The same words as another kind of file. */
  const reformat = (to: Format) => choose(work.kind, to, piece && doc.pieces[piece.id] ? piece.id : pickedPiece)

  const kinds: { id: PieceKind; name: string }[] = [{ id: 'line', name: 'One line' }, { id: 'scene', name: 'Conversation' }, { id: 'trope', name: 'Tropes' }, { id: 'seriesOrder', name: 'Series' }]
  const formats: { id: Format; name: string }[] = [{ id: 'video', name: 'Video' }, { id: 'carousel', name: 'Carousel' }, ...(isSeries ? [] : [{ id: 'graphic' as const, name: 'Graphic' }])]
  const pieceLines = piece ? piece.lineIds.map((id) => doc.lines[id]).filter((l): l is Line => !!l) : []
  const inSet = !!piece && rec.pieceIds.includes(piece.id)
  const shows = !!piece && isEnough(piece) && (!isSeries || books.length > 1)
  const playing = `${piece?.id.startsWith('draft') ? piece.lineIds.join() + piece.format : piece?.id}${cue}`

  // On a phone the choices are longer than the screen, so a small preview stays while the large one is away.
  const phone = usePhone()
  const stage = useRef<HTMLElement>(null)
  const [near, setNear] = useState(true)
  useEffect(() => {
    if (!phone) return setNear(true)
    const io = new IntersectionObserver((e) => setNear(e.at(-1)!.intersectionRatio > 0.4), { threshold: [0, 0.4, 1] })
    const el = stage.current!.querySelector('.screen')
    if (el) io.observe(el)
    else setNear(false)
    return () => io.disconnect()
  }, [phone, shows])

  return (
    <div className="pieces">
      <h1 className="hide">Pieces for {titleOf(rec)}</h1>
      <section className="pick" aria-label="What to make">
        <Choice label="What to make" value={isSeries ? 'seriesOrder' : work.kind} options={kinds} onChange={(k) => choose(k, work.format)} />
        {work.kind === 'line' && <LinePick w={w} on={piece?.lineIds[0]} onPick={(id) => { pickLine(rec.id, id); choose('line', work.format) }} />}
        {work.kind === 'scene' && piece && <ScenePick w={w} piece={piece} says={says} onSay={setSays} onLines={(lineIds) => update({ lineIds }, 'Change the conversation')}
          onElsewhere={(id) => {
            // A post in the set keeps its words. One that is still being made has nothing to lose.
            if (inSet) pickPiece(rec.id, changePiece(freshPiece(rec, 'scene', format, []), { lineIds: [id] }, 'Start a conversation'))
            else update({ lineIds: [id] }, 'Change the conversation')
            setSays(`That line is somewhere else in the book, so this starts a new conversation.${inSet ? ' The one in your set stays as it is.' : ''}`)
          }} />}
        {work.kind === 'trope' && piece && <TropePick piece={piece} onChange={(c) => update(c, 'Change the tropes')} />}
        {isSeries && piece && <SeriesPick w={w} piece={piece} onKind={(k) => choose(k, work.format)} onLines={(lineIds) => update({ lineIds }, 'Choose series lines')} />}
      </section>
      <section ref={stage} className="stage" aria-label="Preview">
        <Choice label="Kind of file" hideLabel value={piece?.format ?? work.format} options={formats} onChange={reformat} />
        {piece && shows ? (
          <>
            <Player p={p} cue={playing} overlay={overlay} paused={!near} />
            {piece.kind === 'line' && pieceLines[0] && <p className="under"><Stamp line={pieceLines[0]} onFind={() => { pickLine(rec.id, pieceLines[0]!.id); go(`/book/${rec.id}/lines`) }} /></p>}
            <Borrowed p={p} />
            {piece.format === 'video' && <Check label="Show app buttons" note="A rough outline of what the apps cover. It is approximate, and never in the file." checked={overlay} onChange={(v) => void saveSettings({ overlay: v })} />}
            {SIZES[piece.format].length > 1 && <label className="size"><span>Size</span><select value={piece.size} onChange={(e) => update({ size: e.target.value as SizeId }, 'Change the size')}>{SIZES[piece.format].map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
            <DownloadPiece piece={piece} p={p} />
            {inSet ? <p className="small-note"><Icon name="check" /> In your set. What you change here changes that post. <Link to={`/book/${rec.id}/set`} onClick={() => pickPiece(rec.id, piece.id)}>See the set</Link>{!isSeries && piece.kind !== 'line' && <>, or <button type="button" className="link" onClick={once(() => choose(work.kind, work.format))}>start another</button></>}</p> : !stopOf(piece, doc, bookOf, video) && <Button icon="plus" onClick={once(() => pickPiece(rec.id, keepPiece(piece).id))}>Add to the set</Button>}
          </>
        ) : <Waiting kind={work.kind} count={good.length} out={piece?.place !== undefined} />}
      </section>
      <section className="breaks" aria-label="Breaks and timing">
        {piece && shows && p && (
          <>
            <h2>{piece.format === 'video' ? `${p.cards.length} ${p.cards.length === 1 ? 'card' : 'cards'}, ${seconds(p.total)}` : piece.format === 'carousel' ? `${p.cards.length} ${p.cards.length === 1 ? 'slide' : 'slides'}` : 'One picture'}</h2>
            {piece.format === 'video' && (
              <>
                <Choice label="Pace of this one" value={piece.pace ?? -1} options={[{ id: -1, name: 'As the look' }, { id: 0, name: 'Slow' }, { id: 1, name: 'Normal' }, { id: 2, name: 'Fast' }]} onChange={(v) => update({ pace: v < 0 ? undefined : (v as Step) }, 'Change the pace')} />
                {p.total > TOO_LONG_MS && <Button onClick={() => reformat('carousel')}>Make a carousel from it</Button>}
              </>
            )}
            {piece.format === 'carousel' && p.cards.length === 2 && <p className="soft">There is nothing new for a third slide. {rec.where ? 'A graphic may suit this line better.' : <><button type="button" className="link" onClick={() => setUi({ details: rec.id })}>Say where to read it</button> to add one, or make a graphic.</>}</p>}
            {pieceLines.length > 0 && <p className="soft">Press a word to stress it, in every piece made from its line. {LOOKS[series.look].stresses ? `Until you choose, ${LOOKS[series.look].name} stresses the last few words, or the last thing somebody says.` : `${LOOKS[series.look].name} stresses nothing by itself.`}</p>}
            {pieceLines.map((l, n) => (
              <LineCards key={l.id} piece={piece} line={l} breaks={breaksIn(p.scene, l.id)} turn={piece.kind === 'scene' ? n : undefined} full={piece.format === 'carousel' && p.cards.length >= MOST_SLIDES} look={series.look}
                onBreaks={(b) => update({ breaks: { ...piece.breaks, [l.id]: b } }, 'Move a break')}
                onReset={() => { const { [l.id]: _r, ...breaks } = piece.breaks; update({ breaks }, 'Back to natural breaks') }}
                onSwap={() => update({ swapped: piece.swapped?.includes(l.id) ? piece.swapped.filter((x) => x !== l.id) : [...(piece.swapped ?? []), l.id] }, 'Swap sides')} />
            ))}
            {piece.format !== 'graphic' && series.endCard && !isSeries && <p className="end-row soft">Then the end card: {[rec.cover && 'your cover', rec.title, rec.pen].filter(Boolean).join(', ') || 'add a title or a cover to see it'}</p>}
            {piece.format === 'graphic' && <p className="soft">All the words on one picture. For more room, choose Tall or make a carousel.</p>}
          </>
        )}
      </section>
      {phone && shows && p && (
        <div className={`dock peek ${near ? 'away' : ''}`} inert={near}>
          <button type="button" className="thumb" onClick={() => stage.current!.scrollIntoView({ block: 'start' })}><Player p={p} cue={playing} bare paused={near} /><span className="thumb-full"><Icon name="full" /></span><span className="hide">Go to the large preview</span></button>
          <p className="dock-words dock-line">{pieceLabel(piece, doc, bookOf, 120)}</p>
        </div>
      )}
    </div>
  )
}

function Waiting({ kind, count, out }: { kind: PieceKind; count: number; out: boolean }) {
  return (
    <div className="stage-empty">
      {out && <p role="status"><b>This post is out of your set for now.</b> It goes back to its place when it has {kind === 'scene' ? 'two lines' : 'a hook or a trope'} again.</p>}
      {kind === 'line' && !count && <p><b>Mark a line first.</b> Then it can become a video, a carousel or a graphic.</p>}
      {kind === 'scene' && <p><b>Choose two to six lines that sit together in the book.</b> They take turns, one on each side.</p>}
      {kind === 'trope' && <p><b>Pick up to five tropes, or write a hook.</b> It plays here as you go.</p>}
      {kind.startsWith('series') && <p><b>Series pieces need two books.</b> Put another book in this series on your shelf.</p>}
    </div>
  )
}

function LinePick({ w, on, onPick }: { w: Work; on?: string; onPick: (id: string) => void }) {
  const { rec, lines, book } = w
  const missing = missingFrom(lines.map((l) => l.mood))
  if (!lines.length) return <p>No lines marked yet. <Link to={`/book/${rec.id}/lines`}>Go to Lines</Link></p>
  return (
    <>
      <ul className="pick-list">
        {lines.map((l) => <li key={l.id}><button type="button" aria-pressed={l.id === on} disabled={isLost(l)} onClick={() => onPick(l.id)}><MoodTab mood={l.mood} /><span>{showLine(l, book).text || l.words}</span></button></li>)}
      </ul>
      {lines.length > 2 && missing.length > 0 && missing.length < 5 && <p className="soft">No {anyOf(missing.map((m) => m.name))} yet.</p>}
    </>
  )
}

function ScenePick({ w, piece, onLines, onElsewhere, says, onSay }: { w: Work; piece: Piece; onLines: (ids: string[]) => void; onElsewhere: (id: string) => void; says: string; onSay: (s: string) => void }) {
  const { rec, book } = w
  const doc = useStore((s) => s.doc)
  const lines = linesOf(doc, rec.id).filter((l) => l.source === 'book' && !isLost(l))
  if (!book) return <p>A conversation is taken from the book, so <Link to={`/book/${rec.id}/lines`}>open the book</Link> first.</p>
  if (!lines.length) return <p>Mark the first thing somebody says. <Link to={`/book/${rec.id}/lines`}>Go to Lines</Link></p>
  const paras = (l: Line) => [paraAt(book, l.start), paraAt(book, l.end - 1)] as const
  const inOrder = (ids: string[]) => ids.map((id) => doc.lines[id] ?? lines.find((l) => l.id === id)!).filter(Boolean).sort((a, b) => a.start - b.start)
  const together = (list: Line[]) => list.every((l, n) => n === 0 || paras(l)[0] - paras(list[n - 1]!)[1] <= FAR_APART)
  const toggle = (id: string) => {
    onSay('')
    if (piece.lineIds.includes(id)) return onLines(piece.lineIds.filter((x) => x !== id))
    if (piece.lineIds.length >= 6) return onSay('Six lines is the most for one conversation.')
    const next = inOrder([...piece.lineIds, id])
    // A line from somewhere else starts a new conversation.
    if (!together(next)) return onElsewhere(id)
    onLines(next.map((l) => l.id))
  }
  const chosen = inOrder(piece.lineIds)
  const addNext = () => {
    onSay('')
    const last = chosen.at(-1)
    if (!last) return
    for (let n = paras(last)[1] + 1; n < book.paras.length; n++) {
      const t = book.paras[n]!
      if (t.h) break
      const r = trimEnds(book.text, book.starts[n]!, book.starts[n]! + t.t.length)
      if (!r) continue
      const words = t.t.split(/\s+/).length
      if (words > 60) return onSay('The next paragraph is long. Mark the part you want in Lines, then choose it here.')
      const id = addLine(rec.id, r[0], r[1], { aside: true })
      return onLines([...chosen.map((l) => l.id), id])
    }
    onSay('The chapter ends here.')
  }
  return (
    <>
      <p className="soft">Two to six lines next to each other in the book. Sides alternate. That is only a guess at who is speaking, so swap any that are wrong.</p>
      <ul className="pick-list">
        {lines.map((l) => <li key={l.id}><label><input type="checkbox" checked={piece.lineIds.includes(l.id)} onChange={() => toggle(l.id)} /><span>{showLine(l, book).text}</span></label></li>)}
      </ul>
      <Button icon="plus" disabled={!chosen.length || chosen.length >= 6} onClick={addNext}>Add the next paragraph</Button>
      {says && <p className="note" role="status">{says}</p>}
    </>
  )
}

function TropePick({ piece, onChange }: { piece: Piece; onChange: (c: Partial<Piece>) => void }) {
  const [own, setOwn] = useState('')
  const on = piece.tropes ?? []
  const full = on.length >= 5
  const add = () => { const t = own.replace(/\s+/g, ' ').trim(); if (t && !full && !on.includes(t)) onChange({ tropes: [...on, t] }); setOwn('') }
  return (
    <>
      <Field label="Opening hook, in your own words" value={piece.hook ?? ''} maxLength={160} onChange={(e) => onChange({ hook: e.target.value })} hint="Leave it empty to go straight to the tropes." />
      {on.length > 0 && <ol className="trope-on">{on.map((t, n) => <li key={t}><span>{t}</span>
        <Button icon="up" only quiet small disabled={n === 0} onClick={() => { const l = [...on]; [l[n - 1], l[n]] = [l[n]!, l[n - 1]!]; onChange({ tropes: l }) }}>{`Move ${t} up`}</Button>
        <Button icon="close" only quiet small onClick={() => onChange({ tropes: on.filter((x) => x !== t) })}>{`Remove ${t}`}</Button></li>)}</ol>}
      <form className="row tight" onSubmit={(e) => { e.preventDefault(); add() }}><Field label="Your own trope" value={own} maxLength={60} disabled={full} onChange={(e) => setOwn(e.target.value)} /><Button type="submit" disabled={full || !own.trim()}>Add</Button></form>
      <p className="soft" role="status">{full ? 'Five is the most.' : `${on.length} of 5 chosen.`} These are your words about the book, so they never say Exact.</p>
      <ul className="tropes">{TROPES.filter((t) => !on.includes(t)).map((t) => <li key={t}><button type="button" disabled={full} onClick={() => onChange({ tropes: [...on, t] })}>{t}</button></li>)}</ul>
    </>
  )
}

function SeriesPick({ w, piece, onKind, onLines }: { w: Work; piece: Piece; onKind: (k: PieceKind) => void; onLines: (ids: string[]) => void }) {
  const { series } = w
  const doc = useStore((s) => s.doc)
  const books = booksOf(doc, series.id)
  const shown = linesIn(piece, doc)
  return (
    <>
      <Choice label="What it shows" value={piece.kind} options={[{ id: 'seriesOrder', name: 'Every book in order' }, { id: 'seriesLines', name: 'A line from each' }]} onChange={(k) => onKind(k as PieceKind)} />
      {books.length < 2 && <p>There is one book in this series. <Link to="/shelf">Add another on the shelf</Link></p>}
      {piece.kind === 'seriesLines' && books.map((b, n) => {
        const lines = linesShown(doc, b.id).filter((l) => !isLost(l))
        const on = shown.find((l) => l.bookId === b.id)?.id ?? ''
        return (
          <label className="field" key={b.id}><span>{n + 1}. {titleOf(b)}</span>
            {lines.length ? <select value={on} onChange={(e) => onLines(shown.map((l) => (l.bookId === b.id ? e.target.value : l.id)))}>{lines.map((l) => <option key={l.id} value={l.id}>{showLine(l, bookOf(b.id)).text.slice(0, 80)}</option>)}</select> : <Link to={`/book/${b.id}/lines`}>Mark a line in it</Link>}
          </label>
        )
      })}
      {piece.kind === 'seriesOrder' && <ol className="order">{books.map((b) => <li key={b.id}>{titleOf(b)}</li>)}</ol>}
      <p className="soft">The order comes from your shelf.</p>
    </>
  )
}

/** The cards of one line, with a bar at each break. A tap stresses a word. The words themselves can't be changed here. */
function LineCards({ piece, line, breaks, turn, full, look, onBreaks, onReset, onSwap }: { piece: Piece; line: Line; breaks: number[]; turn?: number; full: boolean; look: LookId; onBreaks: (b: number[]) => void; onReset: () => void; onSwap: () => void }) {
  const book = bookOf(line.bookId)
  // The same words, marked by the same code, that the look draws.
  const toks = useMemo(() => lineToks(line, book, look), [line, book, look])
  const stressed = toks.flatMap((t, n) => (t.key ? [n] : []))
  const whole = piece.format === 'graphic'
  const [at, setAt] = useState(0)
  const [held, setHeld] = useState<{ n: number; at: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const live = held ? breaks.map((b, n) => (n === held.n ? held.at : b)) : breaks
  const edges = [0, ...live, toks.length]
  const clampTo = (n: number, at: number) => Math.min((live[n + 1] ?? toks.length) - 1, Math.max((live[n - 1] ?? 0) + 1, at))
  const set = (n: number, at: number) => { const v = clampTo(n, at); if (v !== breaks[n]) onBreaks(breaks.map((b, k) => (k === n ? v : b))) }

  const drag = (e: PointerEvent, n: number) => {
    if (e.type === 'pointerdown') { e.currentTarget.setPointerCapture(e.pointerId); setHeld({ n, at: breaks[n]! }); return }
    if (!held || held.n !== n) return
    if (e.type === 'pointerup') { set(n, held.at); setHeld(null); return }
    if (e.type === 'pointercancel') { setHeld(null); return }
    // Take the gap nearest the pointer.
    let best = held.at
    let least = Infinity
    for (const el of box.current!.querySelectorAll<HTMLElement>('[data-w]')) {
      const r = el.getBoundingClientRect()
      const d = Math.abs(e.clientY - (r.top + r.height / 2)) * 3 + Math.abs(e.clientX - r.left)
      if (d < least) { least = d; best = Number(el.dataset.w) }
    }
    setHeld({ n, at: clampTo(n, best) })
  }
  const keys = (e: KeyboardEvent, n: number) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (by) { e.preventDefault(); set(n, breaks[n]! + by) }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onBreaks(breaks.filter((_, k) => k !== n)) }
  }
  const stress = (words: number[]) => editLine(line.id, { stress: words }, 'Change the stressed words')
  /** The first press takes over from what the look picked. */
  const toggle = (n: number) => { setAt(n); stress(!line.stress ? [n] : stressed.includes(n) ? stressed.filter((x) => x !== n) : [...stressed, n].sort((a, b) => a - b)) }
  /** One stop for the Tab key, and the arrows go from word to word, so a long line is quick to pass. */
  const walk = (e: KeyboardEvent, n: number) => {
    const to = { ArrowLeft: n - 1, ArrowUp: n - 1, ArrowRight: n + 1, ArrowDown: n + 1, Home: 0, End: toks.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    box.current!.querySelector<HTMLElement>(`[data-w="${Math.min(toks.length - 1, Math.max(0, to))}"]`)!.focus()
  }
  const split = (from: number, to: number) => {
    let at = from + 1
    let least = Infinity
    for (let k = from + 1; k < to; k++) {
      const cost = stopAt(toks, k) + Math.abs(k - (from + to) / 2) / (to - from) * 2
      if (cost < least) { least = cost; at = k }
    }
    onBreaks([...breaks, at].sort((a, b) => a - b))
  }
  const say = (t: Tok[]) => t.map((x, n) => (x.space && n ? ' ' : '') + x.text).join('')

  return (
    <div className="line-breaks">
      {turn !== undefined && <header><h3>Turn {turn + 1}, {(turn % 2 === 0) !== !!piece.swapped?.includes(line.id) ? 'left' : 'right'} side</h3><Button small icon="swap" onClick={onSwap}>Swap side</Button></header>}
      <div ref={box} className={held ? 'cards dragging' : 'cards'} role="group" aria-label="Words to stress. Arrow keys go from word to word, Space stresses one.">
        {edges.slice(0, -1).map((from, k) => {
          const to = edges[k + 1]!
          return (
            <div key={k}>
              {k > 0 && (
                <div className="bar">
                  <span role="separator" tabIndex={0} className="grip" aria-label={`Break ${k}, before “${toks[from]!.text}”. Arrow keys move it, Delete removes it.`} aria-valuemin={1} aria-valuemax={Math.max(1, toks.length - 1)} aria-valuenow={from} aria-orientation="horizontal"
                    onPointerDown={(e) => drag(e, k - 1)} onPointerMove={(e) => drag(e, k - 1)} onPointerUp={(e) => drag(e, k - 1)} onPointerCancel={(e) => drag(e, k - 1)} onKeyDown={(e) => keys(e, k - 1)}><Icon name="grip" /></span>
                  <Button icon="left" only quiet small disabled={from <= edges[k - 1]! + 1} onClick={() => set(k - 1, from - 1)}>One word earlier</Button>
                  <Button icon="right" only quiet small disabled={from >= to - 1} onClick={() => set(k - 1, from + 1)}>One word later</Button>
                  <Button icon="close" only quiet small onClick={() => onBreaks(breaks.filter((_, n) => n !== k - 1))}>Remove this break</Button>
                </div>
              )}
              <p className="card">
                {toks.slice(from, to).map((t, n) => <span key={from + n}>{t.space && from + n ? ' ' : ''}<button type="button" className="word" data-w={from + n} aria-pressed={stressed.includes(from + n)} tabIndex={from + n === Math.min(at, toks.length - 1) ? 0 : -1} onFocus={() => setAt(from + n)} onKeyDown={(e) => walk(e, from + n)} onClick={() => toggle(from + n)}>{t.text}</button></span>)}
                {to - from > 1 && !whole && <button type="button" className="split" disabled={full} onClick={() => split(from, to)}><Icon name="split" />Split<span className="hide"> {inMarks(shorten(say(toks.slice(from, to)), 40))}</span></button>}
              </p>
            </div>
          )
        })}
      </div>
      {full && <p className="soft">Ten slides is the most.</p>}
      <div className="row tight">
        {stressed.length > 0 && <Button small quiet onClick={() => stress([])}>Stress no words</Button>}
        {line.stress && <Button small quiet onClick={() => editLine(line.id, { stress: undefined }, 'Back to natural stress')}>Back to natural stress</Button>}
        {!whole && piece.breaks[line.id] && <Button small quiet onClick={onReset}>Back to natural breaks</Button>}
      </div>
    </div>
  )
}
