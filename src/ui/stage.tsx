import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { loadFonts, type Ctx } from '../looks/fonts.ts'
import type { Picture, Prepared } from '../looks/kit.ts'
import { drawFrame, drawStill, fontsFor, prepare } from '../render/draw.ts'
import { compose, coversIn } from '../scene/compose.ts'
import { FRAMES, type LookId, type Scene } from '../scene/types.ts'
import type { Piece } from '../store/model.ts'
import { bookOf, coverPicture, loadText, useStore, useTexts } from '../store/store.ts'
import { Button, Icon, useStill } from './bits.tsx'

/** Every preview in the app. It calls the same drawing code that makes the files. */

const pageCanvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
let ruler: Ctx | null = null

export async function ready(scene: Scene): Promise<Prepared> {
  const covers: Record<string, Picture> = {}
  await Promise.all([
    loadFonts(fontsFor(scene)),
    ...coversIn(scene).map(async (k) => { const pic = await coverPicture(k); if (pic) covers[k] = pic }),
  ])
  ruler ??= pageCanvas(1, 1).getContext('2d')!
  return prepare(scene, { canvas: pageCanvas, covers }, ruler)
}

/** Follows a piece as the author changes it. The last good picture stays until the next one is ready. */
export function usePrepared(piece: Piece | null | undefined, o: { credit?: boolean; look?: LookId } = {}): { p: Prepared | null; lost: boolean } {
  const doc = useStore((s) => s.doc)
  const credit = useStore((s) => s.settings.credit)
  const texts = useTexts((s) => s.n)
  const [state, setState] = useState<{ key: string; p: Prepared } | null>(null)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    if (!piece) return
    for (const id of piece.lineIds) { const b = doc.lines[id]?.bookId; if (b && doc.books[b]?.hasText && !bookOf(b)) void loadText(b) }
  }, [piece, doc])

  const scene = useMemo(() => {
    if (!piece || !doc.books[piece.bookId]) return null
    // Wait for the manuscript, so nothing is ever shown from a stored copy.
    if (piece.lineIds.some((id) => { const b = doc.lines[id]?.bookId; return b && doc.books[b]?.hasText && !bookOf(b) })) return null
    const rec = doc.books[piece.bookId]!
    const s = doc.series[rec.seriesId]!
    const view = o.look && o.look !== s.look ? { ...doc, series: { ...doc.series, [s.id]: { ...s, look: o.look, settings: { ...s.settings, ground: 0 } } } } : doc
    return compose(piece, { doc: view, book: bookOf, credit: o.credit ?? credit })
    // texts is listened to because a manuscript arriving changes what bookOf returns.
  }, [piece, doc, credit, texts, o.credit, o.look])

  const key = useMemo(() => (scene ? JSON.stringify(scene) : ''), [scene])
  useEffect(() => {
    if (!scene || !scene.cards.length) { setState(null); return }
    let live = true
    ready(scene).then((p) => { if (live) { setState({ key, p }); setLost(false) } }, () => { if (live) setLost(true) })
    return () => { live = false }
  }, [key])
  return { p: scene?.cards.length ? (state?.p ?? null) : null, lost }
}

function fit(canvas: HTMLCanvasElement, p: Prepared): number {
  const w = Math.min(p.frame.w, Math.max(1, Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio || 1))))
  const h = Math.round((w * p.frame.h) / p.frame.w)
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  return w / p.frame.w
}

export const wordsOf = (p: Prepared): string => p.cards.map((c) => (c.spec.kind === 'words' ? c.spec.toks.map((t, n) => (t.space && n ? ' ' : '') + t.text).join('') : c.spec.kind === 'cover' ? [c.spec.label, c.spec.title].filter(Boolean).join(': ') : c.spec.kind === 'end' ? [c.spec.title, c.spec.pen].filter(Boolean).join(', ') : c.spec.title)).join(' ')

/** One finished frame. Drawn when it comes into view, so a long set costs nothing. */
export function Still({ piece, look, card = 0, credit, className = '' }: { piece: Piece; look?: LookId; card?: number; credit?: boolean; className?: string }) {
  const { p } = usePrepared(piece, { look, credit })
  const ref = useRef<HTMLCanvasElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true) }, { rootMargin: '200px' })
    io.observe(ref.current!)
    return () => io.disconnect()
  }, [])
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !p || !seen) return
    const draw = () => {
      const k = fit(c, p)
      const g = c.getContext('2d', { alpha: false })!
      g.setTransform(k, 0, 0, k, 0, 0)
      drawStill(g, p, Math.min(card, p.cards.length - 1))
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(c)
    return () => ro.disconnect()
  }, [p, seen, card])
  const f = FRAMES[piece.size]
  return <canvas ref={ref} className={`still ${className}`} style={{ aspectRatio: `${f.w} / ${f.h}` }} aria-hidden="true" />
}

export interface PlayerProps {
  p: Prepared | null
  /** Goes up each time something new should start playing from its first frame. */
  cue?: string | number
  bare?: boolean
  overlay?: boolean
  paused?: boolean
  onTime?: (ms: number) => void
}

/** Plays a video piece, or pages through slides. */
export function Player({ p, cue = 0, bare, overlay, paused, onTime }: PlayerProps) {
  const still = useStill()
  const ref = useRef<HTMLCanvasElement>(null)
  const bar = useRef<HTMLInputElement>(null)
  const time = useRef(0)
  const video = p?.scene.format === 'video'
  const [playing, setPlaying] = useState(!still)
  const [slide, setSlide] = useState(0)

  const paint = () => {
    const c = ref.current
    if (!c || !p || !c.clientWidth) return
    const k = fit(c, p)
    const g = c.getContext('2d', { alpha: false })!
    g.setTransform(k, 0, 0, k, 0, 0)
    if (video) drawFrame(g, p, time.current)
    else drawStill(g, p, Math.min(slide, p.cards.length - 1))
    c.dataset.drawn = String(Math.round(video ? time.current : slide))
    if (bar.current && video) {
      bar.current.value = String(time.current)
      bar.current.style.setProperty('--at', `${(100 * time.current) / p.total}%`)
    }
    onTime?.(time.current)
  }
  const painter = useRef(paint)
  painter.current = paint

  // A new line starts from its first frame at once. A small change keeps its place.
  useLayoutEffect(() => { time.current = 0; setSlide(0); if (!still) setPlaying(true) }, [cue])
  useLayoutEffect(() => { if (p && time.current >= p.total) time.current = 0; painter.current() }, [p, slide])
  useEffect(() => {
    const ro = new ResizeObserver(() => painter.current())
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const on = playing && video && !paused
  useEffect(() => {
    if (!p || !on) return
    let id = 0
    let last = performance.now()
    let rest = 0
    const step = (now: number) => {
      const dt = Math.min(100, now - last)
      last = now
      if (time.current >= p.total - 1) {
        // Hold on the cover for a moment, then begin again.
        rest += dt
        if (rest > 900) { rest = 0; time.current = 0 }
      } else time.current = Math.min(p.total - 1, time.current + dt)
      painter.current()
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [p, on])

  const count = p?.cards.length ?? 0
  const at = Math.min(slide, Math.max(0, count - 1))
  const f = p?.frame ?? FRAMES.story
  return (
    <div className={`player ${on ? 'playing' : ''}`} style={{ ['--ratio' as string]: f.w / f.h }}>
      <div className="screen">
        <canvas ref={ref} role="img" aria-label={p ? `Preview. ${wordsOf(p)}` : 'Preview'} style={{ aspectRatio: `${f.w} / ${f.h}` }} onClick={() => { if (video && !bare) setPlaying(!playing) }} />
        {overlay && p?.scene.size === 'story' && <Covered />}
      </div>
      {!bare && p && (video ? (
        <div className="transport">
          <button type="button" className="round" onClick={() => setPlaying(!playing)}><Icon name={playing ? 'pause' : 'play'} /><span className="hide">{playing ? 'Pause' : 'Play'}</span></button>
          <input ref={bar} type="range" min={0} max={Math.max(1, p.total - 1)} step={1000 / 30} defaultValue={0} aria-label="Position in the video" aria-valuetext={`of ${seconds(p.total)}`} onChange={(e) => { time.current = Number(e.target.value); setPlaying(false); painter.current() }} />
          <span className="len">{seconds(p.total)}</span>
        </div>
      ) : count > 1 ? (
        <div className="transport">
          <Button icon="left" only quiet disabled={at === 0} onClick={() => setSlide(at - 1)}>Previous slide</Button>
          <span className="len" role="status">Slide {at + 1} of {count}</span>
          <Button icon="right" only quiet disabled={at === count - 1} onClick={() => setSlide(at + 1)}>Next slide</Button>
        </div>
      ) : null)}
    </div>
  )
}

export const seconds = (ms: number): string => `${Math.round(ms / 1000)} seconds`

/** Roughly what the apps lay over a video. Our own reading of several guides, not an official figure. */
function Covered() {
  return (
    <div className="covered" aria-hidden="true">
      <i style={{ top: 0, left: 0, right: 0, height: '9%' }} />
      <i style={{ bottom: 0, left: 0, right: 0, height: '20%' }} />
      <i style={{ right: 0, top: '42%', width: '11%', height: '38%' }} />
    </div>
  )
}
