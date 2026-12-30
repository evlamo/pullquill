import { useRef, useState } from 'react'
import { LOOKS } from '../looks/index.ts'
import { editBook, moveBook, movedBook } from '../store/actions.ts'
import { booksOf, MAX_SERIES, titleOf, type BookRec, type Doc } from '../store/model.ts'
import { useStore } from '../store/store.ts'
import { Button, Choice, Dialog, Field } from './bits.tsx'
import { CoverPick, NoVideo } from './common.tsx'
import { setUi, useUi } from './state.ts'

/** Everything about one book in one small form. It saves as you type. */
export function Details() {
  const id = useUi((s) => s.details)
  const doc = useStore((s) => s.doc)
  const file = useRef<HTMLInputElement>(null)
  /** A move that takes something away, until the author has agreed to it. */
  const [ask, setAsk] = useState<{ to: string | null; says: string } | null>(null)
  const [says, setSays] = useState<string | null>(null)
  const rec = id ? doc.books[id] : undefined
  if (!rec) return null
  const close = () => { setSays(null); setAsk(null); setUi({ details: null }) }
  const home = doc.series[rec.seriesId]!
  const set = (c: Parameters<typeof editBook>[1]) => editBook(rec.id, c)
  const others = Object.values(doc.series).filter((s) => !s.sample && s.id !== home.id && (s.name || s.bookIds.length > 0))
  const move = (to: string | null) => {
    setAsk(null)
    setSays(moveBook(rec.id, to) ? null : `That series already has ${MAX_SERIES} books.`)
  }
  const pick = (to: string | null) => {
    if (to === home.id) return setAsk(null)
    const cost = costOf(doc, rec, to)
    if (cost) setAsk({ to, says: cost })
    else move(to)
  }
  const replace = async (f?: File) => {
    if (!f) return
    const { attachText } = await import('./screens/newtext.ts')
    const r = await attachText(rec.id, f)
    setSays(r)
    if (r === null) close()
  }
  return (
    <Dialog title={titleOf(rec)} onClose={close}>
      <Field label="Title" value={rec.title} maxLength={200} onChange={(e) => set({ title: e.target.value, named: true })} />
      <Field label="Pen name" value={rec.pen} maxLength={120} onChange={(e) => set({ pen: e.target.value })} />
      <Field label="Short line on the end card" value={rec.note} maxLength={60} placeholder="Out March 3" onChange={(e) => set({ note: e.target.value })} />
      <Field label="Where to read it" value={rec.where} maxLength={200} placeholder="yourname.com, or the shop it is in" hint="Goes in your captions." onChange={(e) => set({ where: e.target.value, whereAsked: true })} />
      <Field label="Hashtags" value={rec.tags} maxLength={400} hint="Only the ones you type are used." onChange={(e) => set({ tags: e.target.value })} />
      <CoverPick rec={rec} />
      {rec.hasText && <Choice label="This file is" value={rec.scope} options={[{ id: 'chapter', name: 'One chapter or part' }, { id: 'whole', name: 'The whole book' }]} onChange={(scope) => set({ scope })} />}
      {!rec.sample && (
        <>
          <label className="field"><span>Series</span>
            <select value={ask ? (ask.to ?? '') : home.bookIds.length > 1 || home.name ? home.id : ''} onChange={(e) => pick(e.target.value || null)}>
              <option value="">On its own</option>
              {(home.bookIds.length > 1 || home.name) && <option value={home.id}>{home.name || booksOf(doc, home.id).map(titleOf).join(', ')}</option>}
              {others.map((s) => <option key={s.id} value={s.id} disabled={s.bookIds.length >= MAX_SERIES}>{s.name || `With ${booksOf(doc, s.id).map(titleOf).join(', ')}`}</option>)}
            </select>
          </label>
          {ask && (
            <div className="note" role="alert">
              <p>{ask.says}</p>
              <div className="row tight"><Button small onClick={() => move(ask.to)}>{ask.to ? 'Move it' : 'Take it out'}</Button><Button small onClick={() => setAsk(null)}>Leave it where it is</Button></div>
            </div>
          )}
          <div className="row tight"><Button icon="open" onClick={() => file.current?.click()}>{rec.hasText ? 'Add chapters or a new edition' : 'Add the manuscript'}</Button></div>
          <p className="soft">A new edition keeps your marks, and lists any line whose words changed.</p>
          <input ref={file} type="file" className="hide" tabIndex={-1} aria-label="Choose the new edition" onChange={(e) => { void replace(e.target.files?.[0]); e.target.value = '' }} />
        </>
      )}
      {says && <p className="note" role="alert">{says}</p>}
      <div className="row"><Button main onClick={close}>Done</Button></div>
    </Dialog>
  )
}

/** What changes for the author when a book leaves its series, in words. Null when it is nothing. */
function costOf(doc: Doc, rec: BookRec, to: string | null): string | null {
  const next = movedBook(doc, rec.id, to)
  const look = next.series[next.books[rec.id]!.seriesId]!.look
  const made = rec.pieceIds.some((id) => doc.pieces[id]?.madeAt)
  return look !== doc.series[rec.seriesId]!.look && made ? `Its posts take on the look of that series, ${LOOKS[look].name}. Files you already downloaded stay as they are.` : null
}

export { NoVideo }
