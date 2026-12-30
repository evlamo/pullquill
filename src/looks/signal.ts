import { alpha, fromLch, readable, tone, toLch } from './color.ts'
import type { Frame } from '../scene/types.ts'
import { cached, clamp, drawRun, gapTo, layer, rng, stressed, underline, type LookDef, type Prepared } from './kit.ts'
import { allRects, textRects } from './texts.ts'

/** A message arriving from far off. Letters come in left to right, and one line ripples as each phrase lands. */
const LETTER_MS = 26
/** Letters as a reader counts them, so an emoji or an accent is never cut in two. */
const segmenter = new Intl.Segmenter()
const lettersOf = (p: Prepared, text: string): string[] => cached(p, `letters ${text}`, () => [...segmenter.segment(text)].map((s) => s.segment))
/** How high a ripple stands. */
const swell = (h: number) => (h > 1500 ? 74 : h > 1200 ? 44 : h > 700 ? 34 : 20)
/** The line runs under the words, and its ripples stay above the title line. */
const horizonOf = ({ h }: Frame, low: number) => Math.min(h * (h > 1500 ? 0.72 : h > 700 ? 0.78 : 0.76), low - swell(h) - 10)

export const signal: LookDef = {
  id: 'signal',
  name: 'Far Signal',
  suits: 'Science fiction',
  moves: 'Letters arrive like a message',
  grounds: ['Deep space', 'Violet field', 'Ice field'],
  face: { family: 'martian-mono', weight: 560, italic: false },
  lineHeight: 1.36,
  align: 'left',
  scale: 0.8,
  speech: 0.84,
  arrive: { word: 210, gap: 420, by: 0.55 },
  box: (f, b, low) => ({ ...b, h: Math.min(b.h, horizonOf(f, low) - (f.h > 700 ? 90 : 40) - b.y) }),
  palette(ground, accent) {
    const a = toLch(accent ?? ['#ffb454', '#ff8fd0', '#0f7f9c'][ground]!)
    if (ground === 2) {
      const bg = '#e3edf2'
      const line = readable(tone(a, { l: 0.52, c: Math.max(a.c, 0.1) }), [bg], 4.5)
      return { grounds: [bg], bg, ink: '#10242d', accent: line, soft: '#3f5762', dot: '#6f93a3' }
    }
    const bg = ground === 0 ? '#0b1016' : fromLch({ l: 0.24, c: 0.07, h: 300 })
    const line = readable(tone(a, { l: Math.max(a.l, 0.76), c: Math.max(a.c, 0.09) }), [bg], 7)
    const ink = readable('#dce8ec', [bg], 9)
    return { grounds: [bg], bg, ink, accent: line, soft: fromLch({ l: 0.74, c: 0.03, h: 230 }), dot: fromLch({ l: 0.72, c: 0.05, h: [225, 300][ground]! }) }
  },
  // The far end of the message: rings going out from one point.
  ending: { room: 0.3, draw({ ctx, p, ct }, at) {
    const s = p.scene.format === 'video' ? ct / 1000 : 1.1
    const [x, y] = [at.x + 14, at.y + at.h - 14]
    ctx.strokeStyle = p.pal.accent
    ctx.fillStyle = p.pal.accent
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(x, y, 14, 0, 7)
    ctx.fill()
    const rings = 5
    for (let k = 1; k <= rings; k++) {
      const wave = 0.5 + 0.5 * Math.cos((k / rings) * 5 - s * 2.4)
      ctx.globalAlpha = 0.35 + 0.65 * wave
      ctx.lineWidth = 9 - k
      ctx.beginPath()
      ctx.arc(x, y, ((at.h - 26) * k) / rings, -Math.PI / 2, 0)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  } },
  ground({ ctx, p, t, card, ct, index }) {
    const { w, h } = p.frame
    const still = p.scene.format !== 'video'
    ctx.fillStyle = p.pal.bg
    ctx.fillRect(0, 0, w, h)
    const words = allRects(p)
    const stars = layer(p, 'stars', w, h, 1, (g) => {
      const r = rng(p.scene.seed ^ 0xabc)
      for (let k = 0; k < 130; k++) {
        const x = r() * w
        const y = r() * h * 0.72
        const light = 0.8 * (0.4 + r() * 0.6)
        const s = 2 + r() * 2.6
        if (gapTo(words, x, y) < 24) continue
        g.fillStyle = alpha(p.pal.dot as string, light)
        g.fillRect(x, y, s, s)
      }
    })
    ctx.drawImage(stars as CanvasImageSource, 0, 0)
    const s = (still ? 2600 : t) / 1000
    // A slow sea of points under the line.
    const horizon = horizonOf(p.frame, p.low)
    // Without the credit the points fill its place.
    const clear = textRects(p, index).slice(0, p.scene.credit ? undefined : -1)
    const rows = h > 1500 ? 20 : h > 700 ? 15 : 9
    for (let q = 0; q < rows; q++) {
      const z = ((q + ((s * 0.22) % 1)) / rows) ** 1.9
      const y = horizon + 16 + (h - horizon) * z * 1.02
      const gap = 24 + z * 74
      const count = Math.ceil(w / gap / 2) + 1
      for (let c = -count; c <= count; c++) {
        const lift = Math.sin(c * 0.55 + s * 0.8 + q * 0.5) * (5 + z * 34)
        const size = 2.6 + z * 6
        const x = w / 2 + c * gap
        // The points go out around the title line and the credit.
        const shine = clamp((gapTo(clear, x, y - lift) - 14) / 50)
        if (!shine) continue
        ctx.fillStyle = alpha(p.pal.dot as string, (0.26 + 0.6 * z) * shine)
        ctx.fillRect(x, y - lift, size, size)
      }
    }
    // The line. Each phrase sends one ripple along it, and it settles.
    const beats: number[] = []
    p.cards.forEach((c, k) => { if (k < index) c.arrives.forEach((a) => beats.push(c.start + a)) })
    card.arrives.forEach((a) => { if (still || ct >= a) beats.push(card.start + a) })
    ctx.strokeStyle = p.pal.accent
    ctx.lineWidth = h > 700 ? 5 : 3
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (let x = 0; x <= w; x += 6) {
      let y = 0
      for (const b of beats.slice(still ? -1 : -3)) {
        const age = still ? 420 : t - b
        if (age > 1700) continue
        const front = (age / 1000) * w * 0.95
        const d = x - front
        y += Math.sin(d * 0.045) * Math.exp(-((d / 130) ** 2)) * swell(h) * Math.exp(-age / 900)
      }
      y += Math.sin(x * 0.012 + s * 1.3) * 2.2
      if (x === 0) ctx.moveTo(x, horizon + y)
      else ctx.lineTo(x, horizon + y)
    }
    ctx.stroke()
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    const block = card.block!
    let caret: { x: number; y: number } | null = null
    card.phrases.forEach((from, k) => {
      const to = card.phrases[k + 1] ?? Infinity
      const runs = block.runs.filter((r) => r.tok >= from && r.tok < to)
      const age = still ? 1e6 : ct - card.arrives[k]! + (k === 0 && index === 0 ? 1e6 : k === 0 ? 240 : 0)
      let letters = Math.floor(age / LETTER_MS)
      if (age <= 0) return
      for (const r of runs) {
        if (letters <= 0) break
        const all = lettersOf(p, r.text)
        const n = Math.min(all.length, letters)
        // Whole words are measured once, so a word never moves while its letters arrive.
        drawRun(ctx, n === all.length ? r : { ...r, text: all.slice(0, n).join(''), underline: false }, stressed(card, r) ? p.pal.accent : p.pal.ink)
        if (n === all.length) underline(ctx, card, r)
        caret = { x: r.x + (r.w * n) / all.length, y: r.y }
        letters -= n + 1
      }
    })
    if (caret) {
      const { x, y } = caret as { x: number; y: number }
      ctx.fillStyle = p.pal.accent
      ctx.fillRect(Math.min(x + block.size * 0.12, p.frame.w - block.size * 0.5), y - block.size * 0.72, block.size * 0.34, block.size * 0.84)
    }
  },
}
