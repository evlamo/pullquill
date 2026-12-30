import { drawClosing } from '../looks/closing.ts'
import { canvasMeasure, faceWith, LOOK_FONTS, type Ctx } from '../looks/fonts.ts'
import { LOOKS } from '../looks/index.ts'
import { drawSmall, type Kit, type LookDef, type Prepared, type PreparedCard } from '../looks/kit.ts'
import { creditLine, lowEdge, signRows, titleLine } from '../looks/texts.ts'
import { receipt, setCards, type Setting } from '../scene/layout.ts'
import { FRAMES, type Block, type CardSpec, type FontUse, type Measure, type Place, type Rect, type Scene, type Tok } from '../scene/types.ts'
import { countToks, phrases, specMs } from '../scene/words.ts'

/**
 * The one place a piece is turned into a picture. The preview, the video, the slides and the small
 * frames in the set all call these two functions, so what the author sees is what they get.
 */

const LETTERING = [0.76, 0.95, 1.12] as const
/** Kept free under the box of the words, so that no letter with a tail and no line under it comes near the title. The last row itself may reach a few pixels out. */
const UNDER = 50
const ANCHOR: Record<Place, number> = { upper: 0, middle: 0.5, lower: 1 }
/** The least size of what somebody says in a conversation: 90 px with the usual lettering. Each card there holds few words, and they would sit small on an empty picture. */
const SPEECH = 96

/** Literata is always there, for a word with a letter the look lacks. */
export const fontsFor = (s: Scene): string[] => [...LOOK_FONTS[s.look], 'bricolage-grotesque', 'literata']

/** The words of a piece that are set in Literata because the look has no letter for them. */
export function borrowed(s: Scene): string[] {
  const { face } = LOOKS[s.look]
  const words = s.cards.flatMap((c) => (c.kind === 'words' ? [...c.toks.map((t) => t.text), ...(c.foot ?? [])] : c.kind === 'shelf' ? [c.title, c.pen, c.note, ...c.books.map((b) => b.title)] : c.kind === 'end' ? [c.title, c.pen, c.note, c.number ?? ''] : [c.title, c.label]))
  return [...new Set(words.flatMap((t) => t.split(' ')).filter((t) => t && faceWith(face, t) !== face).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || t))]
}

export function prepare(scene: Scene, kit: Kit, ctx: Ctx, measure: Measure = canvasMeasure(ctx)): Prepared {
  const look = LOOKS[scene.look]
  const frame = FRAMES[scene.size]
  const pal = look.palette(scene.settings.ground, scene.accent, scene.second)
  const signed = signRows({ scene, look, frame, ruler: ctx })
  const low = lowEdge(frame, signed)
  let box: Rect = { ...frame.safe, h: Math.min(frame.safe.h, low - UNDER - frame.safe.y) }
  if (look.box) box = look.box(frame, box, low)
  const anchor = ANCHOR[scene.settings.place]
  const align = (c: Extract<CardSpec, { kind: 'words' }>): Setting['align'] => c.side ?? look.align
  const settingFor = (c: Extract<CardSpec, { kind: 'words' }>): Setting => ({
    font: (tok, italic) => faceFor(look, tok, italic),
    hasItalic: (tok) => faceFor(look, tok, true).italic,
    keyRows: look.stresses,
    min: frame.min * (look.scale && look.scale < 1 ? 0.86 : 1),
    floor: c.side ? SPEECH * (look.speech ?? 1) : undefined,
    max: frame.max * (look.scale ?? 1),
    lineHeight: Math.max(look.lineHeight + (countToks(c.toks) > 30 ? 0.07 : 0), c.toks.some((t) => faceFor(look, t, false).family === 'literata') ? 1.16 : 0),
    align: align(c),
    anchor,
    within: scene.settings.varied ? frame.h : undefined,
    measure,
  })
  // A speaker's side takes most of the width, so the two sides are easy to tell apart.
  const boxFor = (c: Extract<CardSpec, { kind: 'words' }>): Rect => {
    if (!c.side) return box
    const w = box.w * 0.92
    return { ...box, w, x: c.side === 'left' ? box.x : box.x + box.w - w }
  }

  const words = scene.cards.filter((c) => c.kind === 'words')
  const set = setCards(words.map((c) => ({ toks: c.toks, box: boxFor(c), set: settingFor(c), turn: !!c.side })), LETTERING[scene.settings.lettering])
  const blocks = new Map<CardSpec, Block>(words.map((c, n) => [c, set[n]!]))

  let at = 0
  const cards: PreparedCard[] = scene.cards.map((spec) => {
    const start = at
    const dur = specMs(spec, scene.settings.pace)
    at += dur
    if (spec.kind !== 'words') return { spec, start, dur, phrases: [], arrives: [] }
    const block = blocks.get(spec)!
    const groups = look.byRow ? toRows(phrases(spec.toks), block.rows.map((r) => r.first)) : phrases(spec.toks)
    return { spec, start, dur, block, ...arrivals(groups, look.arrive, dur) }
  })
  return { scene, frame, look, pal, cards, total: at, box, low, signed, ruler: ctx, kit, cache: new Map() }
}

function faceFor({ face }: LookDef, tok: Tok, italic: boolean): FontUse {
  const own = (tok.key && face.key) || face
  const f = faceWith(own, tok.text)
  // Literata has italics for every letter it lends.
  return { family: f.family, weight: f.weight, italic: italic && (f.family === 'literata' || (own === face && face.italic)) }
}

/** Moves the start of each phrase to a start of a row nearby. Better a little late than to cut the phrase before short. */
function toRows(groups: number[], rows: number[]): number[] {
  const far = (row: number, g: number) => (row >= g ? row - g : (g - row) * 2)
  const near = groups.map((g) => rows.reduce((a, b) => (far(b, g) < far(a, g) ? b : a)))
  return [...new Set([0, ...near])].sort((a, b) => a - b)
}

function arrivals(groups: number[], a: { word: number; gap: number; by: number }, dur: number): { phrases: number[]; arrives: number[] } {
  if (!a.by) return { phrases: [0], arrives: [0] }
  let g = groups
  // Too many phrases for the time: join them rather than hurry.
  const most = Math.max(1, 1 + Math.floor((dur * a.by) / a.gap))
  if (g.length > most) g = Array.from({ length: most }, (_, k) => groups[Math.floor((k * groups.length) / most)]!)
  const raw: number[] = [0]
  for (let k = 1; k < g.length; k++) raw.push(raw[k - 1]! + Math.max(a.gap, (g[k]! - g[k - 1]!) * a.word))
  const last = raw.at(-1)!
  const squeeze = last > dur * a.by ? (dur * a.by) / last : 1
  return { phrases: g, arrives: raw.map((v, k) => Math.max(k * a.gap, v * squeeze)) }
}

export function cardAt(p: Prepared, t: number): number {
  let n = 0
  for (let k = 0; k < p.cards.length; k++) if (p.cards[k]!.start <= t) n = k
  return n
}

/** Draws one moment. Uses only what it is given: no clock and no chance, so the same time always looks the same. */
export function drawFrame(ctx: Ctx, p: Prepared, timeMs: number): void {
  const t = Math.max(0, Math.min(timeMs, p.total - 1))
  const index = cardAt(p, t)
  const card = p.cards[index]!
  const d = { ctx, p, card, index, t, ct: t - card.start }
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  p.look.ground(d)
  if (card.block) p.look.words(d)
  else drawClosing(d)
  // The title line and the credit come last. The looks keep their shapes clear of them.
  const title = titleLine(p, index)
  if (title) drawSmall(ctx, title)
  ctx.globalAlpha = 0.8
  if (p.scene.credit) drawSmall(ctx, creditLine(p, index))
  ctx.restore()
}

/** A slide or graphic: the same drawing, at a moment when every word has arrived. */
export function drawStill(ctx: Ctx, p: Prepared, index: number): void {
  const card = p.cards[index]!
  drawFrame(ctx, p, card.start + card.dur * 0.9)
}

/** The words the layout placed for one line, or for everything when no line is named. */
export function placedWords(p: Prepared, lineId?: string): string {
  return receipt(p.cards.flatMap((c) => (c.block && c.spec.kind === 'words' && (lineId === undefined || c.spec.lineId === lineId) ? [{ runs: c.block.runs, toks: c.spec.toks }] : [])))
}
