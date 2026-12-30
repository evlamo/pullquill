import { useEffect, useMemo, useRef, useState } from 'react'
import { LOOK_LIST } from '../../looks/index.ts'
import type { LookId } from '../../scene/types.ts'
import { addLine, addOwnLine, editBook, editLine, linePiece, notRead, pasteLines, removeLine, setLook, type Pasted } from '../../store/actions.ts'
import { isLost, type Line } from '../../store/model.ts'
import { saveSettings, useStore } from '../../store/store.ts'
import { chapterAt, looseEnd } from '../../text/book.ts'
import { matchLine, type DiffPart } from '../../text/match.ts'
import { widenToSentence } from '../../text/sentences.ts'
import { showLine } from '../../text/shown.ts'
import { suggestLines, type Suggestion } from '../../text/suggest.ts'
import { Button, Check, Dialog, Field, Icon, MoodPick, MoodTab, once, usePhone } from '../bits.tsx'
import { Borrowed, chapterName, DownloadPiece, Places, restyle, Stamp, type Work } from '../common.tsx'
import { Edge } from '../edge.tsx'
import { Reader, type ReaderHandle } from '../reader.tsx'
import { Player, usePrepared } from '../stage.tsx'
import { pickLine, pickPiece, useUi } from '../state.ts'

export function Lines({ w }: { w: Work }) {
  const { rec, series, book, lines } = w
  const phone = usePhone()
  const picked = useUi((s) => s.line[rec.id])
  const settings = useStore((s) => s.settings)
  const doc = useStore((s) => s.doc)
  const reader = useRef<ReaderHandle>(null)
  const [at, setAt] = useState(0)
  const [cue, setCue] = useState(0)
  const [pasting, setPasting] = useState(false)
  const [full, setFull] = useState(false)
  const [open, setOpen] = useState(!phone)
  // Zooming in can turn the wide screen into the small one. The book keeps its room then.
  useEffect(() => setOpen(!phone), [phone])

  const line = lines.find((l) => l.id === picked) ?? lines[0]
  const piece = useMemo(() => (line && !isLost(line) ? linePiece(doc, line) : null), [doc, line])
  const { p, lost } = usePrepared(piece)

  const play = (id: string, find = false) => {
    pickLine(rec.id, id)
    // Pieces follows to this line, unless a conversation or another piece is open there.
    if (doc.pieces[useUi.getState().piece[rec.id] ?? '']?.kind === 'line') pickPiece(rec.id, '')
    setCue((n) => n + 1)
    // Read fresh: the line may have moved to another place a moment ago.
    const l = useStore.getState().doc.lines[id]
    if (find && l?.source === 'book') reader.current?.goTo(l.start, { center: true })
  }
  const mark = (a: number, b: number) => play(addLine(rec.id, a, b))

  // Open at the line being played, so the page and the stage agree.
  useEffect(() => {
    if (!book || line?.source !== 'book') return
    const find = () => reader.current?.goTo(line.start, { center: true })
    find()
    // The page changes height when its own lettering arrives.
    void document.fonts.ready.then(find)
  }, [book])

  const drawer = <Drawer w={w} line={line} open={open} setOpen={setOpen} onPlay={(id) => play(id, true)} onPaste={() => setPasting(true)} />
  const stamp = line && <Stamp line={line} onFind={book && line.source === 'book' ? () => { setFull(false); reader.current?.goTo(line.start, { center: true }) } : undefined} />
  const page = book ? (
    <div className="page-side">
      <div className="page-tools">
        <label className="jump"><span className="hide">Chapter</span>
          <select value={book.chapters[chapterAt(book, at)]!.id} onChange={(e) => reader.current?.goTo(book.starts[book.chapters.find((c) => c.id === e.target.value)!.start]!)}>
            {book.chapters.map((c) => <option key={c.id} value={c.id}>{c.title.trim() || 'Untitled chapter'}</option>)}
          </select>
        </label>
        <span className="sizes" role="group" aria-label="Text size">
          <Button quiet small disabled={settings.textSize === 0} onClick={() => void saveSettings({ textSize: (settings.textSize - 1) as 0 | 1 })}><span aria-hidden="true">A−</span><span className="hide">Smaller text</span></Button>
          <Button quiet small disabled={settings.textSize === 2} onClick={() => void saveSettings({ textSize: (settings.textSize + 1) as 1 | 2 })}><span aria-hidden="true">A+</span><span className="hide">Larger text</span></Button>
        </span>
      </div>
      <Reader book={book} lines={lines} selected={line?.id} size={settings.textSize} onMark={mark} onSelect={(id) => play(id)} onPlace={setAt} handle={reader} />
    </div>
  ) : <NoText w={w} onPaste={() => setPasting(true)} />

  const places = line && <Places line={line} lines={lines} onMoved={() => play(line.id, true)} />
  const stage = (
    <section className="stage" aria-label="Preview">
      {!rec.named && <NameForm w={w} />}
      {piece && line ? (
        <>
          {lost && <p className="note bad" role="alert">The lettering could not be loaded. Reload the page and it will come back. Your marks are safe.</p>}
          <Player p={p} cue={`${line.id}${cue}`} overlay={settings.overlay} />
          <p className="under">{stamp} {places}</p>
          <Borrowed p={p} />
          <LookSwitch look={series.look} onLook={(look) => restyle(series.id, () => { setLook(series.id, { look }); setCue((n) => n + 1) })} />
          <DownloadPiece piece={piece} p={p} onStart={() => setFull(false)} asking={!rec.named} />
        </>
      ) : line ? (
        <div className="stage-empty"><p>{line.was ?? line.words}</p><p>{stamp}</p></div>
      ) : (
        <div className="stage-empty"><p><b>Drag across a line.</b> It plays here at once, as a finished video.</p><p>On a phone, tap the first word, then the last. Double click takes a whole sentence.</p></div>
      )}
    </section>
  )

  return (
    <div className={`lines ${book ? '' : 'no-book'}`}>
      <h1 className="hide">Lines from {rec.title || 'your book'}</h1>
      {book && <Edge book={book} rec={rec} lines={lines} at={at} selected={line?.id} flat={phone} onMove={(pos) => reader.current?.goTo(pos)} onLine={(id) => play(id, true)} />}
      <div className="middle">
        {page}
        {drawer}
      </div>
      {phone ? (
        <div className="dock">
          {piece && line ? (
            <>
              <button type="button" className="thumb" onClick={() => setFull(true)}><Player p={p} cue={`${line.id}${cue}`} bare paused={full} /><span className="thumb-full"><Icon name="full" /></span><span className="hide">Open the preview full screen</span></button>
              <div className="dock-words">{!rec.named && !full ? <NameForm w={w} /> : <><p className="dock-line">{showLine(line, book).text}</p><p className="under">{stamp} {places}</p></>}</div>
              <DockGet onOpen={() => setFull(true)} />
            </>
          ) : line ? <div className="dock-words"><p className="dock-line">{line.was ?? line.words}</p><p className="under">{stamp}</p></div>
            : <p className="dock-words">Tap the first word of a line, then the last. It plays right here.</p>}
        </div>
      ) : stage}
      {phone && full && <Dialog title="Preview" dark onClose={() => setFull(false)}>{stage}</Dialog>}
      {pasting && <PasteLines w={w} onClose={() => setPasting(false)} onPlay={(id) => play(id, true)} />}
    </div>
  )
}

const DockGet = ({ onOpen }: { onOpen: () => void }) => <Button className="dock-get" main icon="down" onClick={onOpen}>Get it</Button>

/** One small form, asked once, and easy to skip. */
function NameForm({ w: { rec } }: { w: Work }) {
  const pen = useStore((s) => s.settings.pen)
  const [title, setTitle] = useState(rec.title)
  const [name, setName] = useState(rec.pen || pen)
  const save = () => {
    editBook(rec.id, { title: title.trim(), pen: name.trim(), named: true })
    if (name.trim() && !pen) void saveSettings({ pen: name.trim() })
  }
  return (
    <form className="name-form" onSubmit={(e) => { e.preventDefault(); save() }}>
      <Field label="Book title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" maxLength={200} />
      <Field label="Pen name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={120} />
      <Button small type="submit">Save</Button>
      <Button small quiet onClick={() => editBook(rec.id, { named: true })}>Skip</Button>
    </form>
  )
}

export function LookSwitch({ look, onLook }: { look: LookId; onLook: (l: LookId) => void }) {
  const n = LOOK_LIST.findIndex((l) => l.id === look)
  const by = (d: number) => onLook(LOOK_LIST[(n + d + LOOK_LIST.length) % LOOK_LIST.length]!.id)
  return (
    <div className="look-switch">
      <Button icon="left" only quiet onClick={() => by(-1)}>Previous look</Button>
      <label><span className="hide">Look</span><select value={look} onChange={(e) => onLook(e.target.value as LookId)}>{LOOK_LIST.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <Button icon="right" only quiet onClick={() => by(1)}>Next look</Button>
    </div>
  )
}

function NoText({ w, onPaste }: { w: Work; onPaste: () => void }) {
  const { rec } = w
  const [says, setSays] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const add = async (f?: File) => {
    if (!f) return
    const { attachText } = await import('./newtext.ts')
    setSays(await attachText(rec.id, f))
  }
  return (
    <div className="no-text">
      <h2>Your own lines, no book open</h2>
      <p>These play as they are and say “Your words, not checked”. Add the book, and each line is looked up in it. The ones that match become Exact.</p>
      <div className="row">
        <Button onClick={() => input.current?.click()} icon="open">Add the book</Button>
        <Button onClick={onPaste} icon="plus">Paste more lines</Button>
      </div>
      <input ref={input} type="file" className="hide" tabIndex={-1} aria-label="Choose the manuscript" onChange={(e) => { void add(e.target.files?.[0]); e.target.value = '' }} />
      {says && <p className="note" role="alert">{says}</p>}
    </div>
  )
}

function Drawer({ w, line, open, setOpen, onPlay, onPaste }: { w: Work; line?: Line; open: boolean; setOpen: (v: boolean) => void; onPlay: (id: string) => void; onPaste: () => void }) {
  const { rec, book, lines } = w
  const [ideas, setIdeas] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  // While the ideas are open the author is reading those, so the list stays where it is.
  useEffect(() => { if (!ideas) list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [line?.id])
  return (
    <section className={`drawer ${open ? 'open' : ''}`} aria-label="Marked lines">
      <header>
        <button type="button" className="drawer-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'below' : 'up'} /><h2>{lines.length === 1 ? '1 line' : `${lines.length} lines`}</h2></button>
        <Button small quiet icon="plus" onClick={onPaste}>Paste lines</Button>
        {book && <Button small quiet aria-expanded={ideas} onClick={() => { setIdeas(!ideas); setOpen(true) }}>Show me some lines</Button>}
      </header>
      {open && (
        <div className="drawer-in">
          {ideas && book && <Ideas w={w} onClose={() => setIdeas(false)} onMarked={onPlay} />}
          {!lines.length && !ideas && <p className="soft pad">Nothing marked yet. Drag across a line you love. Readers may have done some of the work: lines they highlight in ebooks are a good place to start, and you can paste them in.</p>}
          <ul ref={list} className="line-list">
            {lines.map((l) => <Row key={l.id} w={w} line={l} on={l.id === line?.id} onPlay={() => onPlay(l.id)} />)}
          </ul>
          {rec.scope === 'chapter' && book && lines.length > 0 && <p className="soft pad">Only {book.chapters.length === 1 ? 'one chapter is' : 'part of the book is'} open, so Pullquill can’t tell which lines come late in the story.</p>}
        </div>
      )}
    </section>
  )
}

function Row({ w, line, on, onPlay }: { w: Work; line: Line; on: boolean; onPlay: () => void }) {
  const { book, lines } = w
  const [typing, setTyping] = useState(false)
  const shown = showLine(line, book)
  const loose = line.source === 'book' && book ? looseEnd(book.text, line.end) : null
  const whole = book && line.source === 'book' ? widenToSentence(book, line.start, line.end) : null
  const canWiden = whole && (whole[0] < line.start || whole[1] > line.end)
  const move = (start: number, end: number) => editLine(line.id, { start, end, words: book!.text.slice(start, end) }, 'Change where a line ends')
  return (
    <li className={on ? 'on' : ''}>
      <div className="line-head">
        <button type="button" className="line-play" aria-pressed={on} onClick={onPlay}><MoodTab mood={line.mood} /><span className="line-words">{shown.text || line.words}</span></button>
        <Button icon="trash" only quiet small onClick={once(() => removeLine(line.id))}>Remove this line</Button>
      </div>
      <p className="line-state"><Stamp line={line} /> <Places line={line} lines={lines} onMoved={onPlay} /></p>
      {on && !isLost(line) && (
        <div className="line-more">
          <MoodPick value={line.mood} onChange={(mood) => editLine(line.id, { mood }, 'Change the mood')} />
          <div className="row tight">
            {canWiden && <Button small onClick={() => move(whole[0], whole[1])}>Whole sentence</Button>}
            {loose && <Button small onClick={() => move(line.start, line.end - 1)}>Leave off the {loose}</Button>}
            {shown.spoken && !shown.added.open && !shown.added.close && line.quotes !== 'both' && <Button small onClick={() => editLine(line.id, { quotes: 'both' })}>This is spoken. Add quotation marks?</Button>}
            {(shown.added.open || shown.added.close) && <Button small onClick={() => editLine(line.id, { quotes: 'printed' })}>Without the added {shown.added.open && shown.added.close ? 'marks' : 'mark'}</Button>}
            {line.quotes === 'printed' && !shown.unsure && <Button small onClick={() => editLine(line.id, { quotes: 'auto' })}>Fix split quotation marks</Button>}
            <Button small quiet icon="edit" onClick={() => setTyping(true)}>Retype it</Button>
          </div>
          <Check label="Show in capitals" checked={!!line.capitals} onChange={(capitals) => editLine(line.id, { capitals })} />
        </div>
      )}
      {typing && <Retype line={line} text={shown.text} book={book} onClose={() => setTyping(false)} />}
    </li>
  )
}

function Retype({ line, text, book, onClose }: { line: Line; text: string; book: Work['book']; onClose: () => void }) {
  const was = line.source === 'own' ? line.words : text
  const [t, setT] = useState(was)
  const m = useMemo(() => (book && t.trim() ? matchLine(t, book, line.start) : null), [t, book])
  const exact = m?.kind === 'exact' ? m : null
  const save = () => {
    // The same words again change nothing, least of all their place in the book.
    if (t.trim() === was.trim()) return onClose()
    if (exact) editLine(line.id, { source: 'book', start: exact.start, end: exact.end, words: book!.text.slice(exact.start, exact.end), quotes: exact.quotes, note: undefined, near: undefined, ...(exact.start === line.start ? {} : { lateCleared: undefined }) }, 'Retype a line')
    else editLine(line.id, { source: 'own', words: t.replace(/\s+/g, ' ').trim(), start: 0, end: 0, quotes: 'auto', note: book ? 'retyped' : 'yours', near: line.near ?? (line.source === 'book' && !isLost(line) ? line.start : undefined), lateCleared: undefined }, 'Retype a line')
    onClose()
  }
  return (
    <Dialog title="Retype this line" onClose={onClose}>
      <label className="field"><span>The words for this piece</span><textarea rows={5} value={t} onChange={(e) => setT(e.target.value)} /></label>
      <p className="soft" role="status">{exact ? 'This matches your book, so it stays Exact.' : book ? 'This differs from your book, so it will say “Your wording”. The book itself is never changed.' : 'It will say “Your words, not checked”.'}</p>
      <div className="row"><Button main disabled={!/[\p{L}\p{N}]/u.test(t)} onClick={save}>Use these words</Button><Button onClick={onClose}>Keep it as it was</Button></div>
    </Dialog>
  )
}

function PasteLines({ w, onClose, onPlay }: { w: Work; onClose: () => void; onPlay: (id: string) => void }) {
  const { rec, book } = w
  const [text, setText] = useState('')
  const [got, setGot] = useState<Pasted | null>(null)
  const [left, setLeft] = useState<Pasted['close']>([])
  const [told, setTold] = useState(false)
  /** The first try to close with lines still open says so. The second one leaves them out. */
  const close = () => (left.length && !told ? setTold(true) : onClose())
  const look = () => {
    const r = pasteLines(rec.id, text)
    if (r.first) onPlay(r.first)
    if (!r.close.length && !r.left.length && !r.over && !(book && r.own)) return onClose()
    setGot(r)
    setLeft(r.close)
  }
  const settle = (c: Pasted['close'][number], use: 'book' | 'mine') => {
    onPlay(use === 'book' ? addLine(rec.id, c.match.start, c.match.end) : addOwnLine(rec.id, c.words, 'retyped', c.match.start))
    const rest = left.filter((x) => x !== c)
    setLeft(rest)
    if (!rest.length && !got!.left.length && !got!.over) onClose()
  }
  return (
    <Dialog title={got ? (left.length ? 'Not the same as your book' : 'Your lines are in') : 'Paste lines you already have'} onClose={close} wide={!!got}>
      {!got ? (
        <>
          <label className="field"><span>One line per paragraph</span><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>
          <p className="soft">{book ? 'Each one is looked up in your book. Lines readers have highlighted are a good place to start. A name, title or page number after a line is left off, and you are told.' : 'With no book open, these say “Your words, not checked”.'}</p>
          <div className="row"><Button main disabled={!/[\p{L}\p{N}]/u.test(text)} onClick={look}>{book ? 'Find them in my book' : 'Use these lines'}</Button></div>
        </>
      ) : (
        <>
          {(got.exact > 0 || got.own > 0) && <p role="status">{[got.exact && `${got.exact} matched your book and ${got.exact === 1 ? 'is' : 'are'} marked.`, got.own && `${got.own === 1 ? '1 line is' : `${got.own} lines are`} not in your book. You can still use ${got.own === 1 ? 'it' : 'them'}.`].filter(Boolean).join(' ')}</p>}
          {got.over > 0 && <p className="note">{notRead(got.over)}</p>}
          {told && left.length > 0 && (
            <div className="note" role="alert">
              <p>{left.length === 1 ? '1 line still waits for your answer.' : `${left.length} lines still wait for your answer.`}</p>
              <div className="row tight"><Button small onClick={onClose}>{left.length === 1 ? 'Leave it out' : 'Leave them out'}</Button></div>
            </div>
          )}
          {got.left.length > 0 && <LeftOff left={got.left} />}
          <ul className="diffs">
            {left.map((c) => (
              <li key={c.words}>
                <p className="bad"><b>{c.match.says}</b></p>
                <p className="diff">{c.match.diff.map((d, n) => <Part key={n} d={d} />)}</p>
                <p className="soft"><del>Struck out</del> is only in yours. <ins>Marked</ins> is only in the book.</p>
                {c.match.skips && <p>Left out: “{c.match.skips}” To use it too, mark the whole passage in your book.</p>}
                <div className="row">{!c.match.skips && <Button main onClick={() => settle(c, 'book')}>Use the book’s version</Button>}<Button onClick={() => settle(c, 'mine')}>Keep my wording</Button></div>
              </li>
            ))}
          </ul>
          {!left.length && <div className="row"><Button main onClick={onClose}>Done</Button></div>}
        </>
      )}
    </Dialog>
  )
}

/** One piece of the comparison. A space is shown only where the text has one, and it stays outside the mark. */
function Part({ d }: { d: DiffPart }) {
  if (d.kind === 'same') return d.text
  const [Mark, whose] = d.kind === 'yours' ? ['del', 'Yours'] as const : ['ins', 'Book'] as const
  const words = d.text.trimStart()
  return <>{words !== d.text && ' '}<Mark><span className="hide"> {whose}: </span>{words}</Mark></>
}

/** Names what was not taken for part of a line, so nothing disappears in silence. */
function LeftOff({ left }: { left: string[] }) {
  const each = [...new Set(left)]
  return (
    <div className="left-off">
      <p><b>Left off, because it isn’t part of the line:</b></p>
      <ul>{each.slice(0, 8).map((l) => <li key={l}>{l}</li>)}</ul>
      {each.length > 8 && <p className="soft">And {each.length - 8} more like these.</p>}
    </div>
  )
}

function Ideas({ w, onClose, onMarked }: { w: Work; onClose: () => void; onMarked: (id: string) => void }) {
  const { rec, book, lines } = w
  const all = useMemo<Suggestion[]>(() => (book ? suggestLines(book) : []), [book])
  const [skip, setSkip] = useState(0)
  const fresh = all.filter((s) => !lines.some((l) => l.source === 'book' && l.start < s.end && l.end > s.start))
  const ten = fresh.slice(skip, skip + 10)
  return (
    <div className="ideas">
      <p>A simple word pattern picks these, not AI. Expect to skip most of them. Better still, start with lines readers have already highlighted, and paste them in.</p>
      {!ten.length && <p className="soft">Nothing more to show in this text.</p>}
      <ul>
        {ten.map((s) => (
          <li key={s.start}>
            <span>{book!.text.slice(s.start, s.end)} <small className="soft">{chapterName(book!.chapters[chapterAt(book!, s.start)]!.title)}</small></span>
            <Button small onClick={() => onMarked(addLine(rec.id, s.start, s.end))}>Mark it</Button>
          </li>
        ))}
      </ul>
      <div className="row tight">
        {fresh.length > skip + 10 && <Button small onClick={() => setSkip(skip + 10)}>Ten more</Button>}
        <Button small quiet onClick={onClose}>Close these</Button>
      </div>
    </div>
  )
}
