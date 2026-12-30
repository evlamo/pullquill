import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, Icon, useDevice, useStill } from '../bits.tsx'
import { trySample, useOpener } from '../common.tsx'
import { FORMATS } from '../../kit/caption.ts'
import type { Format } from '../../scene/types.ts'
import film from '../home-film.json'
import posts from '../home-set.json'
import { asset } from '../../asset.ts'
import { Link } from '../router.tsx'

const SOURCE = 'https://github.com/evlamo/pullquill'

/** Everything shown here was made by the app itself, by scripts/home-video.ts. */
const LOOKS = [['marked', 'Marked Page'], ['meet', 'Meet Cute'], ['burn', 'Slow Burn'], ['thorn', 'Thorn'], ['cold', 'Cold Open'], ['porch', 'Porch Light'], ['signal', 'Far Signal']] as const

export default function Home() {
  const open = useOpener()
  const still = useStill()
  const device = useDevice()
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [over, setOver] = useState(false)

  useEffect(() => { if (!still) void video.current?.play().catch(() => undefined) }, [still])
  useEffect(() => {
    if (!playing) return
    let id = 0
    const step = () => { setAt((video.current?.currentTime ?? 0) * 1000); id = requestAnimationFrame(step) }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [playing])
  const lit = playing || at > 0 ? film.words.findLastIndex((w) => w.at <= at) : -1

  return (
    <main className={`home ${over ? 'over' : ''}`} id="main"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void open.take(e.dataTransfer.files[0]) }}>
      <div className="hero">
        <div className="hero-page">
          <h1>Your best lines, already filmed.</h1>
          <p className="lead">Mark a line in your novel. Get a finished video in the look of your series. No AI, and your book never leaves this {device}. <strong>Free, no account, no watermark.</strong></p>
          <div className="row"><Button main className="big" onClick={open.choose} disabled={open.busy}>Open a chapter</Button><button type="button" className="link" onClick={() => void trySample()}>Try it with Jane Eyre</button></div>
          {open.node}
          <p className="small-note">Word, EPUB or plain text. One chapter is enough, and a whole book works too.</p>
          <blockquote className="hero-text">
            <p>{film.before} {film.words.map((w, n) => <span key={n}><mark className={n <= lit ? 'lit' : ''}>{w.text}</mark>{' '}</span>)}</p>
            <footer>Jane Eyre, chapter 23. In the public domain.</footer>
          </blockquote>
        </div>
        <div className="hero-stage">
          <video ref={video} src={asset('home/film.mp4')} poster={asset('home/film.jpg')} width={1080} height={1920} muted loop playsInline autoPlay={!still} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label="A video made in Pullquill. A page of Jane Eyre, with the line “I am no bird; and no net ensnares me” being highlighted." />
          <button type="button" className="round" onClick={() => { const v = video.current!; if (v.paused) void v.play(); else v.pause() }}><Icon name={playing ? 'pause' : 'play'} /><span className="hide">{playing ? 'Pause the video' : 'Play the video'}</span></button>
        </div>
      </div>

      <section className="home-looks">
        <h2>One line, seven looks</h2>
        <p>Pick the one that sounds like your book. Every book in the series follows it.</p>
        <ul tabIndex={0} aria-label="The seven looks">{LOOKS.map(([id, name]) => <li key={id}><img src={asset(`home/look-${id}.jpg`)} width={360} height={640} loading="lazy" alt={`The same line in the look ${name}`} /><span>{name}</span></li>)}</ul>
      </section>

      <section className="home-series">
        <div>
          <h2>A series that looks like one</h2>
          <p>The look is shared and each book keeps a color from its own cover. Two or more books also get pieces of their own: every book in reading order, and a line from each.</p>
        </div>
        <ul>
          <li><img src={asset('home/series-jane.jpg')} width={360} height={640} loading="lazy" alt="Jane Eyre in the look Slow Burn, in red" /></li>
          <li><img src={asset('home/series-heights.jpg')} width={360} height={640} loading="lazy" alt="Wuthering Heights in the look Slow Burn, in teal" /></li>
          <li><img src={asset('home/series-shelf.jpg')} width={360} height={640} loading="lazy" alt="Both covers side by side on the closing card of the series piece" /></li>
        </ul>
      </section>

      <section className="home-set">
        <h2>Five lines, twelve posts</h2>
        <p>Mark a few lines and “Fill my set” does the rest: videos for reels, carousels for the feed, graphics for your newsletter. Neighbors never look the same, and each comes with a caption in your own words. Every 2 days, that is more than three weeks of posts.</p>
        <ol tabIndex={0} aria-label="Twelve posts made from five lines of Jane Eyre">{posts.map((p, n) => <li key={n} style={{ '--w': p.w } as CSSProperties}><img src={asset(`home/set-${n + 1}.jpg`)} width={p.w} height={480} loading="lazy" alt="" /><span>{n + 1}. {FORMATS[p.format as Format]}</span></li>)}</ol>
      </section>

      <section className="home-test">
        <h2>Turn off your internet and try it</h2>
        <p>Load this page, switch off Wi-Fi, then open your chapter and make a video. It works, because your browser does all of it. There is no account and nothing to upload to.</p>
        <p>No AI reads your book, picks your words or makes your pictures.</p>
        <p><Link to="/how">How it works, and how to check</Link></p>
      </section>

      <section className="home-free">
        <h2>Free, and open source</h2>
        <p>Every look, every chapter, the whole set and the pieces for a series. There is no price, no account and no watermark. A small credit is there if you want to add it, and it is off unless you do.</p>
        <p>The code is public under the MIT license. <a href={SOURCE}>Read it on GitHub</a></p>
        <Button main onClick={open.choose}>Open a chapter</Button>
      </section>
    </main>
  )
}
