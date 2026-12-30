import { setTitle } from '../scene/layout.ts'
import type { Block, CardSpec, Frame, LookId, Rect, Run, Scene, Tok } from '../scene/types.ts'
import { faceWith, family, fontCss, LONG_DASH, type Ctx } from './fonts.ts'

/** What every look shares: helpers, the palette shape and the drawing contract. */

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas
export type Picture = ImageBitmap | HTMLCanvasElement | OffscreenCanvas
export interface Kit {
  canvas(w: number, h: number): AnyCanvas
  covers: Record<string, Picture>
}

export interface Palette {
  /** Every color words may sit on. Used to check contrast. */
  grounds: string[]
  bg: string
  ink: string
  accent: string
  soft: string
  [extra: string]: string | string[]
}

export interface PreparedCard {
  spec: CardSpec
  start: number
  dur: number
  block?: Block
  /** First word of each phrase, and when it arrives. */
  phrases: number[]
  arrives: number[]
}

export interface Prepared {
  scene: Scene
  frame: Frame
  look: LookDef
  pal: Palette
  cards: PreparedCard[]
  total: number
  box: Rect
  /** Where the title line or the credit begins, under the words. */
  low: number
  /** Rows of the title line under the words. 0 is no title line. */
  signed: number
  /** Measures text outside of drawing. */
  ruler: Ctx
  kit: Kit
  cache: Map<string, unknown>
}

export interface Draw {
  ctx: Ctx
  p: Prepared
  card: PreparedCard
  index: number
  /** Time since the piece began, and since this card began. */
  t: number
  ct: number
}

export interface LookDef {
  id: LookId
  name: string
  suits: string
  moves: string
  grounds: string[]
  face: { family: string; weight: number; italic: boolean; key?: { family: string; weight: number } }
  lineHeight: number
  align: 'left' | 'center'
  /** A part of the frame's largest size. */
  scale?: number
  /** A part of the least size of a speech in a conversation, for letters so wide that they look as large when smaller. */
  speech?: number
  /** How phrases arrive: time a word, least time between phrases, and by when the last one is in. */
  arrive: { word: number; gap: number; by: number }
  /** Where the words may go, if the look needs room for its shapes. `low` is where the small rows under them begin. */
  box?(frame: Frame, box: Rect, low: number): Rect
  /** `second` is another color of the same cover, when it has one. */
  palette(ground: number, accent: string | null, second?: string): Palette
  ground(d: Draw): void
  words(d: Draw): void
  /** Fades the closing card in. Cold Open cuts instead. */
  cut?: boolean
  /** The look's own shape on a closing card without a cover: the part of the height it needs above the title, the part of the width it needs under it, and where the whole sits, 0 top to 1 bottom. */
  ending?: { room: number; under?: number; seat?: number; draw(d: Draw, at: Rect, text: Rect): void }
  /** How long the shapes move at the start of a card. The words wait for them. */
  settle?: number
  /** The look stresses a few words by itself when the author has chosen none. */
  stresses?: boolean
  /** Whole rows arrive, never part of one. Centred rows would hang to one side, and a color would change mid-row. */
  byRow?: boolean
}

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3
export const easeInOut = (t: number) => { const x = clamp(t); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2 }
/** One small overshoot, then still. */
export const bounce = (t: number) => { const x = clamp(t); return 1 + 2.1 * (x - 1) ** 3 + 1.1 * (x - 1) ** 2 }

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function cached<T>(p: Prepared, key: string, make: () => T): T {
  if (!p.cache.has(key)) p.cache.set(key, make())
  return p.cache.get(key) as T
}

/** Draws once at a chosen scale, then reuses the picture. */
export function layer(p: Prepared, key: string, w: number, h: number, scale: number, paint: (g: Ctx) => void): AnyCanvas {
  return cached(p, key, () => {
    const c = p.kit.canvas(Math.max(1, Math.ceil(w * scale)), Math.max(1, Math.ceil(h * scale)))
    const g = c.getContext('2d') as Ctx
    g.scale(scale, scale)
    paint(g)
    return c
  })
}

export function drawRun(ctx: Ctx, r: Run, color: string, dx = 0, dy = 0): void {
  ctx.font = fontCss(r.font, r.size)
  ctx.fontKerning = 'normal'
  ctx.fillStyle = color
  const wide = LONG_DASH[r.font.family]
  if (wide && r.text.includes('—')) {
    let x = r.x + dx
    for (const part of r.text.split(/(—)/)) {
      if (!part) continue
      if (part === '—') {
        ctx.save()
        ctx.translate(x, r.y + dy)
        ctx.scale(wide, 1)
        ctx.fillText(part, 0, 0)
        ctx.restore()
      } else ctx.fillText(part, x, r.y + dy)
      x += ctx.measureText(part).width * (part === '—' ? wide : 1)
    }
  } else ctx.fillText(r.text, r.x + dx, r.y + dy)
  if (r.underline) ctx.fillRect(r.x + dx, r.y + dy + r.size * 0.11, r.w, Math.max(2, r.size * 0.045))
}

/** True for the words the author stressed, or the look did. */
export const stressed = (card: PreparedCard, r: Run): boolean => card.spec.kind === 'words' && !!card.spec.toks[r.tok]?.key

/** A straight line under a stressed word, on to the next one in its row. Color alone can make a word weaker, and not everybody sees it. */
export function underline(ctx: Ctx, card: PreparedCard, r: Run, dx = 0, dy = 0): void {
  if (!stressed(card, r)) return
  const runs = card.block!.runs
  const next = runs[runs.indexOf(r) + 1]
  // One pixel over the next one, so no gap shows where the picture is drawn smaller.
  const end = next && next.y === r.y && stressed(card, next) ? next.x + 1 : r.x + r.w
  ctx.fillRect(r.x + dx, r.y + dy + r.size * 0.09, end - r.x, r.size * 0.055)
}

/** A line drawn by hand under a stressed word, as far as `u`. */
export function scribble(ctx: Ctx, r: Run, color: string, dy: number, u: number): void {
  if (u <= 0) return
  const y = r.y + dy + r.size * 0.17
  const wave = r.size * 0.022
  ctx.strokeStyle = color
  ctx.lineWidth = r.size * 0.055
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let k = 0; k <= 24 * u; k++) ctx[k ? 'lineTo' : 'moveTo'](r.x + (r.w * k) / 24, y + Math.sin(k * 0.55 + r.tok) * wave - (k / 24) * wave)
  ctx.stroke()
}

export function phraseOf(card: PreparedCard, tok: number): number {
  let n = 0
  for (let k = 0; k < card.phrases.length; k++) if (card.phrases[k]! <= tok) n = k
  return n
}

/** Fine paper or film grain, the same every time. */
export function grain(ctx: Ctx, p: Prepared, strength: number, seed = 5): void {
  const tile = cached(p, `grain${seed}`, () => {
    const c = p.kit.canvas(220, 220)
    const g = c.getContext('2d') as Ctx
    const img = g.createImageData(220, 220)
    const r = rng(seed)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r() * 255
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    g.putImageData(img, 0, 0)
    return c
  })
  ctx.save()
  ctx.globalCompositeOperation = 'soft-light'
  ctx.globalAlpha = strength
  ctx.fillStyle = ctx.createPattern(tile as CanvasImageSource, 'repeat')!
  ctx.fillRect(0, 0, p.frame.w, p.frame.h)
  ctx.restore()
}

export function fitRect(w: number, h: number, box: Rect): Rect {
  const k = Math.min(box.w / w, box.h / h)
  return { x: box.x + (box.w - w * k) / 2, y: box.y + (box.h - h * k) / 2, w: w * k, h: h * k }
}

/** A short text with its place worked out, so shapes can keep clear of it before it is drawn. */
export interface Small { css: string; size: number; color: string; h: number; rows: { text: string; x: number; y: number; w: number }[] }

export interface SmallLook { max: number; min: number; /** One row stays one row from this size up. */ keep?: number; rows: number; color: string; align?: 'center' | 'left'; lead?: number; from?: 'top' | 'middle' | 'bottom' }

/** The lettering of a small text at a size. It has to know the text, in case the look lacks one of its letters. */
export type SmallFace = (size: number, text: string) => string

/** Places a title, a name or small print. A list of rows is kept as those rows. */
export function setSmall(ctx: Ctx, text: string | string[], face: SmallFace, box: Rect, o: SmallLook): Small {
  const lead = o.lead ?? 1.18
  const all = [text].flat().join(' ')
  const css = (size: number) => face(size, all)
  const width = (t: string, size: number) => { ctx.font = css(size); return ctx.measureText(t).width }
  if (!all.trim()) return { css: css(o.min), size: o.min, color: o.color, h: 0, rows: [] }
  const { size, rows } = setTitle(text, width, box, { ...o, lead })
  const h = rows.length * size * lead
  const top = o.from === 'bottom' ? box.y + box.h - h : o.from === 'middle' ? box.y + (box.h - h) / 2 : box.y
  return {
    css: css(size), size, color: o.color, h,
    rows: rows.map((t, n) => {
      const w = width(t, size)
      return { text: t, x: o.align === 'left' ? box.x : box.x + (box.w - w) / 2, y: top + size * lead * (n + 0.5) + size * 0.34, w }
    }),
  }
}

export function drawSmall(ctx: Ctx, s: Small): void {
  ctx.font = s.css
  ctx.fillStyle = s.color
  for (const r of s.rows) ctx.fillText(r.text, r.x, r.y)
}

export const smallRects = (s: Small): Rect[] => s.rows.map((r) => ({ x: r.x, y: r.y - s.size * 0.8, w: r.w, h: s.size * 1.06 }))

export function bounds(list: Rect[]): Rect {
  const x = Math.min(...list.map((r) => r.x))
  const y = Math.min(...list.map((r) => r.y))
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y }
}

/** How far a point is from the nearest of some boxes. 0 is inside one. */
export const gapTo = (list: Rect[], x: number, y: number): number => Math.min(Infinity, ...list.map((r) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))))

/** The look's lettering for a title or a name. */
export const lookCss = (p: Pick<Prepared, 'look'>, key = false): SmallFace => (size, text) => {
  const f = faceWith((key && p.look.face.key) || p.look.face, text)
  return `${f.weight} ${size}px "${family(f.family)}"`
}

export const allText = (toks: Tok[]) => toks.map((t) => t.text).join(' ')
