import { hasHue, readable, strength, tone, toLch } from './color.ts'
import { layClosing } from './closing.ts'
import { clamp, drawRun, lerp, phraseOf, rng, stressed, underline, type LookDef, type Palette } from './kit.ts'

/** Hard blocks and hard cuts, never more than two changes a second. Between them the words come slowly nearer, and a strip runs along one edge like a fuse. */
export const cold: LookDef = {
  id: 'cold',
  name: 'Cold Open',
  suits: 'Thriller and suspense',
  moves: 'Hard cuts, one phrase at a time',
  grounds: ['Black first', 'Bone first', 'Color first'],
  face: { family: 'big-shoulders', weight: 850, italic: false },
  lineHeight: 1.08,
  align: 'left',
  byRow: true,
  stresses: true,
  scale: 1.25,
  arrive: { word: 0, gap: 560, by: 0.72 },
  cut: true,
  box: (f, b) => (f.h > 700 ? { ...b, y: b.y + 24, h: b.h - 48 } : b),
  palette(_ground, cover) {
    // A black and white cover has no color to take, so the look keeps its own red.
    const accent = cover && hasHue(cover) ? cover : null
    const a = toLch(accent ?? '#d7261e')
    // The strips on black and on bone. The full block has to be light enough for a black word and dark enough for a bone one.
    const block = accent ? tone(a, { l: Math.max(0.5, Math.min(a.l, 0.61)), c: strength(a, 0.18) }) : '#d7261e'
    // Bone letters need a dark block, and a dark yellow is brown. So yellow stays bright, under black letters.
    const bright = accent && a.c > 0.08 && a.h > 42 && a.h < 118 && a.l > 0.62
    const full = bright ? tone(a, { l: Math.max(0.74, Math.min(a.l, 0.86)), c: Math.max(a.c, 0.14) }) : readable(tone(toLch(block), { l: 0.66 }), ['#e8e6e1'], 4.6)
    return {
      grounds: ['#0d0d0f'], bg: '#0d0d0f', ink: '#e8e6e1', accent: bright ? full : block, soft: '#b9b6ae',
      bone: '#e8e6e1', night: '#0d0d0f',
      full, fullInk: bright ? '#0d0d0f' : '#e8e6e1', fullHot: bright ? readable('#b3161c', [full], 3.4) : '#e8e6e1',
      live: readable(bright ? full : block, ['#0d0d0f'], 5), dark: readable(block, ['#e8e6e1'], 5),
    }
  },
  // One hard block down to the title, as on the poster of a film.
  ending: { room: 0, seat: 0.86, draw({ ctx, p, index, ct, card }, _at, text) {
    const { w, h } = p.frame
    const down = p.scene.format === 'video' ? lerp(0.93, 1, ct / card.dur) : 1
    ctx.fillStyle = blockOf(p.pal, p.scene.settings.ground, index).block
    // Wider than the picture, because the card is drawn a little smaller at first.
    ctx.fillRect(-w * 0.05, -h * 0.05, w * 1.1, h * 0.05 + Math.max(h * 0.055, text.y - h * 0.045) * down)
  } },
  ground({ ctx, p, index, card, ct }) {
    const { w, h, safe } = p.frame
    const { bg, block } = blockOf(p.pal, p.scene.settings.ground, index)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    const r = rng(p.scene.seed + index * 97)
    ctx.fillStyle = block
    // The strip reaches its full length just before the card ends, so the moment used for a still picture shows it whole.
    const run = p.scene.format === 'video' ? lerp(0.3, 1, clamp(ct / (card.dur * 0.9))) : 1
    if (card.spec.kind !== 'words') {
      if (!layClosing(p, index).shape) ctx.fillRect(0, 0, w * run, h * 0.055)
      return
    }
    // The block always stays outside the words.
    const top = safe.y - h * 0.018
    const low = safe.y + safe.h + h * 0.03
    const side = safe.x * 0.42
    const kind = (index + Math.floor(r() * 2)) % 4
    if (h < 700) ctx.fillRect(kind % 2 ? w - side : 0, 0, side, h * run)
    else if (kind === 0) ctx.fillRect(0, low, w * run, h - low)
    else if (kind === 1) ctx.fillRect(0, 0, side, h * run)
    else if (kind === 2) ctx.fillRect(w * (1 - run), 0, w * run, top * 0.72)
    else ctx.fillRect(w - side, h * (1 - run), side, h * run)
  },
  words({ ctx, p, card, ct, index }) {
    const still = p.scene.format !== 'video'
    const { ink, hot, beside } = blockOf(p.pal, p.scene.settings.ground, index)
    const plain = card.block!.runs.some((r) => stressed(card, r)) ? beside : ink
    const { w, h } = p.frame
    let now = 0
    card.arrives.forEach((a, k) => { if (still || ct >= a) now = k })
    ctx.save()
    if (!still) {
      const near = lerp(0.97, 1, ct / card.dur)
      ctx.translate(w / 2, h / 2)
      ctx.scale(near, near)
      ctx.translate(-w / 2, -h / 2)
    }
    for (const r of card.block!.runs) {
      const k = phraseOf(card, r.tok)
      if (k > now) continue
      // Each phrase lands with one short knock from the side.
      const knock = still || (k === 0 && index === 0) ? 0 : 16 * (1 - clamp((ct - card.arrives[k]!) / 110))
      drawRun(ctx, r, stressed(card, r) ? hot : plain, knock)
      underline(ctx, card, r, knock)
    }
    ctx.restore()
  },
}

/** The colors of one card. Two kinds take turns, so every card is a hard cut from the last. `beside` is for plain words with stressed ones among them. */
export function blockOf(pal: Palette, ground: number, index: number): { bg: string; ink: string; soft: string; hot: string; beside: string; block: string } {
  const c = pal as Record<string, string>
  const night = { bg: c.night!, ink: c.ink!, soft: c.soft!, hot: c.live!, beside: c.ink!, block: c.accent! }
  const bone = { bg: c.bone!, ink: c.night!, soft: '#3b3a37', hot: c.dark!, beside: c.night!, block: c.accent! }
  // On the cover's color bone is the lightest there is, so the stressed words get it and the others are black. A bright yellow is the other way round.
  const full = { bg: c.full!, ink: c.fullInk!, soft: c.fullInk!, hot: c.fullHot!, beside: c.night!, block: c.night! }
  return ([[night, bone], [bone, night], [full, night]] as const)[ground as 0 | 1 | 2][(index % 2) as 0 | 1]
}
