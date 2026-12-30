import { useEffect } from 'react'
import { loadFonts, LOOK_FONTS } from '../../looks/fonts.ts'
import { titleOf } from '../../store/model.ts'
import { redo, undo, useStore } from '../../store/store.ts'
import { Button, Icon, Loading, Wordmark, type IconName } from '../bits.tsx'
import { useWork } from '../common.tsx'
import JobBar from '../jobbar.tsx'
import { Link } from '../router.tsx'
import { setUi } from '../state.ts'
import { Lines } from './lines.tsx'
import { Look } from './look.tsx'
import { Pieces } from './pieces.tsx'
import { SetScreen } from './set.tsx'

const STEPS: { id: string; name: string; icon: IconName }[] = [{ id: 'lines', name: 'Lines', icon: 'page' }, { id: 'look', name: 'Look', icon: 'look' }, { id: 'pieces', name: 'Pieces', icon: 'pieces' }, { id: 'set', name: 'Set', icon: 'set' }]

/** A book that Undo or Redo just took away comes back from here, with its lines and posts. */
function Missing({ id }: { id: string }) {
  const back = useStore((s) => (s.past.at(-1)?.doc.books[id] ? undo : s.future.at(-1)?.doc.books[id] ? redo : null))
  return (
    <main className="plain" id="main">
      <h1>This book is not here</h1>
      <p>{back ? 'It was deleted a moment ago.' : 'It may have been deleted, or it is in another browser.'} <Link to="/shelf">Go to your shelf</Link></p>
      {back && <Button main onClick={back}>Bring it back</Button>}
    </main>
  )
}

export default function BookScreen({ id, step }: { id: string; step: string }) {
  const w = useWork(id)
  const past = useStore((s) => s.past.length)
  const future = useStore((s) => s.future.length)
  const look = w?.series.look

  // Fetch the lettering before it is needed, so a marked line plays at once.
  useEffect(() => { void loadFonts([...(look ? LOOK_FONTS[look] : []), 'literata', 'bricolage-grotesque']).catch(() => undefined) }, [look])

  if (!w) return <Missing id={id} />
  const { rec } = w
  const now = STEPS.find((s) => s.id === step) ?? STEPS[0]!
  const steps = <ul>{STEPS.map((s) => <li key={s.id}><Link to={`/book/${id}/${s.id}`} aria-current={s === now ? 'page' : undefined}><Icon name={s.icon} /><span>{s.name}</span></Link></li>)}</ul>
  return (
    <div className="book-app">
      <header className="top in-book">
        <Link to="/shelf" className="home-link"><Wordmark /><span className="hide">, your shelf</span></Link>
        <button type="button" className="book-title" onClick={() => setUi({ details: id })}><span>{titleOf(rec)}</span><Icon name="edit" /><span className="hide">Edit the details</span></button>
        <nav className="steps" aria-label="Steps">{steps}</nav>
        <div className="top-acts">
          <Button icon="undo" only quiet disabled={!past} onClick={undo}>Undo</Button>
          <Button icon="redo" only quiet disabled={!future} onClick={redo}>Redo</Button>
        </div>
      </header>
      <main id="main" className={`step step-${now.id}`}>
        {w.loading ? <Loading>Opening your book</Loading> : now.id === 'lines' ? <Lines key={`${id}${rec.edition}`} w={w} /> : now.id === 'look' ? <Look key={id} w={w} /> : now.id === 'pieces' ? <Pieces key={id} w={w} /> : <SetScreen key={id} w={w} />}
      </main>
      <JobBar />
      <nav className="bottom" aria-label="Steps">{steps}</nav>
    </div>
  )
}
