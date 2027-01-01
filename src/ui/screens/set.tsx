import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { anyOf, captionFor, ended, FORMATS, kindName, pieceLabel, repeats, sizedName, typeName } from '../../kit/caption.ts'
import { niceDate, postDate, today } from '../../kit/export.ts'
import { fillSet, lateLast, linesOutside, missingMoods, pieceIsLate, SET_AIM } from '../../kit/fill.ts'
import { makeSet, useJobs } from '../../kit/jobs.ts'
import { leftOut, savedAsIs, stopOf } from '../../kit/ready.ts'
import { LOOKS } from '../../looks/index.ts'
import { PLACES, settingsFor } from '../../scene/compose.ts'
import { FRAMES, type Format, type Step } from '../../scene/types.ts'
import { addPieces, editBook, editPiece, keepPiece, linePiece, movePiece, removePiece, varySet } from '../../store/actions.ts'
import { draftId, isEnough, isLost, titleOf, type Mix, type Piece } from '../../store/model.ts'
import { bookOf, toast, useStore, useTexts } from '../../store/store.ts'
import { Button, Check, Choice, CopyButton, Field, MoodTab, once, usePhone } from '../bits.tsx'
import { Borrowed, DownloadPiece, restyle, Stamp, type Work } from '../common.tsx'
import { Edge } from '../edge.tsx'
import { go, Link } from '../router.tsx'
import { Player, Still, usePrepared } from '../stage.tsx'
import { Phone } from '../phone.tsx'
import { pickLine, pickPiece, setUi, useUi } from '../state.ts'

const RHYTHM = [{ id: 1, name: 'Every day' }, { id: 2, name: 'Every 2 days' }, { id: 3, name: 'Every 3 days' }, { id: 7, name: 'Once a week' }]

export function SetScreen({ w }: { w: Work }) {
  const { rec, series, lines, book } = w
  const doc = useStore((s) => s.doc)
  const picked = useUi((s) => s.piece[rec.id])
  const phone = usePhone()
  const running = useJobs((s) => s.jobs.some((j) => j.kind === 'set' && j.bookId === rec.id && (j.state === 'running' || j.state === 'packing')))
  const run = useRef<HTMLOListElement>(null)
  const [carried, setCarried] = useState<string | null>(null)

  const video = useStore((s) => s.video)
  const texts = useTexts((s) => s.n)
  const credit = useStore((s) => s.settings.credit)

  const pieces = useMemo(() => rec.pieceIds.map((id) => doc.pieces[id]).filter((p): p is Piece => !!p), [rec.pieceIds, doc.pieces])
  // The manuscript arriving changes what bookOf returns.
  const stops = useMemo(() => pieces.map((p) => stopOf(p, doc, bookOf, video)), [pieces, doc, video, texts])
  const coverUrls = useStore((s) => s.coverUrls)
  const saved = useMemo(() => pieces.map((p) => savedAsIs(p, { doc, book: bookOf, credit, coverUrls })), [pieces, doc, credit, texts, coverUrls])
  const some = stops.filter((s) => !s).length
  const at = Math.max(0, pieces.findIndex((p) => p.id === picked))
  const piece = pieces[at]
  const good = lines.filter((l) => !isLost(l))
  const missing = missingMoods(doc, rec)
  const again = useMemo(() => repeats(pieces, doc, bookOf), [pieces, doc, book])
  const captions = again.filter((x) => !x).length

  useEffect(() => { run.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [piece?.id])

  const outside = linesOutside(doc, rec, good)
  const fill = (aim = SET_AIM) => {
    // Read now, not when the screen was last drawn, so a second press sees what the first one added.
    const now = useStore.getState().doc
    const more = now.books[rec.id] ? fillSet(now, now.books[rec.id]!, good, book, aim, video !== 'none') : []
    if (!more.length) return toast('Every marked line is already here in each kind. Mark a few more lines to add variety.')
    addPieces(rec.id, more, (ids, d) => lateLast(ids, d, bookOf))
    pickPiece(rec.id, more[0]!.id)
    const left = outside.length - new Set(more.flatMap((p) => p.lineIds)).size
    toast(`${more.length} ${more.length === 1 ? 'post' : 'posts'} added.${left > 0 ? ` ${left} marked ${left === 1 ? 'line' : 'lines'} did not fit in twelve.` : pieces.length + more.length < SET_AIM ? ' Mark more lines to reach 12.' : ''}`, { undo: true })
  }

  // Finished in Pieces, and never added.
  const waiting = (['scene', 'trope'] as const).map((kind) => doc.pieces[draftId(rec.id, kind)]).filter((p): p is Piece => !!p && isEnough(p) && !p.lineIds.some((id) => isLost(doc.lines[id]!)))
  const unadded = waiting.map((p) => <p key={p.id} className="note">{p.kind === 'scene' ? 'A conversation' : 'A trope piece'} you made is not in this set: {ended(pieceLabel(p, doc, bookOf, 50))} <button type="button" className="link" onClick={once(() => pickPiece(rec.id, keepPiece(p).id))}>Add it</button></p>)

  if (!pieces.length) {
    return (
      <div className="set empty">
        <h1>Your set</h1>
        <p>A set is about a month of posts for this book, in order, with captions. {good.length ? `You have marked ${good.length === 1 ? '1 line' : `${good.length} lines`}.` : 'It starts with the lines you mark.'}</p>
        {good.length ? <Button main disabled={video === 'checking'} onClick={once(() => fill())}>Fill my set</Button> : <Button main onClick={() => go(`/book/${rec.id}/lines`)}>Mark some lines</Button>}
        <p className="soft">{video === 'none' ? 'This browser can’t make video, so it makes a mix of carousels and graphics from your lines.' : 'It makes a mix of videos, carousels and graphics from your lines.'} You can move, swap or remove any of them.</p>
        {unadded}
      </div>
    )
  }
  return (
    <div className="set">
      <header className="screen-head">
        <div>
          <h1>{pieces.length} {pieces.length === 1 ? 'post' : 'posts'}</h1>
          {!good.some((l) => l.mood) ? <p className="soft">No line has a mood yet. Moods help mix the set.</p> : missing.length > 0 && <p className="soft">No post yet for {anyOf(missing.map((m) => m.name))}.</p>}
          {captions < pieces.length && <p className="soft">{captions === 1 ? '1 caption' : `${captions} captions`} for {pieces.length} posts. Change a caption below to give a post its own.</p>}
        </div>
        <div className="row">
          {pieces.length < SET_AIM && <Button disabled={video === 'checking'} onClick={once(() => fill())}>Fill my set</Button>}
          <Button main icon="down" disabled={running || !some} onClick={once(() => makeSet(rec.id))}>{running ? 'Making the set' : some && some < pieces.length ? `Download ${some} of ${pieces.length} posts` : 'Download the set'}</Button>
        </div>
      </header>
      {some < pieces.length && <p className="note">{leftOut(stops)}</p>}
      {outside.length > 0 && (
        <p className="note">{outside.length === 1 ? '1 line you marked is' : `${outside.length} lines you marked are`} not in this set{outside.length > 2 ? ', among them' : ''}: {ended(outside.slice(0, 2).map((l) => pieceLabel(linePiece(doc, l), doc, bookOf, 50)).join(' / '))} <button type="button" className="link" onClick={once(() => fill(pieces.length + outside.length))}>{outside.length === 1 ? 'Add a post for it' : 'Add a post for each'}</button></p>
      )}
      {unadded}
      {!rec.where && !rec.whereAsked && !rec.sample && <WhereForm bookId={rec.id} />}
      {book && <Edge book={book} rec={rec} lines={lines} at={piece?.lineIds[0] ? (doc.lines[piece.lineIds[0]]?.start ?? 0) : 0} selected={piece?.lineIds[0]} flat onMove={() => undefined} onLine={(id) => { const p = pieces.find((x) => x.lineIds.includes(id)); if (p) pickPiece(rec.id, p.id) }} />}
      <ol className="run" ref={run} aria-label="Posts in order">
        {pieces.map((p, n) => {
          const date = postDate(rec.startDate, rec.everyDays, n)
          const f = FRAMES[p.size]
          return (
            <li key={p.id} className={carried === p.id ? 'carried' : ''} draggable={!phone} style={{ ['--w' as string]: f.w / f.h, ['--n' as string]: n } as CSSProperties}
              onDragStart={(e) => { setCarried(p.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id) }} onDragEnd={() => setCarried(null)}
              onDragOver={(e) => { if (carried) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); if (carried) movePiece(rec.id, carried, n); setCarried(null) }}>
              <MoodTab mood={doc.lines[p.lineIds[0] ?? '']?.mood} word={false} />
              <button type="button" aria-pressed={p.id === piece?.id} onClick={() => pickPiece(rec.id, p.id)}>
                <Still piece={p} />
                <span className="hide">Post {n + 1}: {typeName(p)}. {pieceLabel(p, doc, bookOf, 60)}</span>
              </button>
              <span className="run-under"><b>{n + 1}</b> {p.kind === 'line' ? sizedName(p) : kindName(p)}{saved[n] ? ', saved' : ''}<br />{date ? niceDate(date) : ''}{pieceIsLate(p, doc, bookOf) ? <em> Late</em> : null}{again[n] ? <span> Same caption</span> : null}{stops[n] ? <em> {stops[n].tag}</em> : null}</span>
            </li>
          )
        })}
      </ol>
      {pieces.length > 1 && <Check label="Vary the posts" note={`Neighbors take turns between the three backgrounds of ${LOOKS[series.look].name}, and the words move a little up or down.`} checked={!series.same} onChange={(on) => restyle(series.id, () => varySet(rec.id, on))} />}
      {piece && <One key={piece.id} w={w} piece={piece} at={at} count={pieces.length} />}
      <section className="dates">
        <h2>Dates and files</h2>
        <div className="row">
          <label className="field"><span>First post</span><input type="date" value={rec.startDate ?? ''} onChange={(e) => editBook(rec.id, { startDate: e.target.value || undefined }, 'Change the dates')} /></label>
          <Choice label="Rhythm" value={rec.everyDays} options={RHYTHM} onChange={(everyDays) => editBook(rec.id, { everyDays }, 'Change the rhythm')} />
        </div>
        {rec.startDate && rec.startDate < today() && <p className="note" role="status">This date has passed.</p>}
        <p className="soft">{rec.startDate ? 'File names begin with the post number and its date.' : 'Choose a first day and dates are added to the file names.'} The download holds every piece, your captions, and a plain list of what to post when. Pullquill never posts for you.</p>
        <Phone />
      </section>
    </div>
  )
}

/** Asked once, when there are captions for it to go in. */
function WhereForm({ bookId }: { bookId: string }) {
  const [where, setWhere] = useState('')
  return (
    <form className="where-form" onSubmit={(e) => { e.preventDefault(); editBook(bookId, { where: where.trim(), whereAsked: true }) }}>
      <Field label="None of these posts says where to read the book. Where is it?" value={where} maxLength={200} placeholder="yourname.com, or the shop it is in" onChange={(e) => setWhere(e.target.value)} />
      <Button type="submit" disabled={!where.trim()}>Add to every caption</Button>
      <Button quiet onClick={() => editBook(bookId, { whereAsked: true })}>Skip</Button>
    </form>
  )
}

function One({ w, piece, at, count }: { w: Work; piece: Piece; at: number; count: number }) {
  const { rec, series, lines } = w
  const doc = useStore((s) => s.doc)
  const { p } = usePrepared(piece)
  const [swapping, setSwapping] = useState(false)
  const caption = captionFor(piece, doc, bookOf)
  const date = postDate(rec.startDate, rec.everyDays, at)
  const line = doc.lines[piece.lineIds[0] ?? '']
  const swaps = useMemo(() => lines.filter((l) => !isLost(l) && l.id !== piece.lineIds[0]), [lines, piece])
  // A version is kept as steps from the series, so changing the look later still moves every post.
  const own = settingsFor(piece, series)
  const setMix = (c: Partial<Mix>) => editPiece(piece.id, { mix: { ground: 0, place: 0, ...piece.mix, ...c }, madeAt: undefined }, 'Change this version')
  /** Words and files that belonged to the old post do not fit the new one, and the author is told when they were made by hand. */
  const swap = (change: Partial<Piece>) => {
    const lost = [piece.caption !== undefined && 'caption' in change && 'the caption you wrote', Object.keys(piece.breaks).length > 0 && 'your own breaks'].filter(Boolean).join(' and ')
    editPiece(piece.id, { ...change, breaks: {}, madeAt: undefined }, 'Swap a piece', '')
    if (lost) toast(`Swapped, without ${lost}.`, { undo: true })
  }
  const step = (from: number, to: number) => ((to - from + 3) % 3) as Step
  const edit = () => {
    if (line) pickLine(rec.id, line.id)
    pickPiece(rec.id, piece.id)
    setUi({ work: { kind: piece.kind, format: piece.format } })
    go(`/book/${rec.id}/pieces`)
  }
  return (
    <section className="one" aria-label={`Post ${at + 1}`}>
      <div className="stage"><Player p={p} cue={piece.id} />{piece.kind === 'line' && line && <p className="under"><Stamp line={line} /></p>}<Borrowed p={p} /></div>
      <div className="one-side">
        <h2>{date ? niceDate(date) : `Post ${at + 1}`}<small>{typeName(piece)}</small></h2>
        <label className="field"><span>Caption</span><textarea rows={7} value={caption} onChange={(e) => editPiece(piece.id, { caption: e.target.value }, 'Edit a caption')} /></label>
        <div className="row tight">
          <CopyButton text={caption}>Copy caption</CopyButton>
          {piece.caption !== undefined && <Button quiet small onClick={() => editPiece(piece.id, { caption: undefined }, 'Reset a caption')}>Back to the built caption</Button>}
          <Button quiet small onClick={() => setUi({ details: rec.id })}>Where to read and hashtags</Button>
        </div>
        {!series.same && (
          <div className="row">
            <Choice label="Background of this post" value={own.ground} options={LOOKS[series.look].grounds.map((name, id) => ({ id, name }))} onChange={(g) => setMix({ ground: step(series.settings.ground, g) })} />
            <Choice label="Words" value={own.place} options={PLACES.map((id) => ({ id, name: { upper: 'Upper', middle: 'Middle', lower: 'Lower' }[id] }))} onChange={(x) => setMix({ place: step(PLACES.indexOf(series.settings.place), PLACES.indexOf(x)), placed: true })} />
          </div>
        )}
        <DownloadPiece piece={piece} p={p} main={false} />
        <div className="row tight">
          <Button icon="left" disabled={at === 0} onClick={() => movePiece(rec.id, piece.id, at - 1)}>Earlier</Button>
          <Button icon="right" disabled={at === count - 1} onClick={() => movePiece(rec.id, piece.id, at + 1)}>Later</Button>
          <Button icon="edit" onClick={edit}>Change it</Button>
          {piece.kind === 'line' && <Button icon="swap" aria-expanded={swapping} onClick={() => setSwapping(!swapping)}>Swap</Button>}
          <Button icon="trash" onClick={once(() => removePiece(piece.id))}>Remove</Button>
        </div>
        {swapping && (
          <div className="swap">
            <Choice label="Kind of file" value={piece.format} options={(['video', 'carousel', 'graphic'] as Format[]).map((id) => ({ id, name: FORMATS[id] }))} onChange={(format) => swap({ format, size: format === 'video' ? 'story' : 'feed' })} />
            <ul className="pick-list">{swaps.map((l) => <li key={l.id}><button type="button" onClick={() => { swap({ lineIds: [l.id], caption: undefined, seed: linePiece(doc, l).seed }); setSwapping(false) }}><MoodTab mood={l.mood} /><span>{pieceLabel(linePiece(doc, l), doc, bookOf, 90)}</span></button></li>)}</ul>
            {!swaps.length && <p className="soft">There is no other line to swap in. <Link to={`/book/${rec.id}/lines`}>Mark one in {titleOf(rec)}</Link></p>}
          </div>
        )}
      </div>
    </section>
  )
}
