import { alpha, fromLch, mix, readable, tone, toLch } from './color.ts'
import { clamp, drawRun, easeInOut, grain, layer, phraseOf, rng, stressed, underline, type LookDef } from './kit.ts'

/** Where the candle stands, as parts of the picture: below the words, high to one side, or low in a corner. */
const SEATS = [[0.5, 0.74], [0.86, 0.16], [0.1, 0.86]] as const

/** A flame is this color whatever the cover is. */
const CANDLE = '#ffb95e'

/** Near dark, one candle. Words warm up from ember to light, as if the flame came closer. */
export const burn: LookDef = {
  id: 'burn',
  name: 'Slow Burn',
  suits: 'Historical and dark romance',
  moves: 'Words warm from ember to light',
  grounds: ['Black cherry', 'Midnight', 'Firelight'],
  face: { family: 'im-fell-double-pica', weight: 400, italic: true },
  lineHeight: 1.16,
  align: 'center',
  byRow: true,
  arrive: { word: 230, gap: 420, by: 0.52 },
  palette(ground, accent) {
    const a = toLch(accent ?? ['#c2541f', '#5f6fd0', '#b8481c'][ground]!)
    const c = Math.max(Math.min(a.c, 0.15), accent && a.c < 0.03 ? 0.03 : 0.115)
    // Two dark rooms with a candle in them, and one that the flame fills.
    const bg = ['#1a0f14', fromLch({ l: 0.225, c: 0.06, h: 275 }), tone(a, { l: 0.36, c: c * 0.85 })][ground]!
    const glow = tone(a, { l: Math.max(0.4, Math.min(a.l, 0.5)), c })
    const ink = readable('#f3dfc8', [bg, glow], 6)
    const flame = tone({ ...a, h: accent ? a.h : 65 }, { l: 0.84, c: 0.12 })
    const key = readable(tone({ ...a, h: accent ? a.h : 72 }, { l: 0.86, c: 0.14 }), [bg, glow], 3.6)
    return { grounds: [bg, glow], bg, ink, accent: glow, seat: String(ground), soft: mix(ink, bg, 0.08), ember: mix(glow, flame, 0.45), flame, key, board: key }
  },
  // The candle itself, seen for once.
  ending: { room: 0.2, draw({ ctx, p, ct }, at) {
    const s = p.scene.format === 'video' ? ct / 1000 : 0.6
    const [x, h] = [at.x + at.w / 2, at.h * 0.8]
    const foot = at.y + h
    const lean = Math.sin(s * 1.7) * h * 0.04
    const halo = ctx.createRadialGradient(x, foot - h * 0.4, 0, x, foot - h * 0.4, h * 0.95)
    halo.addColorStop(0, alpha(CANDLE, 0.34))
    halo.addColorStop(1, alpha(CANDLE, 0))
    ctx.fillStyle = halo
    ctx.fillRect(x - h, foot - h * 1.4, h * 2, h * 1.95)
    for (const [part, color] of [[1, CANDLE], [0.58, '#fff6e4']] as const) {
      const [tall, wide] = [h * part, h * 0.2 * part]
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(x + lean, foot - tall)
      ctx.bezierCurveTo(x + lean * 0.6 + wide * 0.35, foot - tall * 0.66, x + wide * 1.25, foot - tall * 0.42, x + wide * 0.85, foot - tall * 0.16)
      ctx.quadraticCurveTo(x + wide * 0.5, foot, x, foot)
      ctx.quadraticCurveTo(x - wide * 0.5, foot, x - wide * 0.85, foot - tall * 0.16)
      ctx.bezierCurveTo(x - wide * 1.25, foot - tall * 0.42, x + lean * 0.6 - wide * 0.35, foot - tall * 0.66, x + lean, foot - tall)
      ctx.fill()
    }
    ctx.strokeStyle = p.pal.bg
    ctx.lineCap = 'round'
    ctx.lineWidth = h * 0.028
    ctx.beginPath()
    ctx.moveTo(x, foot - h * 0.1)
    ctx.lineTo(x, foot + h * 0.12)
    ctx.stroke()
  } },
  ground({ ctx, p, t }) {
    const { w, h, safe } = p.frame
    const still = p.scene.format !== 'video'
    ctx.fillStyle = p.pal.bg
    ctx.fillRect(0, 0, w, h)
    const s = t / 1000
    // Two slow waves that never line up. Far slower than a flicker.
    const breath = still ? 0.55 : 0.5 + 0.3 * Math.sin(s * 1.15) + 0.16 * Math.sin(s * 2.3 + 1.7)
    const [seatX, seatY] = SEATS[Number(p.pal.seat)]!
    const cx = w * (seatX + (still ? 0 : 0.012 * Math.sin(s * 0.9)))
    const cy = h * seatY
    const r = Math.max(w, h) * (0.58 + 0.04 * breath)
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, alpha(p.pal.accent, 0.86 + 0.1 * breath))
    g.addColorStop(0.32, alpha(p.pal.accent, 0.52 + 0.08 * breath))
    g.addColorStop(0.68, alpha(p.pal.accent, 0.12))
    g.addColorStop(1, alpha(p.pal.accent, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    const shade = layer(p, 'shade', w, h, 0.25, (c) => {
      const v = c.createRadialGradient(w / 2, h * 0.52, Math.min(w, h) * 0.35, w / 2, h * 0.52, Math.hypot(w, h) * 0.56)
      v.addColorStop(0, 'rgba(0,0,0,0)')
      v.addColorStop(1, 'rgba(0,0,0,.6)')
      c.fillStyle = v
      c.fillRect(0, 0, w, h)
    })
    ctx.drawImage(shade as CanvasImageSource, 0, 0, w, h)
    // Sparks climb in the margins, where no text ever goes.
    const lane = safe.x - 24
    const rand = rng(p.scene.seed)
    for (let k = 0; k < 26; k++) {
      const side = rand() < 0.5 ? rand() * lane : w - rand() * lane
      const speed = 0.02 + rand() * 0.035
      const y = 1 - ((rand() + s * speed) % 1)
      const x = side + Math.sin(s * (0.5 + rand()) + k) * 14
      const size = 2 + rand() * 3.4
      ctx.fillStyle = alpha(p.pal.flame as string, 0.55 * Math.sin(Math.PI * y) * (0.4 + rand() * 0.6))
      ctx.beginPath()
      ctx.arc(x, y * h, size, 0, 7)
      ctx.fill()
    }
    grain(ctx, p, 0.16)
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    for (const r of card.block!.runs) {
      const k = phraseOf(card, r.tok)
      const rowOf = (tok: number) => card.block!.rows.findIndex((q) => tok <= q.last)
      const into = rowOf(r.tok) - rowOf(card.phrases[k]!)
      const age = still ? 1e6 : ct - card.arrives[k]! - into * 180 + (k === 0 ? (index === 0 ? 900 : 260) : 0)
      if (age <= 0) continue
      const u = easeInOut(clamp(age / 760))
      const warm = u < 0.5 ? mix(p.pal.ember as string, p.pal.flame as string, u * 2) : mix(p.pal.flame as string, stressed(card, r) ? (p.pal.key as string) : p.pal.ink, u * 2 - 1)
      ctx.globalAlpha = clamp(age / 260)
      drawRun(ctx, r, warm)
      underline(ctx, card, r)
    }
    ctx.globalAlpha = 1
  },
}
