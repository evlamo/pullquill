import type { Ctx } from './fonts.ts'
import { alpha, fromLch, mix, readable, tone, toLch } from './color.ts'
import { cached, clamp, drawRun, easeInOut, easeOut, gapTo, grain, phraseOf, rng, stressed, type LookDef, type Prepared } from './kit.ts'
import { allRects } from './texts.ts'

/** Drawn briars grow from the corners for as long as the piece lasts, their leaves stirring, while each phrase is cut in. Stressed words are set in blackletter. */

interface Stem { pts: [number, number][]; width: number; from: number; to: number; thorns: { at: number; side: number; size: number }[]; leaves: { at: number; side: number; size: number; turn: number }[] }

/** Stems follow the edges with a slow wander. Where one would reach any text, it ends. */
function stems(p: Prepared): Stem[] {
  return cached(p, 'stems', () => {
    const { w, h, safe } = p.frame
    const texts = allRects(p)
    const r = rng(p.scene.seed ^ 0x51ed)
    const out: Stem[] = []
    const room = h > 1500 ? safe.x : h > 700 ? 78 : 58
    const grow = (x: number, y: number, dx: number, dy: number, length: number, width: number, from: number, depth: number) => {
      const pts: [number, number][] = [[x, y]]
      const step = 14
      const wave = 0.0085 + r() * 0.006
      const phase = r() * 6
      const swing = room * (0.24 + r() * 0.14)
      const n = Math.round(length / step)
      for (let k = 1; k <= n; k++) {
        const s = k * step
        const off = Math.sin(s * wave + phase) * swing - Math.sin(phase) * swing
        pts.push([x + dx * s + (dy ? off : 0), y + dy * s + (dx ? off : 0)])
      }
      const stem: Stem = { pts, width, from, to: Math.min(1, from + 0.3 + length / 2600), thorns: [], leaves: [] }
      for (let s = 40 + r() * 30; s < length - 20; s += 46 + r() * 52) stem.thorns.push({ at: s / length, side: r() < 0.5 ? 1 : -1, size: width * (2.2 + r() * 1.4) })
      for (let s = 80 + r() * 60; s < length - 30; s += 120 + r() * 130) stem.leaves.push({ at: s / length, side: r() < 0.5 ? 1 : -1, size: 34 + r() * 24, turn: 0.5 + r() * 0.5 })
      // A leaf or a thorn grows only where all of it stays clear.
      const free = (t: { at: number; size: number }) => gapTo(texts, ...pts[Math.round(t.at * (pts.length - 1))]!) > t.size * 1.25 + 12
      stem.leaves = stem.leaves.filter(free)
      stem.thorns = stem.thorns.filter(free)
      const stop = pts.findIndex(([px, py]) => gapTo(texts, px, py) < width + 14)
      if (stop !== 0) out.push(stop < 0 ? stem : cutShort(stem, stop))
      if (depth > 0) grow(x + dx * 30 + (dy ? room * 0.35 : 0), y + dy * 30 + (dx ? room * 0.35 : 0), dx, dy, length * (0.5 + r() * 0.2), width * 0.66, from + 0.12, depth - 1)
    }
    const m = room * 0.42
    grow(m, h + 20, 0, -1, h * 0.62, 10, 0, 1)
    grow(w - m, -20, 0, 1, h * 0.62, 10, 0.05, 1)
    grow(-20, h - m, 1, 0, w * 0.68, 9, 0.1, 1)
    grow(w + 20, m, -1, 0, w * 0.68, 9, 0.14, 1)
    grow(w - m, h + 20, 0, -1, h * 0.26, 8, 0.3, 0)
    grow(m, -20, 0, 1, h * 0.26, 8, 0.34, 0)
    return out
  })
}

/** The same stem with its tip further back, and only the thorns and leaves that still have a place on it. */
function cutShort(s: Stem, points: number): Stem {
  const part = (points - 1) / (s.pts.length - 1)
  const keep = <T extends { at: number; size: number }>(list: T[]) => list.filter((t) => t.at < part * 0.92).map((t) => ({ ...t, at: t.at / part }))
  return { ...s, pts: s.pts.slice(0, points), thorns: keep(s.thorns), leaves: keep(s.leaves) }
}

/** `time` is in seconds and stirs the leaves. Each has its own swing. */
function drawStem(ctx: Ctx, s: Stem, grown: number, line: string, leaf: string, time: number): void {
  const u = clamp((grown - s.from) / (s.to - s.from))
  if (u <= 0) return
  const last = (s.pts.length - 1) * u
  ctx.strokeStyle = line
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // Thick at the root, fine at the tip.
  const parts = 6
  for (let q = 0; q < parts; q++) {
    const a = Math.floor((s.pts.length - 1) * (q / parts))
    const b = Math.min(last, (s.pts.length - 1) * ((q + 1) / parts))
    if (b <= a) break
    ctx.lineWidth = s.width * (1 - q / (parts + 1.5))
    ctx.beginPath()
    ctx.moveTo(...s.pts[a]!)
    for (let k = a + 1; k <= Math.floor(b); k++) ctx.lineTo(...s.pts[k]!)
    ctx.stroke()
  }
  const at = (f: number) => {
    const k = Math.min(s.pts.length - 2, Math.floor(f * (s.pts.length - 1)))
    const [a, b] = [s.pts[k]!, s.pts[k + 1]!]
    return { x: a[0], y: a[1], dir: Math.atan2(b[1] - a[1], b[0] - a[0]) }
  }
  for (const t of s.leaves) {
    const g = easeOut((u - t.at) * 5)
    if (g <= 0) continue
    const o = at(t.at)
    ctx.save()
    ctx.translate(o.x, o.y)
    ctx.rotate(o.dir + t.side * t.turn + 0.13 * Math.sin(time * 1.5 + t.at * 11 + t.turn * 7))
    ctx.scale(g, g * t.side)
    ctx.fillStyle = leaf
    ctx.beginPath()
    ctx.moveTo(4, 0)
    ctx.quadraticCurveTo(t.size * 0.45, -t.size * 0.42, t.size * 1.25, 0)
    ctx.quadraticCurveTo(t.size * 0.5, t.size * 0.3, 4, 0)
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(4, 0)
    ctx.lineTo(t.size * 0.95, 0)
    ctx.stroke()
    ctx.restore()
  }
  ctx.fillStyle = line
  for (const t of s.thorns) {
    const g = easeOut((u - t.at) * 6)
    if (g <= 0) continue
    const o = at(t.at)
    ctx.save()
    ctx.translate(o.x, o.y)
    ctx.rotate(o.dir + (t.side * Math.PI) / 2)
    ctx.beginPath()
    ctx.moveTo(0, -s.width * 0.9)
    ctx.quadraticCurveTo(t.size * 0.35 * g, -1, t.size * g, -s.width * 0.8 * t.side)
    ctx.quadraticCurveTo(t.size * 0.3 * g, 2, 0, s.width * 0.9)
    ctx.fill()
    ctx.restore()
  }
}

export const thorn: LookDef = {
  id: 'thorn',
  name: 'Thorn',
  suits: 'Fantasy and romantasy',
  moves: 'Briars grow around the words',
  grounds: ['Deep green', 'Wine', 'Vellum'],
  face: { family: 'grenze', weight: 500, italic: true, key: { family: 'grenze-gotisch', weight: 560 } },
  lineHeight: 1.06,
  align: 'center',
  byRow: true,
  stresses: true,
  arrive: { word: 190, gap: 380, by: 0.52 },
  // The briars take the edges, so the words step in a little.
  box: (f, b) => (f.h > 1500 ? b : f.h > 700 ? { x: b.x + 26, y: b.y + 24, w: b.w - 52, h: b.h - 40 } : { x: b.x + 30, y: b.y + 34, w: b.w - 60, h: b.h - 34 }),
  palette(ground, accent) {
    const own = accent ? toLch(accent) : null
    if (ground === 2) {
      // The same briars, drawn on a pale old page.
      const [bg, ink] = ['#ece4d0', '#241c16']
      const gold = readable(own ? tone(own, { l: 0.5, c: Math.max(0.06, Math.min(own.c, 0.14)) }) : '#8a2f22', [bg], 5)
      return { grounds: [bg], bg, ink, accent: gold, soft: mix(ink, bg, 0.2), key: gold, leaf: mix(gold, bg, 0.5), deep: '#c9ba97' }
    }
    const hue = [170, 12][ground]!
    const chroma = [0.038, 0.085][ground]!
    const bg = ground === 0 ? '#0e211c' : fromLch({ l: 0.27, c: chroma, h: hue })
    const ink = readable('#e9e4d0', [bg], 9)
    // The book's own color goes into the briars and the key phrase, so the ground stays a forest.
    const gold = readable(own ? tone(own, { l: Math.max(0.68, Math.min(own.l, 0.78)), c: Math.max(0.06, Math.min(own.c, 0.12)) }) : '#c9a24b', [bg], 5)
    return { grounds: [bg], bg, ink, accent: gold, soft: mix(ink, bg, 0.2), key: readable(own ? tone(own, { l: 0.86, c: Math.max(0.06, Math.min(own.c, 0.1)) }) : '#ecc873', [bg], 8), leaf: mix(gold, bg, 0.62), deep: fromLch({ l: [0.13, 0.17][ground]!, c: [0.038, 0.055][ground]!, h: hue }) }
  },
  // One sprig, cut the same on both sides.
  ending: { room: 0.13, draw({ ctx, p, ct }, at) {
    const grown = p.scene.format === 'video' ? 0.45 + 0.55 * easeOut(ct / 1400) : 1
    const long = Math.min(at.w * 0.36, at.h * 2.4)
    ctx.save()
    ctx.translate(at.x + at.w / 2, at.y + at.h * 0.62)
    for (const side of [1, -1]) {
      ctx.save()
      ctx.scale(side, 1)
      const pts = Array.from({ length: 41 }, (_, k): [number, number] => { const f = k / 40; return [f * long, Math.sin(f * Math.PI * 1.35) * -at.h * 0.3] })
      const on = (list: number[], size: number, turn: number) => list.map((f, k) => ({ at: f, side: k % 2 ? 1 : -1, size, turn }))
      drawStem(ctx, { pts, width: 9, from: 0, to: 1, thorns: on([0.2, 0.42, 0.64, 0.84], 21, 0), leaves: on([0.12, 0.3, 0.52, 0.74, 0.94], at.h * 0.32, 0.8) }, grown, p.pal.accent, p.pal.leaf as string, p.scene.format === 'video' ? ct / 1000 : 0)
      ctx.restore()
    }
    ctx.fillStyle = p.pal.key as string
    ctx.rotate(Math.PI / 4)
    ctx.fillRect(-11, -11, 22, 22)
    ctx.restore()
  } },
  ground({ ctx, p, t }) {
    const { w, h, safe } = p.frame
    ctx.fillStyle = p.pal.bg
    ctx.fillRect(0, 0, w, h)
    const g = ctx.createRadialGradient(w / 2, h * 0.46, Math.min(w, h) * 0.2, w / 2, h * 0.46, Math.hypot(w, h) * 0.55)
    g.addColorStop(0, alpha(p.pal.deep as string, 0))
    g.addColorStop(1, alpha(p.pal.deep as string, 0.95))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    const still = p.scene.format !== 'video'
    const time = still ? 0 : t / 1000
    // Already well grown on the first frame, and still growing on the last.
    const grown = still ? 1 : 0.42 + 0.58 * clamp(t / p.total) ** 0.8
    for (const s of stems(p)) drawStem(ctx, s, grown, p.pal.accent, p.pal.leaf as string, time)
    if (!still) {
      // Pollen sinks through the margins, where no text ever goes.
      const r = rng(p.scene.seed ^ 0x33)
      const lane = safe.x - 18
      for (let k = 0; k < 18; k++) {
        const x = k % 2 ? r() * lane : w - r() * lane
        const y = (r() + time * (0.012 + r() * 0.014)) % 1
        ctx.fillStyle = alpha(p.pal.key as string, 0.7 * Math.sin(Math.PI * y))
        ctx.beginPath()
        ctx.arc(x + Math.sin(time * 0.8 + k) * 9, y * h, 2.4 + r() * 2.6, 0, 7)
        ctx.fill()
      }
    }
    grain(ctx, p, 0.1)
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    const block = card.block!
    for (const r of block.runs) {
      const k = phraseOf(card, r.tok)
      const age = still ? 1e6 : ct - card.arrives[k]! + (k === 0 ? (index === 0 ? 600 : 200) : 0)
      if (age <= 0) continue
      const u = easeInOut(clamp(age / 460))
      const color = stressed(card, r) ? (p.pal.key as string) : p.pal.ink
      if (u >= 1) { drawRun(ctx, r, color); continue }
      // Cut in from the left behind a fine gold edge.
      const first = block.runs.find((x) => phraseOf(card, x.tok) === k && x.y === r.y)!
      const row = block.runs.filter((x) => phraseOf(card, x.tok) === k && x.y === r.y)
      const end = row.at(-1)!.x + row.at(-1)!.w
      const edge = first.x + (end - first.x) * u
      // Each word comes up whole as the edge passes, so no letter is ever sliced.
      ctx.globalAlpha = clamp((edge - r.x) / (r.w * 0.8))
      drawRun(ctx, r, color)
      ctx.globalAlpha = 1
      if (r === first) {
        ctx.fillStyle = alpha(p.pal.accent, 1 - u)
        ctx.fillRect(edge, r.y - r.size * 0.78, 3, r.size)
      }
    }
  },
}
