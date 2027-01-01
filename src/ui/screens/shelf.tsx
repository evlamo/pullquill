import { useState } from 'react'
import { editSeries, removeBook, reorderBook } from '../../store/actions.ts'
import { booksOf, linesShown, MAX_SERIES, titleOf, type BookRec, type Series } from '../../store/model.ts'
import { useStore } from '../../store/store.ts'
import { BackupButtons } from '../backup.tsx'
import { Button, once, typed, useDevice } from '../bits.tsx'
import { trySample, useOpener } from '../common.tsx'
import { weekNote } from '../engine.ts'
import { Link } from '../router.tsx'
import { setUi } from '../state.ts'

export default function Shelf() {
  const doc = useStore((s) => s.doc)
  const kept = useStore((s) => s.storage === 'ok')
  const repairNote = useStore((s) => s.repairNote)
  const unreadable = useStore((s) => s.opening === 'unreadable')
  const open = useOpener()
  const device = useDevice()
  const [over, setOver] = useState(false)
  const all = doc.shelf.map((id) => doc.series[id]).filter((s): s is Series => !!s)
  return (
    <main className={`plain shelf ${over ? 'over' : ''}`} id="main"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false) }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void open.take(e.dataTransfer.files[0]) }}>
      <header className="screen-head">
        <div><h1>Your shelf</h1><p className="soft">{kept ? 'This shelf lives in this browser.' : 'Not saved in this browser right now.'} {weekNote() || 'Make a backup to be safe.'}</p></div>
        <div className="row"><Button main onClick={open.choose} disabled={open.busy}>Open a chapter</Button><Button onClick={open.paste}>Paste text</Button></div>
      </header>
      {open.node}
      {!all.length && !unreadable && (
        <section className="empty-shelf">
          <h2>Nothing here yet</h2>
          <p>Open a Word file, an EPUB or plain text. One chapter is enough. It stays on this {device}.</p>
          <p><button type="button" className="link" onClick={() => void trySample()}>Try it with Jane Eyre</button>, if you would rather look around first.</p>
        </section>
      )}
      {all.map((s) => <Group key={s.id} s={s} />)}
      <section className="shelf-foot">
        <h2>Backup</h2>
        <p>Keep your backup private. It can contain manuscripts, marks, covers, posts and settings. Check the note for anything missing.</p>
        <BackupButtons />
        {repairNote && <details><summary>Repairs on opening</summary><p style={{ overflowWrap: 'anywhere' }}>{repairNote}</p></details>}
        {all.length > 0 && !all.some((s) => s.sample) && <p><button type="button" className="link" onClick={() => void trySample()}>Add the Jane Eyre sample</button></p>}
      </section>
    </main>
  )
}

function Group({ s }: { s: Series }) {
  const doc = useStore((x) => x.doc)
  const books = booksOf(doc, s.id)
  const opener = useOpener(s.id)
  const grouped = books.length > 1 || !!s.name
  return (
    <section className="group">
      {grouped ? (
        <header>
          <label className="series-name"><span className="hide">Series name</span><input value={s.name} placeholder="Name this series" maxLength={120} readOnly={s.sample} onChange={typed((e) => editSeries(s.id, { name: e.target.value }, 'Rename the series'))} /></label>
          {s.sample ? <p className="soft">Sample. Both novels are in the public domain, and the covers were drawn by our code.</p> : books.length < MAX_SERIES && <Button small icon="plus" onClick={opener.choose}>Add a book to this series</Button>}
        </header>
      ) : null}
      {opener.node}
      <ul>{books.map((b, n) => <Row key={b.id} b={b} n={n} of={books.length} s={s} />)}</ul>
      {!grouped && <Button small quiet icon="plus" onClick={opener.choose}>Add another book to make a series</Button>}
    </section>
  )
}

function Row({ b, n, of, s }: { b: BookRec; n: number; of: number; s: Series }) {
  const doc = useStore((x) => x.doc)
  const cover = useStore((x) => (b.cover ? x.coverUrls[b.cover] : undefined))
  const lines = linesShown(doc, b.id).length
  const facts = [b.hasText ? `${b.words.toLocaleString('en-US')} words` : 'No manuscript', lines === 1 ? '1 line' : `${lines} lines`, b.pieceIds.length === 1 ? '1 piece' : `${b.pieceIds.length} pieces`]
  return (
    <li className="book-row">
      <Link to={`/book/${b.id}/lines`} className="book-cover" tabIndex={-1} aria-hidden="true">{cover ? <img src={cover} alt="" /> : <span style={{ borderColor: b.accent ?? undefined }}>{titleOf(b)}</span>}</Link>
      <div className="book-words">
        <h2><Link to={`/book/${b.id}/lines`}>{titleOf(b)}</Link></h2>
        <p>{b.pen}</p>
        <p className="soft">{facts.join(', ')}.</p>
      </div>
      <div className="book-acts">
        {of > 1 && !s.sample && <><Button icon="up" only quiet disabled={n === 0} onClick={() => reorderBook(s.id, b.id, -1)}>{`Move ${titleOf(b)} earlier`}</Button><Button icon="below" only quiet disabled={n === of - 1} onClick={() => reorderBook(s.id, b.id, 1)}>{`Move ${titleOf(b)} later`}</Button></>}
        {!b.sample && <Button small onClick={() => setUi({ details: b.id })}>Details</Button>}
        <Button icon="trash" only quiet onClick={once(() => removeBook(b.id))}>{`Delete ${titleOf(b)}`}</Button>
      </div>
    </li>
  )
}
