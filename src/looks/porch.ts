import type { Ctx } from './fonts.ts'
import { alpha, fromLch, mix, readable, tone, toLch } from './color.ts'
import type { Frame } from '../scene/types.ts'
import { cached, clamp, drawRun, easeOut, gapTo, grain, layer, phraseOf, rng, stressed, underline, type Draw, type LookDef, type Palette, type Prepared } from './kit.ts'
import { allRects } from './texts.ts'

/** A low street cut from paper at dusk. One window lights for each phrase, smoke climbs, and a cat keeps watch on a roof. */

interface House { x: number; w: number; wall: number; roof: number; kind: 'gable' | 'side' | 'flat'; chimney: number }
/** A window, and how far its light may reach before it would touch a text. */
interface Pane { x: number; y: number; w: number; h: number; glow: number }

interface Star { x: number; y: number; size: number; light: number; pace: number }

/** The width of a house. Everything on the street is measured in it. */
const unitOf = (h: number) => (h < 700 ? 90 : h < 1200 ? 150 : h > 1500 ? 210 : 165)
/** Where the front walls begin. They stand above the title line, so that it sits on solid wall. */
const roofBase = ({ h }: Frame, low: number) => Math.min(h * (h < 700 ? 0.8 : h > 1500 ? 0.75 : 0.77), low - unitOf(h) * 0.62)

function street(p: Prepared): { front: House[]; back: House[]; near: House[]; panes: Pane[] } {
  return cached(p, 'street', () => {
    const { w, h, safe } = p.frame
    const r = rng(p.scene.seed ^ 0x9e37)
    const base = roofBase(p.frame, p.low)
    const row = (unit: number, base: number, steps: number): House[] => {
      const out: House[] = []
      for (let x = -unit * r(); x < w; ) {
        const hw = unit * (0.95 + r() * 0.75)
        out.push({ x, w: hw, wall: base + r() * unit * 0.24, roof: unit * (0.4 + r() * 0.26), kind: (['gable', 'side', 'gable', 'flat'] as const)[Math.floor(r() * 4)]!, chimney: r() < 0.6 ? 0.2 + r() * 0.6 : -1 })
        // Front houses touch, so no pale seam runs behind the title.
        x += hw * (0.95 + r() * steps)
      }
      return out
    }
    const unit = unitOf(h)
    const back = row(unit * 0.8, base - unit * 0.34, 0.1)
    const front = row(unit, base, 0.04)
    // On a tall picture there is room for the near side of the street too, below the credit.
    const near = h > 1500 ? row(unit * 1.2, Math.max(safe.y + safe.h + unit * 0.9, base + unit * 1.35), 0.04) : []
    const panes: Pane[] = []
    const texts = allRects(p)
    for (const f of [...front, ...near]) {
      const cols = f.w > unit * 1.25 ? 3 : 2
      const pw = unit * 0.15
      const ph = unit * 0.21
      for (let rowN = 0; rowN < 2; rowN++) {
        for (let c = 0; c < cols; c++) {
          const x = f.x + (f.w * (c + 1)) / (cols + 1) - pw / 2
          const y = f.wall + unit * (0.14 + rowN * 0.44)
          const hidden = near.length > 0 && front.includes(f) && y + ph > near[0]!.wall - unit * 0.8
          const glow = Math.min(pw * 3.4, gapTo(texts, x + pw / 2, y + ph / 2) - 6)
          if (x > 30 && x + pw < w - 30 && y + ph < h - 20 && !hidden && glow > pw * 1.9) panes.push({ x, y, w: pw, h: ph, glow })
        }
      }
    }
    // The order windows light in: near the middle first, then wandering outward. Each draws its lot once,
    // because a sort may compare in any order, and the file must light the same windows as the preview.
    const turns = panes.map((q) => ({ q, at: Math.abs(q.x - w / 2) + r() * w * 0.5 })).sort((a, b) => a.at - b.at)
    return { front, back, near, panes: turns.map((x) => x.q) }
  })
}

function houses(ctx: Ctx, list: House[], h: number, color: string, shadow: string): void {
  for (const pass of [shadow, color]) {
    ctx.fillStyle = pass
    const dx = pass === shadow ? 7 : 0
    const dy = pass === shadow ? -6 : 0
    ctx.beginPath()
    for (const o of list) {
      const e = o.w * 0.06
      ctx.rect(o.x + dx, o.wall + dy, o.w, h - o.wall + 20)
      if (o.kind === 'gable') {
        ctx.moveTo(o.x - e + dx, o.wall + 2 + dy)
        ctx.lineTo(o.x + o.w / 2 + dx, o.wall - o.roof + dy)
        ctx.lineTo(o.x + o.w + e + dx, o.wall + 2 + dy)
      } else if (o.kind === 'side') {
        ctx.moveTo(o.x - e + dx, o.wall + 2 + dy)
        ctx.lineTo(o.x + o.w * 0.14 + dx, o.wall - o.roof * 0.72 + dy)
        ctx.lineTo(o.x + o.w * 0.86 + dx, o.wall - o.roof * 0.72 + dy)
        ctx.lineTo(o.x + o.w + e + dx, o.wall + 2 + dy)
      } else ctx.rect(o.x - e + dx, o.wall - o.roof * 0.16 + dy, o.w + e * 2, o.roof * 0.2)
      if (o.chimney > 0 && o.kind !== 'flat') ctx.rect(o.x + o.w * o.chimney + dx, o.wall - o.roof * 0.95 + dy, o.w * 0.09, o.roof * 0.9)
    }
    ctx.fill()
  }
}

/** Snow along the gables. */
function snowOn(g: Ctx, list: House[]): void {
  g.fillStyle = '#f4f8ff'
  for (const o of list) {
    if (o.kind !== 'gable') continue
    g.beginPath()
    g.moveTo(o.x - o.w * 0.06, o.wall)
    g.lineTo(o.x + o.w / 2, o.wall - o.roof)
    g.lineTo(o.x + o.w * 1.06, o.wall)
    g.lineTo(o.x + o.w * 0.98, o.wall)
    g.lineTo(o.x + o.w / 2, o.wall - o.roof + o.w * 0.1)
    g.lineTo(o.x + o.w * 0.02, o.wall)
    g.fill()
  }
}

/** Stars above the roofs, clear of every text. Each twinkles at its own pace. */
const starsOf = (p: Prepared): Star[] => cached(p, 'stars', () => {
  const { w, h } = p.frame
  const r = rng(p.scene.seed ^ 77)
  const words = allRects(p)
  const roofs = roofBase(p.frame, p.low) - unitOf(h)
  return Array.from({ length: 46 }, () => ({ y: r() * h * 0.6, x: r() * w, light: 0.35 + r() * 0.4, size: 1.5 + r() * 2, pace: 0.7 + r() * 1.3 })).filter((s) => s.y < roofs && gapTo(words, s.x, s.y) >= 30)
})

/** The house with the smoking chimney and the one with the cat: whole houses, as near the middle as there are. */
const lively = (p: Prepared): { smoke?: { x: number; y: number }; cat?: { x: number; y: number; way: number } } => cached(p, 'lively', () => {
  const { w } = p.frame
  const list = street(p).front.filter((o) => o.x > 24 && o.x + o.w < w - 24).sort((a, b) => Math.abs(a.x + a.w / 2 - w / 2) - Math.abs(b.x + b.w / 2 - w / 2))
  const flat = list.find((o) => o.kind !== 'gable')
  const pipe = list.find((o) => o !== flat && o.chimney > 0 && o.kind !== 'flat')
  return {
    ...(pipe ? { smoke: { x: pipe.x + pipe.w * (pipe.chimney + 0.045), y: pipe.wall - pipe.roof * 0.95 } } : {}),
    ...(flat ? { cat: { x: flat.x + flat.w * (flat.chimney > 0.5 ? 0.32 : 0.68), y: flat.wall - flat.roof * (flat.kind === 'flat' ? 0.15 : 0.71), way: flat.chimney > 0.5 ? -1 : 1 } } : {}),
  }
})

/** A cat seen from behind, sitting, with only its tail awake. */
function drawCat(ctx: Ctx, x: number, y: number, size: number, way: number, color: string, s: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size * way, size)
  ctx.fillStyle = ctx.strokeStyle = color
  ctx.beginPath()
  // The back, from the haunches up to the neck.
  ctx.moveTo(-0.27, 0.02)
  ctx.bezierCurveTo(-0.36, -0.3, -0.17, -0.42, -0.13, -0.62)
  ctx.lineTo(0.13, -0.62)
  ctx.bezierCurveTo(0.17, -0.42, 0.36, -0.3, 0.27, 0.02)
  ctx.fill()
  // The head, and two ears.
  ctx.beginPath()
  ctx.ellipse(0, -0.73, 0.185, 0.16, 0, 0, 7)
  ctx.fill()
  for (const e of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(e * 0.18, -0.72)
    ctx.lineTo(e * 0.165, -1)
    ctx.lineTo(e * 0.03, -0.86)
    ctx.fill()
  }
  const swing = Math.sin(s * 1.6)
  ctx.lineWidth = 0.085
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0.16, -0.05)
  ctx.bezierCurveTo(0.5, 0, 0.62, -0.12, 0.6 + swing * 0.06, -0.34)
  ctx.quadraticCurveTo(0.58 + swing * 0.12, -0.5, 0.68 + swing * 0.2, -0.56 + Math.abs(swing) * 0.05)
  ctx.stroke()
  ctx.restore()
}

/** Round puffs that thin out as they climb, and are gone before they reach any text. */
function drawSmoke(ctx: Ctx, p: Prepared, from: { x: number; y: number }, unit: number, s: number): void {
  const texts = allRects(p)
  const color = mix(p.pal.low as string, p.pal.snow ? '#ffffff' : p.pal.ink, p.pal.snow ? 0.6 : 0.42)
  for (let k = 0; k < 6; k++) {
    const u = (s * 0.11 + k / 6) % 1
    const x = from.x + unit * (0.3 * u + 0.07 * Math.sin(u * 7 + s * 0.5))
    const y = from.y - unit * 1.25 * u
    const size = unit * (0.045 + 0.12 * u)
    const free = clamp((gapTo(texts, x, y) - size - 14) / 26)
    if (!free) continue
    ctx.fillStyle = alpha(color, 0.5 * free * Math.sin(Math.PI * Math.min(1, u * 1.02 + 0.08)))
    ctx.beginPath()
    ctx.arc(x, y, size, 0, 7)
    ctx.fill()
  }
}

function lit(d: Draw): number {
  const { p, index, ct } = d
  if (p.scene.format !== 'video') return 6 + index * 2
  let n = 1
  p.cards.forEach((c, k) => {
    if (k < index) n += Math.max(1, c.phrases.length)
    else if (k === index) c.arrives.forEach((a, q) => { if (q > 0) n += clamp((ct - a) / 260) })
  })
  return n
}

export const porch: LookDef = {
  id: 'porch',
  name: 'Porch Light',
  suits: 'Cozy mystery and small town',
  moves: 'A window lights for each phrase',
  grounds: ['Dusk', 'Late evening', 'Snowy morning'],
  face: { family: 'young-serif', weight: 400, italic: false },
  lineHeight: 1.18,
  align: 'center',
  byRow: true,
  scale: 0.9,
  arrive: { word: 180, gap: 420, by: 0.55 },
  // The words end above the highest chimney.
  box: (f, b, low) => ({ ...b, h: Math.min(b.h, roofBase(f, low) - unitOf(f.h) * 0.87 - 16 - b.y) }),
  palette(ground, accent): Palette {
    const a = accent ? toLch(accent) : null
    const hue = [262, 285, 235][ground]!
    if (ground === 2) {
      const shade = (l: number, c: number) => fromLch({ l, c, h: hue })
      const [top, low] = [shade(0.84, 0.035), a ? tone(a, { l: 0.93, c: Math.max(0.03, Math.min(a.c, 0.055)) }) : '#f6ece0']
      return {
        grounds: [top, low], bg: top, ink: '#1c2540', accent: '#ffcf70', soft: '#36405c', low, hot: '#7d4300', key: readable('#8a3f00', [top, low], 5), wallInk: '#f8faff', star: '#ffffff',
        back: shade(0.62, 0.045), front: shade(0.36, 0.045), dark: shade(0.23, 0.035), snow: 'yes',
      }
    }
    const chroma = [0.052, 0.05][ground]!
    const top = ground === 0 ? '#24324f' : fromLch({ l: 0.2, c: chroma, h: hue })
    // The last light on the horizon takes the book's own color.
    const low = tone(a ?? { l: 0, c: 0, h: hue + 28 }, { l: [0.46, 0.34][ground]!, c: a ? Math.max(0.05, Math.min(a.c, 0.1)) : chroma + 0.012 })
    const ink = readable('#fff4df', [top, low], 5.4)
    const night = (l: [number, number], part: number) => fromLch({ l: l[ground]!, c: chroma * part, h: hue })
    return {
      grounds: [top, low], bg: top, ink, accent: '#ffcf70', soft: mix(ink, top, 0.12), low, star: ink, key: readable('#ffcf70', [top, low], 4.6),
      back: night([0.26, 0.19], 0.9), front: night([0.18, 0.135], 0.8), dark: night([0.12, 0.09], 0.6), snow: '',
    }
  },
  ground(d) {
    const { ctx, p, t } = d
    const { w, h, safe } = p.frame
    const { front, back, near, panes } = street(p)
    const paper = layer(p, 'paper', w, h, 1, (g) => {
      const sky = g.createLinearGradient(0, 0, 0, roofBase(p.frame, p.low))
      sky.addColorStop(0, p.pal.bg)
      sky.addColorStop(0.42, mix(p.pal.bg, p.pal.low as string, 0.2))
      sky.addColorStop(1, p.pal.low as string)
      g.fillStyle = sky
      g.fillRect(0, 0, w, h)
      houses(g, back, h, p.pal.back as string, alpha(p.pal.dark as string, 0.35))
      houses(g, front, h, p.pal.front as string, alpha(p.pal.dark as string, 0.5))
      if (p.pal.snow) snowOn(g, front)
      if (near.length) houses(g, near, h, mix(p.pal.front as string, p.pal.dark as string, 0.75), alpha(p.pal.back as string, 0.5))
      if (p.pal.snow) snowOn(g, near)
      g.fillStyle = p.pal.dark as string
      for (const q of panes) g.fillRect(q.x, q.y, q.w, q.h)
      grain(g, p, 0.14)
    })
    ctx.drawImage(paper as CanvasImageSource, 0, 0)
    const s = p.scene.format === 'video' ? t / 1000 : 3
    if (!p.pal.snow) for (const [k, q] of starsOf(p).entries()) {
      ctx.fillStyle = alpha(p.pal.ink, q.light * (1 + 0.5 * Math.sin(s * q.pace + k)))
      ctx.beginPath()
      ctx.arc(q.x, q.y, q.size, 0, 7)
      ctx.fill()
    }
    const { smoke, cat } = lively(p)
    if (smoke) drawSmoke(ctx, p, smoke, unitOf(h), s)
    if (cat) drawCat(ctx, cat.x, cat.y, unitOf(h) * 0.3, cat.way, p.pal.front as string, s)
    const on = lit(d)
    panes.slice(0, Math.ceil(on)).forEach((q, k) => {
      // Every third window has a fire or a candle behind it.
      const u = easeOut(clamp(on - k)) * (k % 3 ? 1 : 0.86 + 0.14 * Math.sin(s * 2.1 + k * 2) * Math.sin(s * 0.9 + k))
      const cx = q.x + q.w / 2
      const cy = q.y + q.h / 2
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, q.glow)
      glow.addColorStop(0, alpha(p.pal.accent, 0.42 * u))
      glow.addColorStop(1, alpha(p.pal.accent, 0))
      ctx.fillStyle = glow
      ctx.fillRect(cx - q.glow, cy - q.glow, q.glow * 2, q.glow * 2)
      ctx.fillStyle = mix(p.pal.dark as string, p.pal.accent, u)
      ctx.fillRect(q.x, q.y, q.w, q.h)
      ctx.fillStyle = p.pal.front as string
      ctx.fillRect(cx - 2, q.y, 4, q.h)
      ctx.fillRect(q.x, q.y + q.h * 0.45, q.w, 4)
    })
    if (p.pal.snow) {
      const r = rng(p.scene.seed ^ 311)
      for (let k = 0; k < 70; k++) {
        const left = r() < 0.5
        // Snow falls in the margins, where no text ever goes.
        const lane = left ? r() * (safe.x - 16) : w - r() * (safe.x - 16)
        const y = ((r() + s * (0.018 + r() * 0.02)) % 1) * h
        ctx.fillStyle = alpha(p.pal.star as string, 0.3 + r() * 0.45)
        ctx.beginPath()
        ctx.arc(lane + Math.sin(s * 0.7 + k) * 8, y, 2 + r() * 3.4, 0, 7)
        ctx.fill()
      }
    }
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    for (const r of card.block!.runs) {
      const k = phraseOf(card, r.tok)
      const age = still ? 1e6 : ct - card.arrives[k]! + (k === 0 ? (index === 0 ? 700 : 240) : 0)
      if (age <= 0) continue
      const u = easeOut(clamp(age / 420))
      ctx.globalAlpha = u
      drawRun(ctx, r, stressed(card, r) ? (p.pal.key as string) : p.pal.ink, 0, (1 - u) * 14)
      underline(ctx, card, r, 0, (1 - u) * 14)
    }
    ctx.globalAlpha = 1
  },
}
