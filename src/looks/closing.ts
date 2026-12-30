import type { CardSpec, Rect } from '../scene/types.ts'
import type { Ctx } from './fonts.ts'
import { alpha, contrast } from './color.ts'
import { cached, drawSmall, easeOut, fitRect, lookCss, setSmall, type Draw, type Picture, type Prepared, type Small, type SmallFace, type SmallLook } from './kit.ts'
import { blockOf } from './cold.ts'

/** Closing cards: the cover, a book in the series, and the whole series. Shared by all looks, dressed by each. */

const size = (c: Picture): [number, number] => [c.width, c.height]

/** What is readable here. Meet Cute and Cold Open change ground from card to card. */
function inks(p: Prepared, index: number): { ink: string; soft: string; hot: string } {
  if (p.look.id === 'cold') return blockOf(p.pal, p.scene.settings.ground, index)
  if (p.look.id === 'thorn' || p.look.id === 'porch' || p.look.id === 'signal') return { ink: p.pal.ink, soft: p.pal.soft, hot: (p.pal.hot as string) ?? p.pal.accent }
  return { ink: p.pal.ink, soft: p.pal.soft, hot: p.pal.ink }
}

/** What is on a closing card, and where. */
export interface Closing {
  texts: Small[]
  covers: { pic: Picture; r: Rect }[]
  /** Books without a cover, in the series picture: a plain board with the title on it. */
  boards: { r: Rect; fill: string; ink: string }[]
  /** A short bar between the title and the name. */
  rule?: Rect
  /** Room for the look's own shape, and the block of text beside it. Only when there is no cover. */
  shape?: { at: Rect; text: Rect }
}

/** The whole cover, never stretched or cropped, with a thin edge so a pale one does not melt into the ground. */
function drawCover(ctx: Ctx, pic: Picture, r: Rect, edge: string): void {
  ctx.fillStyle = 'rgba(0,0,0,.22)'
  ctx.fillRect(r.x + 10, r.y + 12, r.w, r.h)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(pic as CanvasImageSource, r.x, r.y, r.w, r.h)
  ctx.strokeStyle = alpha(edge, 0.35)
  ctx.lineWidth = 1.5
  ctx.strokeRect(r.x, r.y, r.w, r.h)
}

/** A bound book seen from the front, with no picture made up for it: a board, a spine and two thin lines. */
function drawBoard(ctx: Ctx, r: Rect, fill: string, ink: string): void {
  ctx.fillStyle = 'rgba(0,0,0,.22)'
  ctx.fillRect(r.x + 8, r.y + 10, r.w, r.h)
  ctx.fillStyle = fill
  ctx.fillRect(r.x, r.y, r.w, r.h)
  ctx.fillStyle = alpha(ink, 0.2)
  ctx.fillRect(r.x, r.y, r.w * SPINE, r.h)
  ctx.fillStyle = alpha(ink, 0.6)
  for (const y of [0.075, 0.915]) ctx.fillRect(r.x + r.w * (SPINE + 0.08), r.y + r.h * y, r.w * (0.84 - SPINE), Math.max(2, r.w * 0.012))
}
const SPINE = 0.09

export function drawClosing(d: Draw): void {
  const { ctx, p, index, ct } = d
  const u = p.scene.format !== 'video' || p.look.cut ? 1 : easeOut(p.look.settle ? (ct - p.look.settle) / 300 : (ct + 120) / 420)
  const { ink, hot } = inks(p, index)
  const c = layClosing(p, index)
  ctx.save()
  ctx.globalAlpha = u
  // The whole card comes slowly nearer, so the last seconds are never a still picture.
  const { w, h } = p.frame
  const near = p.scene.format === 'video' ? 1 - 0.03 * (1 - ct / d.card.dur) : 1
  ctx.translate(w / 2, h / 2 + (1 - u) * 18)
  ctx.scale(near, near)
  ctx.translate(-w / 2, -h / 2)
  if (c.shape) p.look.ending?.draw(d, c.shape.at, c.shape.text)
  for (const { pic, r } of c.covers) drawCover(ctx, pic, r, ink)
  for (const { r, fill, ink } of c.boards) drawBoard(ctx, r, fill, ink)
  if (c.rule) {
    ctx.fillStyle = hot
    ctx.fillRect(c.rule.x, c.rule.y, c.rule.w, c.rule.h)
  }
  for (const t of c.texts) drawSmall(ctx, t)
  ctx.restore()
}

export function layClosing(p: Prepared, index: number): Closing {
  return cached(p, `closing${index}`, () => {
    const { spec } = p.cards[index]!
    return spec.kind === 'end' ? endCard(p, index, spec) : spec.kind === 'cover' ? coverCard(p, index, spec) : spec.kind === 'shelf' ? shelfCard(p, index, spec) : { texts: [], covers: [], boards: [] }
  })
}

function area(p: Prepared): Rect {
  const { safe } = p.frame
  const box = { ...safe, h: safe.h - (p.frame.h < 700 ? 34 : 64) }
  // Porch Light keeps its street, and Far Signal its line, under the closing card.
  return p.look.box ? p.look.box(p.frame, box, p.low) : box
}

const titleFace = (p: Prepared) => lookCss(p, p.look.id === 'thorn')
/** These faces are wider or narrower than the others, so titles need another size to look alike. */
const titleScale = (p: Prepared) => (p.look.id === 'signal' ? 0.62 : p.look.id === 'cold' ? 1.22 : 1)

/** Adds a text to a list, and says how tall it is. */
const putter = (p: Prepared, texts: Small[]) => (text: string, css: SmallFace, box: Rect, o: SmallLook): number => {
  const t = setSmall(p.ruler, text, css, box, o)
  if (t.rows.length) texts.push(t)
  return t.h
}

/** The room small print needs under a title: a row of this height, or as many as keep it at its least size. */
const roomFor = (p: Prepared, w: number, text: string, css: SmallFace, row: number, o: Omit<SmallLook, 'rows' | 'color'>): number =>
  setSmall(p.ruler, text, css, { x: 0, y: 0, w, h: Infinity }, { ...o, max: Math.min(o.max, row / 1.18), rows: 1, color: '' }).rows.length * row

function endCard(p: Prepared, index: number, s: Extract<CardSpec, { kind: 'end' }>): Closing {
  const pic = s.cover ? p.kit.covers[s.cover] : undefined
  // A book without a title goes by its pen name.
  if (!pic) return titleCard(p, index, { top: s.number ?? '', title: s.title || s.pen, pen: s.title && s.pen, note: s.note })
  const { ink, soft, hot } = inks(p, index)
  const box = area(p)
  const css = lookCss(p)
  const base = p.frame.w
  const texts: Small[] = []
  const put = putter(p, texts)
  const scale = titleScale(p)
  const small = Math.max(0.8, scale)
  // The cover is as large as the texts under it allow. Without a title it stands alone, or with the pen name.
  const looks = {
    number: { max: 42 * Math.max(0.9, Math.min(scale, 1.15)), min: 28 },
    title: { max: base * 0.082 * scale, min: 40 },
    pen: { max: base * 0.038 * small, min: 28 },
    note: { max: base * 0.036 * small, min: 26 },
  }
  const need = { number: roomFor(p, box.w, s.number ?? '', css, 46, looks.number), pen: roomFor(p, box.w, s.pen, css, 44, looks.pen), note: roomFor(p, box.w, s.note, css, 42, looks.note) }
  const rest = Object.values(need).reduce((sum, h) => sum + (h && h + 6), 0)
  const under = rest + (s.title ? Math.max(78, roomFor(p, box.w, s.title, titleFace(p), 52, { max: 40, min: 40 })) : 0)
  const most = Math.min(p.frame.h * 0.62, box.h * 0.73, box.h - p.frame.h * 0.026 - under)
  const room = fitRect(...size(pic), { x: box.x, y: box.y, w: Math.min(box.w, base * 0.72), h: most })
  const gap = p.frame.h * 0.026
  const r = { ...room, x: box.x + (box.w - room.w) / 2, y: box.y + Math.max(0, (box.h - room.h - gap - (s.title ? Math.max(under, p.frame.h * 0.155) : rest)) / 2) }
  let y = r.y + r.h + gap
  const left = box.y + box.h - y
  if (s.number) y += put(s.number, css, { ...box, y, h: need.number }, { ...looks.number, rows: 1, color: hot }) + 6
  if (s.title) y += put(s.title, titleFace(p), { ...box, y, h: left - rest - 6 }, { ...looks.title, rows: 2, color: ink }) + 6
  if (s.pen) y += put(s.pen, css, { ...box, y, h: need.pen }, { ...looks.pen, rows: 1, color: soft }) + 6
  put(s.note, css, { ...box, y, h: box.y + box.h - y }, { ...looks.note, rows: 2, color: hot })
  return { texts, covers: [{ pic, r }], boards: [] }
}

/** Without a cover: the title as large as it goes, set like the words of the look and beside a shape of its own. Never a made-up cover. */
function titleCard(p: Prepared, index: number, s: { top: string; title: string; pen: string; note: string }): Closing {
  const { ink, soft, hot } = inks(p, index)
  const box = area(p)
  const css = lookCss(p)
  const base = p.frame.w
  const scale = titleScale(p)
  const small = Math.max(0.8, scale)
  const { align, ending } = p.look
  const texts: Small[] = []
  const put = putter(p, texts)
  // Everything is stacked from the top first, then the whole stack is moved to its place.
  const art = box.h * (ending?.room ?? 0)
  let y = box.y + (art ? art + base * 0.05 : 0)
  if (s.top) y += put(s.top, css, { ...box, y, h: 80 }, { max: base * 0.046 * small, min: 30, rows: 1, color: hot, align }) + base * 0.02
  y += put(s.title, titleFace(p), { ...box, y, h: box.h * 0.5 }, { max: base * 0.2 * scale, min: 48, keep: base * 0.075 * scale, rows: 5, color: ink, lead: 1.04, align }) + base * 0.03
  const rule = { x: align === 'left' ? box.x : box.x + box.w / 2 - base * 0.06, y, w: base * 0.12, h: 6 }
  const barred = !ending && !!(s.pen || s.note)
  y += barred ? rule.h + base * 0.03 : base * (ending?.under ?? 0)
  if (s.pen) y += put(s.pen, css, { ...box, y, h: 100 }, { max: base * 0.058 * small, min: 32, rows: 1, color: soft, align }) + base * 0.012
  if (s.note) y += put(s.note, css, { ...box, y, h: 130 }, { max: base * 0.044 * small, min: 28, rows: 2, color: hot, align })
  const down = Math.max(0, box.y + box.h - y) * (ending?.seat ?? 0.5)
  for (const t of texts) t.rows = t.rows.map((r) => ({ ...r, y: r.y + down }))
  const top = box.y + down
  const from = top + (art ? art + base * 0.05 : 0)
  return {
    texts, covers: [], boards: [],
    ...(barred ? { rule: { ...rule, y: rule.y + down } } : {}),
    shape: { at: { ...box, y: top, h: art }, text: { ...box, y: from, h: y + down - from } },
  }
}

function coverCard(p: Prepared, index: number, s: Extract<CardSpec, { kind: 'cover' }>): Closing {
  const pic = s.cover ? p.kit.covers[s.cover] : undefined
  if (!pic) return titleCard(p, index, { top: s.title && s.label, title: s.title || s.label, pen: '', note: '' })
  const { ink, hot } = inks(p, index)
  const box = area(p)
  const scale = titleScale(p)
  const label = box.h * 0.075
  const texts: Small[] = []
  const put = putter(p, texts)
  put(s.label, lookCss(p), { ...box, h: label }, { max: p.frame.w * 0.05 * Math.max(0.8, scale), min: 30, rows: 1, color: hot })
  const titled = { max: p.frame.w * 0.066 * scale, min: 36 }
  // A long title takes its rows from the cover.
  const r = fitRect(...size(pic), { ...box, y: box.y + label + 14, h: Math.min(box.h * 0.72, box.h - label - 40 - roomFor(p, box.w, s.title, titleFace(p), 44, { ...titled, max: 36 })) })
  const y = r.y + r.h + 26
  put(s.title, titleFace(p), { ...box, y, h: box.y + box.h - y }, { ...titled, rows: 2, color: ink })
  return { texts, covers: [{ pic, r }], boards: [] }
}

function shelfCard(p: Prepared, index: number, s: Extract<CardSpec, { kind: 'shelf' }>): Closing {
  const { ink, soft, hot } = inks(p, index)
  const box = area(p)
  const css = lookCss(p)
  const scale = titleScale(p)
  const small = Math.max(0.8, scale)
  const out: Closing = { texts: [], covers: [], boards: [] }
  // Boards take the color of the look, and whichever of its two inks reads best on it.
  const { bg } = p.look.id === 'cold' ? blockOf(p.pal, p.scene.settings.ground, index) : p.pal
  const fill = p.look.id === 'cold' ? blockOf(p.pal, p.scene.settings.ground, index).block : ((p.pal.board as string) ?? p.pal.accent)
  const on = [ink, bg, '#ffffff', '#111111'].reduce((a, b) => (contrast(a, fill) >= 4.5 || contrast(a, fill) >= contrast(b, fill) ? a : b))
  const put = putter(p, out.texts)
  let y = box.y + put(s.title, titleFace(p), { ...box, h: box.h * 0.2 }, { max: p.frame.w * 0.08 * scale, min: 40, rows: 2, color: ink }) + 6
  const penLook = { max: p.frame.w * 0.038 * small, min: 28 }
  if (s.pen) y += put(s.pen, css, { ...box, y, h: roomFor(p, box.w, s.pen, css, 48, penLook) }, { ...penLook, rows: 1, color: soft }) + 24
  const noteLook = { max: p.frame.w * 0.036 * small, min: 26 }
  const note = s.note ? 14 + roomFor(p, box.w, s.note, css, 66, noteLook) : 0
  const n = s.books.length
  const rows = n <= 2 ? [n] : n === 3 ? (p.frame.h > 1500 ? [2, 1] : [3]) : n === 4 ? [2, 2] : [[3, 2], [3, 3], [3, 2, 2], [3, 3, 2], [3, 3, 3]][n - 5]!
  const rowH = (box.y + box.h - note - y) / rows.length
  let at = 0
  rows.forEach((count, q) => {
    const w = Math.min(box.w / count, box.w * 0.56)
    const x0 = box.x + (box.w - w * count) / 2
    for (let k = 0; k < count; k++) {
      const b = s.books[at++]!
      const cell = { x: x0 + w * k + 12, y: y + rowH * q + 6, w: w - 24, h: rowH - 26 }
      const pic = b.cover ? p.kit.covers[b.cover] : undefined
      if (pic) { out.covers.push({ pic, r: fitRect(...size(pic), cell) }); continue }
      const r = fitRect(2, 3, cell)
      out.boards.push({ r, fill, ink: on })
      const inner = { x: r.x + r.w * (SPINE + 0.08), w: r.w * (0.84 - SPINE) }
      put(b.title, titleFace(p), { ...inner, y: r.y + r.h * 0.12, h: r.h * 0.6 }, { max: r.w * 0.19 * small, min: 28, rows: 5, color: on, from: 'middle', lead: 1.08 })
      put(String(at), css, { ...inner, y: r.y + r.h * 0.76, h: r.h * 0.12 }, { max: r.w * 0.1, min: 20, rows: 1, color: on })
    }
  })
  if (s.note) put(s.note, css, { ...box, y: box.y + box.h - note + 14, h: note - 14 }, { ...noteLook, rows: 1, color: hot })
  return out
}
