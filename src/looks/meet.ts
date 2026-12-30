import { fromLch, hasHue, readable, strength, tone, toLch } from './color.ts'
import type { Rect } from '../scene/types.ts'
import { bounce, cached, clamp, drawRun, easeInOut, lerp, phraseOf, scribble, stressed, type LookDef, type Prepared } from './kit.ts'
import { textRects } from './texts.ts'

const bandOf = (h: number) => Math.round(h * 0.011)

/** How long the split takes to tip over. The words of a card come after it. */
const TIP = 200

/** In a video the split rocks a little and the circles roll along it. Room for both is kept free of text. */
const ROCK = 11
const ROLL = 18

/** Every text of a card. In a video nothing goes under the place of the credit either, or the split would cross it on the way. */
function keepClear(p: Prepared, index: number): Rect[] {
  const list = textRects(p, index)
  if (p.scene.format !== 'video') return list
  const credit = list.at(-1)!
  return [...list.slice(0, -1), { ...credit, h: p.frame.h * 2 }]
}

interface Split { mid: number; rise: number; upX: number; upR: number; downX: number; downR: number }

/** Finds the split and the circles for one card, so that neither ever runs through the words. */
function split(p: Prepared, index: number): Split {
  return cached(p, `split${index}`, () => {
    const { w, h } = p.frame
    const words = p.cards[index]!.spec.kind === 'words'
    // Closing cards keep the split high, behind the cover, so the title sits on one color.
    const lean = words && index % 2 === 0 ? 1 : -1
    let rise = 0
    const usual = h * (0.5 + 0.13 * lean)
    const half = bandOf(h)
    const moves = p.scene.format === 'video'
    const gap = half + Math.min(w, h) * 0.022 + (moves ? ROCK : 0)
    const clear = keepClear(p, index)
    const line = (mid: number, x: number) => mid + rise * (1 - (2 * x) / w)
    const free = (mid: number) => clear.every((r) => {
      const [a, b] = [line(mid, r.x), line(mid, r.x + r.w)]
      return Math.min(a, b) > r.y + r.h + gap || Math.max(a, b) < r.y - gap
    })
    // Tall text may push it to the very edge. It would rather go where it can still be seen.
    let mid = usual
    const seen = (m: number) => m > h * 0.03 && m < h * 0.97
    // When there is little room, the slant lies flatter rather than leaving the picture.
    search: for (const slope of [1, 0.6, 0.32, 0.14]) {
      rise = Math.tan(0.2) * w * 0.5 * lean * slope
      for (let d = 0; d < h; d += 4) for (const m of [usual + d * lean, usual - d * lean]) if (seen(m) && free(m)) { mid = m; break search }
      mid = lean > 0 ? h * 1.4 : -h * 0.4
    }
    // The circles are as large as the space beside the words allows.
    const last = p.cards.length - 1
    const apart = last <= 0 ? 0.35 : Math.max(0, 1 - index / last)
    // On a closing card they meet behind the cover, so they are large enough to show around it.
    const most = Math.min(w, h) * (words ? 0.24 : 0.36)
    const middle = words ? w * 0.62 : w / 2
    const disc = (side: 1 | -1): [number, number] => {
      const want = middle + side * apart * w * 0.42
      const fit = (x: number) => Math.min(most, ...clear.map((r) => {
        const y = line(mid, x)
        // Only what is on the circle's own side can be touched.
        if (side < 0 ? r.y > y : r.y + r.h < y) return most
        return Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h)) - gap - (moves ? ROLL : 0)
      }))
      let best: [number, number] = [want, fit(want)]
      for (let d = 20; d < w && best[1] < most * 0.8; d += 20) for (const x of [want + d * side, want - d * side]) if (x > -most * 0.4 && x < w + most * 0.4 && fit(x) > best[1] + 12) best = [x, fit(x)]
      return [best[0], best[1] < most * 0.3 ? 0 : best[1]]
    }
    const [upX, upR] = disc(-1)
    const [downX, downR] = disc(1)
    return { mid, rise, upX, upR, downX, downR }
  })
}

/** Two flat colors split on a slant. Words drop in by phrase, and the split tips over at each card. */
export const meet: LookDef = {
  id: 'meet',
  name: 'Meet Cute',
  suits: 'Contemporary romance and comedy',
  moves: 'Phrases drop in with one small bounce',
  grounds: ['Bright first', 'Pale first', 'Deep split'],
  face: { family: 'caprasimo', weight: 400, italic: false },
  lineHeight: 1.04,
  align: 'left',
  settle: TIP,
  // Between tall and wide the words leave a little room for the split.
  box: (f, b) => (f.h > 1500 || f.h < 700 ? b : { ...b, y: b.y + 14, h: b.h - 52 }),
  arrive: { word: 150, gap: 260, by: 0.5 },
  palette(ground, accent, second) {
    if (!accent) {
      // With no cover to follow, the look has colors of its own.
      const [one, two, ink, band] = [
        ['#ff5d73', '#ffe3c2', '#3a1030', '#ffd15c'],
        ['#cdf3e4', '#4fb4fb', '#0b2447', '#ff9db8'],
        ['#54123a', '#7d1f4a', '#ffe9dc', '#ff7b8a'],
      ][ground] as [string, string, string, string]
      return { grounds: [one, two], bg: one, ink, accent: one, soft: ink, two, band, board: ink }
    }
    // One color of the cover, bright, pale and deep. A second color appears only if the cover has it.
    const a = toLch(accent)
    const c = strength(a, 0.1)
    const strong = tone(a, { l: Math.max(0.7, Math.min(a.l, 0.8)), c })
    const pale = fromLch({ l: 0.945, c: Math.min(c, 0.05), h: a.h })
    const deep = (l: number) => tone(a, { l, c: Math.min(c, 0.11) })
    const [one, two] = [[strong, pale], [pale, strong], [deep(0.27), deep(0.38)]][ground] as [string, string]
    const ink = readable(ground === 2 ? pale : tone(a, { l: 0.25, c: Math.min(c, 0.09) }), [one, two], 5.2)
    const other = second && hasHue(second) ? toLch(second) : null
    const band = ground === 2 ? (other ? tone(other, { l: Math.max(other.l, 0.7) }) : strong) : tone(other ?? a, { l: Math.min((other ?? a).l, 0.55), c: other ? other.c : Math.max(c, a.c) })
    return { grounds: [one, two], bg: one, ink, accent: one, soft: ink, two, band, board: ink }
  },
  ground({ ctx, p, index, ct, t }) {
    const { w, h } = p.frame
    const tip = p.scene.format !== 'video' || index === 0 ? 1 : easeInOut(clamp(ct / TIP))
    const to = split(p, index)
    const from = tip < 1 ? split(p, index - 1) : to
    const at = (k: 'mid' | 'rise' | 'upX' | 'upR' | 'downX' | 'downR') => lerp(from[k], to[k], tip)
    const s = p.scene.format === 'video' ? t / 1000 : 0
    const [mid, rise] = [at('mid'), at('rise') + ROCK * Math.sin(s * 1.1)]
    const roll = ROLL * Math.sin(s * 0.75)
    ctx.fillStyle = p.pal.bg
    ctx.fillRect(0, 0, w, h)
    const strip = (top: number, color: string) => {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(0, mid + rise + top)
      ctx.lineTo(w, mid - rise + top)
      ctx.lineTo(w, h + 400)
      ctx.lineTo(0, h + 400)
      ctx.fill()
    }
    const half = bandOf(h)
    strip(-half, p.pal.band as string)
    strip(half, p.pal.two as string)
    // Two half circles, one on each side of the split. They slide toward each other and meet on the last card.
    const angle = -Math.atan((rise * 2) / w)
    const disc = (side: 1 | -1, x: number, radius: number, color: string) => {
      if (radius < 8) return
      ctx.save()
      ctx.translate(x, mid + rise * (1 - (2 * x) / w))
      ctx.rotate(angle)
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(0, side * half, radius, side > 0 ? 0 : Math.PI, side > 0 ? Math.PI : Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    disc(-1, at('upX') + roll, at('upR'), p.pal.two as string)
    disc(1, at('downX') - roll, at('downR'), p.pal.bg)
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    for (const r of card.block!.runs) {
      const k = phraseOf(card, r.tok)
      const age = still ? 1e6 : index === 0 && k === 0 ? ct + 400 : ct - card.arrives[k]! - (k === 0 ? TIP : 0)
      if (age <= 0) continue
      const u = clamp(age / 380)
      const dy = (bounce(u) - 1) * r.size * 0.55
      ctx.globalAlpha = clamp(age / 90)
      drawRun(ctx, r, p.pal.ink, 0, dy)
      if (stressed(card, r)) scribble(ctx, r, p.pal.ink, dy, still ? 1 : easeInOut(clamp((age - 200) / 260)))
    }
    ctx.globalAlpha = 1
  },
}
