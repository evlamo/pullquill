import { Component, lazy, StrictMode, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { busy, useJobs } from './kit/jobs.ts'
import { titleOf } from './store/model.ts'
import { clearToast, redo, start, undo, useStore } from './store/store.ts'
import { saveBackup } from './ui/backup.tsx'
import { Button, Loading, Wordmark } from './ui/bits.tsx'
import { AskRestyle } from './ui/common.tsx'
import { Details } from './ui/details.tsx'
import { asset } from './asset.ts'
import { go, Link, usePath } from './ui/router.tsx'
import { setUi, useUi } from './ui/state.ts'
import Home from './ui/screens/home.tsx'
import './ui/app.css'

const Shelf = lazy(() => import('./ui/screens/shelf.tsx'))
const Book = lazy(() => import('./ui/screens/book.tsx'))
const How = lazy(() => import('./ui/screens/how.tsx'))
const Settings = lazy(() => import('./ui/screens/settings.tsx'))
const JobBar = lazy(() => import('./ui/jobbar.tsx'))

const TITLES: Record<string, string> = { '/': 'Your best lines, already filmed', '/shelf': 'Shelf', '/how': 'How it works', '/settings': 'Settings' }

function App() {
  const path = usePath()
  const ready = useStore((s) => s.ready)
  const storage = useStore((s) => s.storage)
  const opening = useStore((s) => s.opening)
  const note = useStore((s) => s.toast)
  const update = useUi((s) => s.update)
  const working = useJobs((s) => s.jobs.length > 0)
  const making = useJobs((s) => s.jobs.some((j) => j.state === 'running' || j.state === 'packing'))
  const doc = useStore((s) => s.doc)
  const m = /^\/book\/([\w-]+)(?:\/(\w+))?\/?$/.exec(path)
  const title = m ? `${doc.books[m[1]!] ? titleOf(doc.books[m[1]!]!) : 'Book'}: ${m[2] ?? 'lines'}` : (TITLES[path] ?? 'Not found')

  useEffect(() => { document.title = `${title}. Pullquill` }, [title])
  const first = useRef(true)
  useEffect(() => {
    setUi({ details: null })
    if (first.current) { first.current = false; return }
    // Screen readers and keyboards start at the top of the new screen.
    const el = document.getElementById('main')
    if (el && !el.contains(document.activeElement)) { el.tabIndex = -1; el.focus({ preventScroll: true }) }
  }, [path])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(clearToast, Math.max(note.undo || note.bad ? 9000 : 5000, note.text.length * 90))
    return () => clearTimeout(t)
  }, [note])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || !/^[zy]$/i.test(e.key)) return
      const el = e.target as HTMLElement
      if (el.closest('input:not([type=range],[type=radio],[type=checkbox]), textarea')) return
      e.preventDefault()
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo()
      else undo()
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  }, [])

  const screen = path === '/' ? <Home /> : path === '/how' ? <How /> : !ready ? <Loading>Opening your shelf</Loading> : m ? <Book id={m[1]!} step={m[2] ?? 'lines'} /> : path === '/shelf' ? <Shelf /> : path === '/settings' ? <Settings />
    : <main className="plain" id="main"><h1>There is no page here</h1><p><Link to="/shelf">Go to your shelf</Link> or <Link to="/">start at the front</Link>.</p></main>

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); const el = document.getElementById('main'); if (el) { el.tabIndex = -1; el.focus() } }}>Skip to the page</a>
      {!m && (
        <header className="top">
          <Link to="/" className="home-link"><Wordmark /></Link>
          <nav aria-label="Pages"><ul>{[['/shelf', 'Shelf'], ['/how', 'How it works'], ['/settings', 'Settings']].map(([to, name]) => <li key={to}><Link to={to!} aria-current={path === to ? 'page' : undefined}>{name}</Link></li>)}</ul></nav>
        </header>
      )}
      {storage !== 'ok' && (
        <div className="alarm" role="alert">
          {opening === 'unreadable' ? <p>Pullquill could not read your shelf. Check browser storage. Back up any new work before closing this tab.</p>
            : opening === 'unsaved' ? <p>Pullquill could not save the repairs. This tab shows the repaired shelf. Back up now, then free some room and check browser storage.</p>
            : <p><b>{storage === 'full' ? 'This browser’s storage is full.' : 'This browser won’t let Pullquill save.'}</b> Some work may be only in this tab. Make a backup before you close it.{storage === 'full' ? ' Then free some disk space.' : ' Check browser storage.'}</p>}
          <Button onClick={() => void saveBackup()}>Back up now</Button>
        </div>
      )}
      {update && !making && <div className="alarm calm" role="status"><p>A new version of Pullquill is ready. Keep writing in this tab only. Back up and close other Pullquill tabs first.</p><Button onClick={takeOver}>Use it now</Button></div>}
      <Suspense fallback={<Loading />}>{screen}</Suspense>
      {!m && <footer className="foot"><p>No AI reads your book, picks your words or makes your pictures.</p><p>Everything stays in this browser. There are no accounts.</p></footer>}
      {working && !m && <Suspense fallback={null}><JobBar /></Suspense>}
      <Details />
      <AskRestyle />
      <div className="toasts" role="status" aria-live="polite">
        {note && <div key={note.id} className={`toast ${note.bad ? 'bad' : ''}`}><span>{note.text}</span>{note.undo && <button type="button" className="link" onClick={undo}>Undo</button>}<Button icon="close" only quiet small onClick={clearToast}>Close</Button></div>}
      </div>
    </>
  )
}

class Safe extends Component<{ children: ReactNode }, { broke: boolean }> {
  override state = { broke: false }
  static getDerivedStateFromError() { return { broke: true } }
  override render() {
    if (!this.state.broke) return this.props.children
    return (
      <main className="plain" id="main">
        <Wordmark />
        <h1>This screen stopped working</h1>
        <p>Recent changes may not be saved. Make a backup before you reload.</p>
        <div className="row"><Button main onClick={() => location.reload()}>Reload</Button><Button onClick={() => void saveBackup()}>Back up</Button><Button onClick={() => { go('/shelf'); location.reload() }}>Go to the shelf</Button></div>
      </main>
    )
  }
}

// Offline

let waiting: ServiceWorker | null = null
function takeOver(): void {
  if (busy()) return
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  waiting?.postMessage('take over')
}
async function offline(): Promise<void> {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  const reg = await navigator.serviceWorker.register(asset('sw.js'))
  const ripe = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) { waiting = w; setUi({ update: true }) } }
  ripe(reg.waiting)
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') ripe(w) }) })
}

void start()
void offline().catch(() => undefined)

createRoot(document.getElementById('root')!).render(<StrictMode><Safe><App /></Safe></StrictMode>)
