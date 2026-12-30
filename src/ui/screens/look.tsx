import { useMemo, useState } from 'react'
import { LOOK_LIST, LOOKS } from '../../looks/index.ts'
import type { LookId, LookSettings } from '../../scene/types.ts'
import { bestLine } from '../../scene/compose.ts'
import { editBook, linePiece, resetLook, setLook } from '../../store/actions.ts'
import { booksOf, everyBook, isLost, titleOf, type Line } from '../../store/model.ts'
import { useStore } from '../../store/store.ts'
import { Button, Check, Choice, Field, usePhone } from '../bits.tsx'
import { CoverPick, restyle, type Work } from '../common.tsx'
import { Link } from '../router.tsx'
import { Player, Still, usePrepared } from '../stage.tsx'
import { setUi, useUi } from '../state.ts'

/** Seven looks on the author's own line. One plays, six wait. */
export function Look({ w }: { w: Work }) {
  const { rec, series, lines } = w
  const doc = useStore((s) => s.doc)
  const picked = useUi((s) => s.line[rec.id])
  const phone = usePhone()
  const [cue, setCue] = useState(0)
  const good = lines.filter((l) => !isLost(l))
  const line: Line = good.find((l) => l.id === picked) ?? good[0] ?? { id: 'example', bookId: rec.id, source: 'own', start: 0, end: 0, words: 'Your line goes here, word for word.', quotes: 'auto', createdAt: 0 }
  const example = line.id === 'example'
  const view = useMemo(() => (example ? { ...doc, lines: { ...doc.lines, example: line } } : doc), [doc, example, line.words])
  // The settings here are for the whole series, so a post's own version is left out.
  const piece = useMemo(() => ({ ...linePiece(view, line), mix: undefined }), [view, line])
  const books = booksOf(doc, series.id)
  const look = LOOKS[series.look]
  const change = (c: { look?: LookId; settings?: Partial<LookSettings>; endCard?: boolean }) => restyle(series.id, () => { setLook(series.id, c); if (c.look) setCue((n) => n + 1) })
  const { p } = usePrepared(example ? null : piece)
  const colors = rec.coverColors ?? []

  const tiles = LOOK_LIST.map((l) => {
    const on = l.id === series.look
    return (
      <li key={l.id} className={on ? 'on' : ''}>
        {on && !phone && !example ? <div className="tile-stage"><Player p={p} cue={`${series.look}${cue}`} /></div> : (
          <button type="button" className="tile" aria-pressed={on} onClick={() => change({ look: l.id })}>
            {example ? <span className={`tile-blank`}>{l.name}</span> : <Still piece={piece} look={l.id} />}
            <span className="hide">Use {l.name}</span>
          </button>
        )}
        <span className="tile-name">{l.name}</span>
      </li>
    )
  })

  return (
    <div className="look">
      <header className="screen-head">
        <h1>{look.name}</h1>
        <p>For {look.suits.toLowerCase()}. {look.moves}.{books.length > 1 ? ` ${everyBook(books.length)} in ${series.name || 'this series'} use it.` : ''}</p>
      </header>
      {example && <p className="note">Mark a line first and all seven looks show it. <Link to={`/book/${rec.id}/lines`}>Mark a line</Link></p>}
      <div className="look-main">
        {phone && !example && <div className="look-stage stage"><Player p={p} cue={`${series.look}${cue}`} /></div>}
        <ul className="looks" aria-label="Looks">{tiles}</ul>
        <div className="controls">
          <Choice label="Lettering" value={series.settings.lettering} options={[{ id: 0, name: 'Small' }, { id: 1, name: 'Medium' }, { id: 2, name: 'Large' }]} onChange={(lettering) => change({ settings: { lettering } })} />
          <Choice label="Pace" value={series.settings.pace} options={[{ id: 0, name: 'Slow' }, { id: 1, name: 'Normal' }, { id: 2, name: 'Fast' }]} onChange={(pace) => change({ settings: { pace } })} />
          <Choice label="Place on the screen" value={series.settings.place} options={[{ id: 'upper', name: 'Upper' }, { id: 'middle', name: 'Middle' }, { id: 'lower', name: 'Lower' }]} onChange={(place) => change({ settings: { place } })} />
          <Choice label="Background" value={series.settings.ground} options={look.grounds.map((name, id) => ({ id, name }))} onChange={(ground) => change({ settings: { ground } })} />
          <fieldset className="colors">
            <legend>Color for {titleOf(rec)}</legend>
            <button type="button" className={`swatch own ${rec.accent === null ? 'on' : ''}`} aria-pressed={rec.accent === null} onClick={() => restyle(series.id, () => editBook(rec.id, { accent: null }, 'Change the color'))}>The look’s own</button>
            {colors.map((c, n) => <button key={c} type="button" className={`swatch ${rec.accent === c ? 'on' : ''}`} aria-pressed={rec.accent === c} style={{ background: c }} onClick={() => restyle(series.id, () => editBook(rec.id, { accent: c }, 'Change the color'))}><span className="hide">Cover color {n + 1}</span></button>)}
            <label className="swatch-any"><input type="color" value={rec.accent ?? '#ff8fbe'} onChange={(e) => { const accent = e.target.value; restyle(series.id, () => editBook(rec.id, { accent }, 'Change the color')) }} /><span>Any color</span></label>
            <p className="soft">A color too pale or dark to read against is shifted until it isn’t.</p>
          </fieldset>
          <Check label="End card" note="Cover, title, pen name and one short line" checked={series.endCard} onChange={(endCard) => change({ endCard })} />
          {series.endCard && <Field label="Short line on the end card" placeholder="Out March 3" value={rec.note} maxLength={60} onChange={(e) => editBook(rec.id, { note: e.target.value }, 'Change the end card')} />}
          <CoverPick rec={rec}>{!rec.cover && <p className="soft">Without one, the end card shows your title in plain lettering.</p>}</CoverPick>
          <div className="row tight">
            <Button small onClick={() => restyle(series.id, () => resetLook(series.id, rec.id))}>Back to our settings</Button>
            <Button small quiet onClick={() => setUi({ details: rec.id })}>Title and pen name</Button>
          </div>
        </div>
      </div>
      {books.length > 1 && (
        <section className="same-look">
          <h2>Every book in {series.name || 'the series'}</h2>
          <ul>
            {books.map((b) => {
              const l = bestLine(doc, b)
              return (
                <li key={b.id}>
                  {l && !isLost(l) ? <><Still piece={linePiece(doc, l)} /><Still piece={linePiece(doc, l)} card={99} /></> : <span className="tile-blank">No line marked yet</span>}
                  <Link to={`/book/${b.id}/look`} aria-current={b.id === rec.id ? 'page' : undefined}>{titleOf(b)}</Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
