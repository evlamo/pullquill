import { setTitle } from '../scene/layout.ts'
import type { Rect } from '../scene/types.ts'
import { layClosing } from './closing.ts'
import { blockOf } from './cold.ts'
import { family } from './fonts.ts'
import { bounds, cached, lookCss, setSmall, smallRects, type PreparedCard, type Prepared, type Small } from './kit.ts'

/** Where every text of a card sits. The looks ask here before they put a shape anywhere. */

const CREDIT = 'Made with Pullquill'

const footSize = (h: number) => (h > 700 ? 38 : 30)
const FOOT_LEAD = 1.24

type Sheet = Pick<Prepared, 'scene' | 'look' | 'frame' | 'ruler'>

/**
 * The rows of a title line. The title and the pen name share one. Where that would make them tiny on a phone each
 * begins a row of its own, and one that is still too long takes as many as keep it readable. The words above give way.
 */
function footRows({ look, frame: { safe, h }, ruler }: Sheet, foot: string[]): string[] {
  const max = footSize(h)
  const all = foot.join(' ')
  const measure = (text: string, size: number) => { ruler.font = lookCss({ look })(size, all); return ruler.measureText(text).width }
  const set = (text: string) => setTitle(text, measure, { w: safe.w, h: Infinity }, { max, min: max / 1.2, rows: 1, lead: FOOT_LEAD }).rows
  const one = set(foot.join(', '))
  return one.length > 1 ? foot.flatMap(set) : one
}

/** How many rows the title line takes, the same on every card of a piece. */
export const signRows = (p: Sheet): number => Math.max(0, ...p.scene.cards.map((c) => (c.kind === 'words' && c.foot ? footRows(p, c.foot).length : 0)))

const creditSize = (h: number) => (h > 700 ? 28 : 20)

/**
 * Where the title line begins, or the credit when there is no title line. The credit keeps its place when it is
 * not drawn, so paying takes the credit away and moves nothing else: the author gets the picture they approved.
 */
export function lowEdge({ h, safe }: { h: number; safe: Rect }, signed: number): number {
  const end = safe.y + safe.h
  return signed ? end - footSize(h) * (1.5 + (signed - 1) * FOOT_LEAD) - (h > 700 ? 56 : 32) : end - creditSize(h) * 1.2
}

/** Porch Light sets these rows on a dark wall, under what may be a pale sky. */
const inkOf = (p: Prepared, index: number): string => (p.look.id === 'cold' ? blockOf(p.pal, p.scene.settings.ground, index).ink : ((p.pal.wallInk as string) ?? p.pal.ink))

/** The book and the pen name under the words. */
export const titleLine = (p: Prepared, index: number): Small | null => cached(p, `foot${index}`, () => {
  const { spec } = p.cards[index]!
  if (spec.kind !== 'words' || !spec.foot) return null
  const { safe, h } = p.frame
  const size = footSize(h)
  const y = lowEdge(p.frame, p.signed)
  const factor = p.look.id === 'signal' ? 0.84 : p.look.id === 'cold' ? 1.15 : 1
  return setSmall(p.ruler, footRows(p, spec.foot), lookCss(p), { x: safe.x, y, w: safe.w, h: size * (1.5 + (p.signed - 1) * FOOT_LEAD) }, { max: size * factor, min: size / 1.2, rows: p.signed, color: inkOf(p, index), from: 'middle', lead: FOOT_LEAD })
})

/** The small credit, or the place kept for it. The author decides in Settings whether it is drawn. */
export const creditLine = (p: Prepared, index: number): Small => cached(p, `credit${index}`, () => {
  const { safe, w, h } = p.frame
  const size = creditSize(h)
  return setSmall(p.ruler, CREDIT, (s) => `600 ${s}px "${family('bricolage-grotesque')}"`, { x: 0, y: safe.y + safe.h - size * 1.4, w, h: size * 1.32 }, { max: size, min: size, rows: 1, color: inkOf(p, index), lead: 1.32 })
})

/** One box around the words of a card. */
export const wordsRect = (card: PreparedCard): Rect[] => (card.block?.runs.length ? [bounds(card.block.runs.map((r) => ({ x: r.x, y: r.y - r.size * 0.8, w: r.w, h: r.size * 1.06 })))] : [])

/** Every text on one card. The last is the credit, or the place kept for it. */
export const textRects = (p: Prepared, index: number): Rect[] => cached(p, `rects${index}`, () => {
  const card = p.cards[index]!
  const { texts, rule } = card.block ? { texts: [], rule: undefined } : layClosing(p, index)
  const small = [titleLine(p, index), ...texts, creditLine(p, index)]
  return [...wordsRect(card), ...(rule ? [rule] : []), ...small.flatMap((t) => (t ? smallRects(t) : []))]
})

/** Every text in the whole piece, for shapes that stay where they are from card to card. */
export const allRects = (p: Prepared): Rect[] => cached(p, 'rects', () => p.cards.flatMap((_, n) => textRects(p, n)))
