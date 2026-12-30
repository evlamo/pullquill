import type { Block } from '../scene/types.ts'
import { layClosing } from './closing.ts'
import { alpha, fromLch, readable, tint, tone, toLch } from './color.ts'
import type { Ctx } from './fonts.ts'
import { fontCss } from './fonts.ts'
import { allText, cached, clamp, drawRun, easeInOut, lerp, rng, scribble, stressed, type Draw, type LookDef } from './kit.ts'

/**
 * A close, slightly tilted page. The real paragraph runs on around the line, blurred past reading,
 * and a marker sweeps along the words.
 */

const TILT = -0.034
export const SWEEP_BY = 0.72

interface PageWord { x: number; y: number; text: string; w: number }

/** The words around the line, set in the same measure so the page looks printed rather than decorated. */
function surroundings(d: Draw, block: Block): PageWord[] {
  const { p, ctx } = d
  return cached(p, `around${d.index}`, () => {
    const size = block.size
    const font = { family: 'literata', weight: 500, italic: false }
    ctx.font = fontCss(font, size)
    const space = ctx.measureText(' ').width
    const left = block.box.x
    const width = Math.max(block.box.w, p.frame.w * 0.8)
    const rows = Math.ceil((p.frame.h * 0.75) / block.lineHeight)
    const out: PageWord[] = []
    // With no book open there is no page around the line, so its own words stand in, far past reading.
    const spare = block.runs.map((r) => r.text).join(' ')
    const flow = (text: string, from: number, x0: number, count: number) => {
      let x = x0
      let row = 0
      const words = text.split(/\s+/).filter(Boolean)
      if (!words.length) return
      for (let k = 0; row < count && k < 900; k++) {
        const w = words[k % words.length]!
        const ww = ctx.measureText(w).width
        if (x + ww > left + width && x > left) { x = left; row++; if (row >= count) break }
        out.push({ x, y: from + row * block.lineHeight, text: w, w: ww })
        x += ww + space
      }
    }
    const first = block.runs[0]!
    const last = block.runs.at(-1)!
    // Before: set from the top so that the last row ends where the line begins.
    const said = (from: number, to: number) => p.cards.slice(from, to).flatMap((c) => (c.spec.kind === 'words' ? [allText(c.spec.toks)] : [])).join(' ')
    const earlier = [p.scene.around.before, said(0, d.index)].filter(Boolean).join(' ')
    const later = [said(d.index + 1, p.cards.length), p.scene.around.after].filter(Boolean).join(' ').replace(/^[^\p{L}“‘"]+/u, '')
    const before = (earlier || spare).split(/\s+/).slice(-rows * 7).join(' ')
    const mark = out.length
    flow(before, 0, left, rows)
    const made = out.slice(mark)
    const lastY = Math.max(0, ...made.map((w) => w.y))
    for (const w of made) w.y += first.y - block.lineHeight - lastY
    const x = last.x + last.w + space
    const startsBelow = x > left + width * 0.85
    flow(later || spare, last.y + (startsBelow ? block.lineHeight : 0), startsBelow ? left : x, rows)
    return out
  })
}

/** Text blurred past reading: painted small, then stretched. Canvas filters are not dependable everywhere. */
function blurred(d: Draw, block: Block): CanvasImageSource {
  const { p } = d
  return cached(p, `blur${d.index}`, () => {
    const { w, h } = p.frame
    const pad = 240
    const words = surroundings(d, block)
    const base = 1 / 4
    let c = p.kit.canvas(Math.ceil((w + pad * 2) * base), Math.ceil((h + pad * 2) * base))
    let g = c.getContext('2d') as Ctx
    g.scale(base, base)
    g.translate(pad, pad)
    g.font = fontCss({ family: 'literata', weight: 500, italic: false }, block.size)
    g.fillStyle = p.pal.ink
    for (const x of words) if (x.y > -pad && x.y < h + pad) g.fillText(x.text, x.x, x.y)
    // Shrink until a letter is about two dots wide, whatever its size was, then stretch it back.
    const size = (scale: number) => {
      const next = p.kit.canvas(Math.max(8, Math.round((w + pad * 2) * scale)), Math.max(8, Math.round((h + pad * 2) * scale)))
      g = next.getContext('2d') as Ctx
      g.imageSmoothingEnabled = true
      g.imageSmoothingQuality = 'high'
      g.drawImage(c as CanvasImageSource, 0, 0, next.width, next.height)
      c = next
    }
    const least = 2.3 / block.size
    let scale = base
    while (scale > least * 2) size((scale /= 2))
    size(least)
    for (scale = least; scale < base; ) size((scale = Math.min(base, scale * 2)))
    return c
  }) as CanvasImageSource
}

/** The blurred page at its slant, with clear paper left for the title line and the credit. */
function around(d: Draw, block: Block, slant: (g: Ctx) => void): CanvasImageSource {
  const { p } = d
  const { w, h } = p.frame
  const k = 1 / 4
  const c = cached(p, 'page', () => p.kit.canvas(Math.ceil(w * k), Math.ceil(h * k)))
  const g = c.getContext('2d') as Ctx
  g.save()
  g.clearRect(0, 0, c.width, c.height)
  g.scale(k, k)
  g.save()
  slant(g)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(blurred(d, block), -240, -240, w + 480, h + 480)
  g.restore()
  if (p.signed || p.scene.credit) {
    const { safe } = p.frame
    const soft = h > 700 ? 84 : 27
    const [top, end] = [p.low - soft - soft / 10, safe.y + safe.h + soft / 4]
    const fade = g.createLinearGradient(0, top, 0, h)
    const stop = (y: number, a: number) => fade.addColorStop((y - top) / (h - top), `rgba(0,0,0,${a})`)
    stop(top, 0)
    stop(top + soft, 1)
    // On a tall page the text comes back below the credit.
    if (h - end > soft * 3) { stop(end, 1); stop(end + soft, 0) } else stop(h, 1)
    g.globalCompositeOperation = 'destination-out'
    g.fillStyle = fade
    g.fillRect(0, top, w, h - top)
  }
  g.restore()
  return c as CanvasImageSource
}

/** One marker stroke with uneven ends, drawn as far as the given width. */
function stroke(ctx: Ctx, x: number, y: number, w: number, h: number, full: number, seed: number): void {
  if (w <= 2) return
  const r = rng(seed)
  const n = Math.max(3, Math.round(full / 90))
  const top = Array.from({ length: n + 1 }, () => (r() - 0.5) * h * 0.07)
  const low = Array.from({ length: n + 1 }, () => (r() - 0.5) * h * 0.07)
  const slant = h * 0.09
  ctx.beginPath()
  ctx.moveTo(x + slant - h * 0.04, y + top[0]!)
  for (let k = 1; k <= n; k++) {
    const px = (full * k) / n
    if (px >= w) break
    ctx.lineTo(x + px, y + top[k]!)
  }
  ctx.lineTo(x + w + slant, y + h * 0.03)
  ctx.quadraticCurveTo(x + w + slant * 1.4, y + h * 0.5, x + w - slant * 0.4, y + h)
  for (let k = n; k >= 0; k--) {
    const px = (full * k) / n
    if (px >= w) continue
    ctx.lineTo(x + px - slant * 0.4, y + h + low[k]!)
  }
  ctx.closePath()
  ctx.fill()
}

export const marked: LookDef = {
  id: 'marked',
  name: 'Marked Page',
  suits: 'Any genre',
  moves: 'A marker sweeps along the words at reading speed',
  grounds: ['White page', 'Tinted page', 'Night page'],
  face: { family: 'literata', weight: 560, italic: true },
  lineHeight: 1.42,
  align: 'left',
  scale: 0.8,
  arrive: { word: 0, gap: 0, by: 0 },
  palette(ground, accent) {
    const night = ground === 2
    const ink = night ? '#f1f0f7' : '#1e1b2e'
    let marker = accent ?? (night ? '#8a2f63' : '#ff9ec6')
    const c = toLch(marker)
    if (ground === 1) {
      // Paper in the book's color, and a white marker.
      const paper = (l: number) => fromLch({ l, c: Math.min(c.c, 0.062), h: c.h })
      return { grounds: [paper(0.88), '#ffffff'], bg: paper(0.88), ink, accent: '#ffffff', soft: tint(ink, (x) => ({ l: x.l + 0.12 })), edge: paper(0.8) }
    }
    const bg = night ? '#15172a' : '#fdfdfb'
    marker = night ? tone(c, { l: Math.min(c.l, 0.46), c: Math.max(c.c, 0.06) }) : tone(c, { l: Math.max(c.l, 0.8), c: Math.max(Math.min(c.c * 1.1, 0.17), 0.05) })
    marker = readable(marker, [ink], night ? 6 : 8)
    return { grounds: [bg, marker], bg, ink, accent: marker, soft: tint(ink, (x) => ({ l: night ? 0.75 : x.l + 0.2 })), edge: night ? '#0b0c18' : '#e2e1e6' }
  },
  // The printed page goes on above and below, with the marker drawn once under the title.
  ending: { room: 0, under: 0.045, draw({ ctx, p, ct, index }, _at, text) {
    const { w, h, safe } = p.frame
    const r = rng(p.scene.seed ^ 0x7a)
    const row = w * 0.068
    const rest = p.scene.credit ? safe.y + safe.h - 70 : h + row
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.rotate(TILT)
    ctx.translate(-w / 2, -h / 2)
    ctx.fillStyle = alpha(p.pal.ink, 0.13)
    for (let y = text.y - row * 1.5; y > -row * 3; y -= row) line(y)
    for (let y = text.y + text.h + row * 1.1; y < h + row * 3; y += row) if (y < rest - row * 1.4 || y > safe.y + safe.h + row * 0.9) line(y)
    ctx.restore()
    function line(y: number) {
      let x = safe.x * 0.7
      const end = w - safe.x * (0.7 + (r() < 0.2 ? r() * 4 : 0))
      while (x < end) {
        const long = Math.min(w * (0.04 + r() * 0.13), end - x)
        if (long > 12) { ctx.beginPath(); ctx.roundRect(x, y, long, row * 0.36, row * 0.18); ctx.fill() }
        x += long + w * 0.022
      }
    }
    const still = p.scene.format !== 'video'
    const title = layClosing(p, index).texts.reduce((a, b) => (b.size > a.size ? b : a))
    const last = title.rows.at(-1)!
    const mark = title.size * 0.2
    ctx.fillStyle = p.pal.accent
    stroke(ctx, last.x - 8, last.y + title.size * 0.29, last.w * (still ? 1 : easeInOut(clamp((ct - 200) / 700))), mark, last.w, p.scene.seed)
  } },
  ground({ ctx, p }) {
    const { w, h } = p.frame
    ctx.fillStyle = p.pal.bg
    ctx.fillRect(0, 0, w, h)
    // The page curves away toward the fold.
    const g = ctx.createLinearGradient(0, 0, w, 0)
    g.addColorStop(0, p.pal.edge as string)
    g.addColorStop(0.13, p.pal.bg)
    g.addColorStop(0.86, p.pal.bg)
    g.addColorStop(1, p.pal.edge as string)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  },
  words(d) {
    const { ctx, p, card, ct } = d
    const block = card.block!
    const { w, h } = p.frame
    const still = p.scene.format !== 'video'
    const k = still ? 0.5 : ct / card.dur
    const drift = lerp(12, -12, k)
    const mid = block.rows.length ? (block.rows[0]!.y + block.rows.at(-1)!.y + block.lineHeight) / 2 : h / 2
    const slant = (g: Ctx) => {
      g.translate(w / 2, mid)
      g.rotate(TILT * (h < 700 ? 0.5 : 1))
      g.translate(-w / 2, -mid + drift)
    }
    ctx.save()
    ctx.globalAlpha = 0.7
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(around(d, block, slant), 0, 0, w, h)
    ctx.globalAlpha = 1
    slant(ctx)

    const total = block.rows.reduce((s, r) => s + r.w, 0)
    const lead = Math.min(total * 0.3, p.frame.w * 0.35)
    const swept = still ? total : lerp(lead, total, easeInOut(clamp(ct / (card.dur * SWEEP_BY))) * 0.5 + clamp(ct / (card.dur * SWEEP_BY)) * 0.5)
    let left = swept
    ctx.fillStyle = p.pal.accent
    block.rows.forEach((r, n) => {
      const reach = Math.min(left, r.w)
      const mh = block.size * 1.16
      stroke(ctx, r.x - block.size * 0.1, r.y + (block.lineHeight - mh) / 2 + block.size * 0.03, reach + (reach >= r.w ? block.size * 0.16 : 0), mh, r.w + block.size * 0.16, p.scene.seed + n * 31 + d.index * 7)
      left -= reach
    })
    for (const run of block.runs) {
      drawRun(ctx, run, p.pal.ink)
      // A pen goes under the stressed words once the marker has passed.
      if (stressed(card, run)) scribble(ctx, run, p.pal.ink, 0, still ? 1 : easeInOut(clamp((ct - card.dur * SWEEP_BY * 0.85) / 420)))
    }
    ctx.restore()
  },
}
