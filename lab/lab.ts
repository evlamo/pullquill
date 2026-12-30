/** Contact sheets of every look. A private page for the builder and tests, never part of the built app. */
import { BlobSource, BufferTarget, CanvasSink, Conversion, Input, MP4, Mp4OutputFormat, Output, WEBM } from 'mediabunny'
import { fillSet, mixSet } from '../src/kit/fill.ts'
import { expected } from '../src/kit/jobs.ts'
import { inspectVideo } from '../src/render/encode.ts'
import { makePiece } from '../src/render/make.ts'
import { SWEEP_BY } from '../src/looks/marked.ts'
import { bounds, drawSmall, easeInOut, phraseOf, smallRects } from '../src/looks/kit.ts'
import { contrast, rgbToHex } from '../src/looks/color.ts'
import { loadFonts } from '../src/looks/fonts.ts'
import { LOOK_LIST } from '../src/looks/index.ts'
import { drawFrame, drawStill, placedWords, prepare } from '../src/render/draw.ts'
import { makeSample, SAMPLE_HEIGHTS, SAMPLE_JANE } from '../src/samples/index.ts'
import { drawSampleCover } from '../src/samples/covers.ts'
import { layClosing } from '../src/looks/closing.ts'
import { creditLine, textRects, titleLine } from '../src/looks/texts.ts'
import { cutRows, looseRows, mixedRows, rowFlaws, thinRows, trippedRows, unevenRows } from '../src/scene/layout.ts'
import { compose, lineToks } from '../src/scene/compose.ts'
import { FRAMES, type Block, type LookId, type SizeId, type Tok } from '../src/scene/types.ts'
import type { Line, Piece } from '../src/store/model.ts'
import { indexBook } from '../src/text/book.ts'

const sample = makeSample()
const books = Object.fromEntries(Object.entries(sample.texts).map(([k, t]) => [k, indexBook(t)]))
const covers: Record<string, ImageBitmap> = {}
const kit = { canvas: (w: number, h: number) => new OffscreenCanvas(w, h), covers }

const jane = books[SAMPLE_JANE]!
const TEXTS: Record<string, string> = {
  w1: 'Stay.',
  w4: '“Then I must go',
  w26: '“I am no bird; and no net ensnares me; I am a free human being with an independent will, which I now exert to leave you.”',
  w70: 'I grieve to leave Thornfield: I love Thornfield:—I love it, because I have lived in it a full and delightful life,—momentarily at least. I have not been trampled on. I have not been petrified. I have not been buried with inferior minds, and excluded from every glimpse of communion with what is bright and energetic and high. I have talked, face to face, with what I reverence,',
  hard: 'Incomprehensibilities, Llanfairpwllgwyngyll and counter-revolutionary déjà vu.',
}

export const LONG = { title: 'The Unlikely Courtship of Miss Penhaligon', pen: 'Marguerite Featherstonehaugh' }

function line(key: string): Line {
  const words = TEXTS[key]!
  const start = jane.text.indexOf(words)
  return { id: `lab-${key}`, bookId: SAMPLE_JANE, source: start < 0 ? 'own' : 'book', start: Math.max(0, start), end: Math.max(0, start) + words.length, words, quotes: 'auto', createdAt: 1 }
}

export interface Ask {
  look: LookId
  text: string
  format?: Piece['format']
  size?: SizeId
  accent?: string | null
  ground?: number
  credit?: boolean
  noCover?: boolean
  lettering?: 0 | 1 | 2
  kind?: Piece['kind']
  place?: 'upper' | 'middle' | 'lower'
  webm?: boolean
  /** The other book of the sample series. */
  second?: boolean
  /** Card breaks, as word positions. */
  breaks?: number[]
  /** A title of 40 letters and a long pen name. */
  long?: boolean
  title?: string
  /** Names of any length, for every book and the series. */
  names?: { title: string; pen: string; note?: string; where?: string; series?: string }
  /** Books that were never given a title, or not even a pen name. */
  untitled?: 'titleless' | 'nameless'
  /** Stressed words, as word positions. */
  stress?: number[]
  /** Any words at all, as the author's own line. */
  say?: string
  /** The same for a conversation, one for each turn. */
  turns?: readonly string[]
  /** What "Vary the posts" gives this post: words lower or higher than the look has them. */
  vary?: 0 | 1 | 2
  /** The same, but chosen by the author. */
  placed?: true
  /** Another color of the cover. */
  other?: string
}

function build(a: Ask, bookId: string = SAMPLE_JANE) {
  const doc = structuredClone(sample.doc)
  const s = doc.series['sample-series']!
  s.look = a.look
  s.settings = { lettering: a.lettering ?? 1, pace: 1, place: a.place ?? 'middle', ground: a.ground ?? 0 }
  const b = doc.books[SAMPLE_JANE]!
  if (a.accent !== undefined) { b.accent = a.accent; b.coverColors = a.other ? [a.other] : [] }
  if (a.noCover) for (const x of Object.values(doc.books)) x.cover = undefined
  if (a.long) for (const x of Object.values(doc.books)) Object.assign(x, LONG)
  if (a.title) b.title = a.title
  if (a.names) {
    const { series, ...names } = a.names
    for (const x of Object.values(doc.books)) Object.assign(x, names)
    if (series) s.name = series
  }
  if (a.untitled) for (const x of Object.values(doc.books)) Object.assign(x, { title: '', ...(a.untitled === 'nameless' ? { pen: '' } : {}) })
  if (a.say) TEXTS.own = a.say
  const l = a.text.startsWith('sample-') ? doc.lines[a.text]! : line(a.text in TEXTS ? a.text : 'w4')
  if (a.stress) l.stress = a.stress
  doc.lines[l.id] = l
  let lineIds = [l.id]
  if (a.turns) {
    lineIds = a.turns.map((_, n) => `said-${n}`)
    lineIds.forEach((id, n) => { doc.lines[id] = { ...l, id, source: 'own', start: 0, end: 0, words: a.turns![n]! } })
  } else if (a.kind === 'scene') {
    const at = jane.text.indexOf('“My bride! What bride?')
    lineIds = [0, 1, 2].map((n) => {
      const p = jane.starts.indexOf(at) + n
      const id = `turn-${n}`
      doc.lines[id] = { ...l, id, source: 'book', start: jane.starts[p]!, end: jane.starts[p]! + jane.paras[p]!.t.length, words: jane.paras[p]!.t }
      return id
    })
  }
  if (a.kind === 'seriesLines') lineIds = ['sample-j1', 'sample-h1']
  const piece: Piece = { id: 'lab', bookId, kind: a.kind ?? 'line', format: a.format ?? 'video', size: a.size ?? 'story', lineIds, breaks: a.breaks ? { [l.id]: a.breaks } : {}, seed: 77, ...(a.vary ? { mix: { ground: 0, place: a.vary, ...(a.placed ? { placed: true } : {}) } } : {}), hook: 'She came to teach. She stayed to burn it down.', tropes: ['Grumpy master', 'Forced proximity', 'A secret in the attic', 'Slow burn'] }
  const scene = compose(piece, { doc, book: (id) => books[id] ?? null, credit: a.credit ?? false })
  const c = new OffscreenCanvas(8, 8)
  return { scene, p: prepare(scene, kit, c.getContext('2d')!), line: l, words: expected(piece, doc, (id) => books[id] ?? null) }
}

/** The sharpest step in a picture, once its fine grain is averaged away. A soft glow gives 1 or 2, a line or a corner far more. */
function edgeIn(d: ImageData): number {
  const cell = 6
  const [cols, rows] = [Math.floor(d.width / cell), Math.floor(d.height / cell)]
  const at = Array.from({ length: cols * rows }, (_, n) => {
    const sum = [0, 0, 0]
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = ((Math.floor(n / cols) * cell + y) * d.width + (n % cols) * cell + x) * 4
      for (const q of [0, 1, 2]) sum[q]! += d.data[i + q]!
    }
    return sum.map((v) => v / cell ** 2)
  })
  let most = 0
  at.forEach((c, n) => {
    for (const next of [(n + 1) % cols ? at[n + 1] : undefined, at[n + cols]]) if (next) most = Math.max(most, ...c.map((v, q) => Math.abs(v - next[q]!)))
  })
  return most
}

/** Rows that begin with the last word or two before a pause, though the row above had room for them. */
const trailing = (toks: Tok[], { rows, runs, box, size }: Block): number => rows.filter((r, n) => {
  const above = rows[n - 1]
  const end = toks.findIndex((t, k) => k >= r.first && /[,.;:!?—][”’]?$/.test(t.text))
  if (!above || end < 0 || end >= r.last || end > r.first + 1 || /[,.;:!?—][”’]?$/.test(toks[above.last]!.text)) return false
  const last = runs.findLast((x) => x.tok === end)!
  return above.w + last.x + last.w - r.x + size * 0.3 < box.w
}).length

const b64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(t) }

/** The drawing is compared with the book's own words, as in the app. `spoil` changes those words first, as a fault in the drawing would. */
async function made(a: Ask, spoil = (t: string) => t) {
  const { scene, p, words } = build(a)
  const files = await makePiece(scene, { covers, expect: words.map((w) => ({ ...w, text: spoil(w.text) })), video: a.webm ? 'webm' : 'mp4', progress: () => undefined, signal: new AbortController().signal })
  return { files, p }
}

/** When the marker reaches a word, as a part of its sweep. The same curve as looks/marked.ts. */
function sweptAt(toks: { text: string }[], n: number): number {
  const len = (list: { text: string }[]) => list.reduce((sum, t) => sum + t.text.length + 1, 0)
  const want = len(toks.slice(0, n)) / len(toks)
  let x = 0
  while (x < 1 && easeInOut(x) * 0.5 + x * 0.5 < want) x += 0.005
  return x
}

/** The front page needs a light copy of the same film. */
async function smaller(b: Blob): Promise<Blob> {
  const input = new Input({ source: new BlobSource(b), formats: [MP4] })
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const c = await Conversion.init({ input, output, video: { width: 720, height: 1280, fit: 'fill', codec: 'avc', bitrate: 1_400_000, forceTranscode: true } })
  await c.execute()
  return new Blob([target.buffer!], { type: 'video/mp4' })
}

const api = {
  /** A finished file, made by the same code the app uses. */
  async film(a: Ask, small = false) {
    const started = performance.now()
    const { files, p } = await made(a)
    const words = p.cards.flatMap((c) => (c.spec.kind === 'words' ? c.spec.toks.map((t, n) => ({ text: t.text, joined: !t.space && n > 0, at: Math.round(c.start + (a.look === 'marked' ? sweptAt(c.spec.kind === 'words' ? c.spec.toks : [], n) * c.dur * SWEEP_BY : (c.arrives[phraseOf(c, n)] ?? 0))) })) : []))
    const seen = a.format === 'video' || !a.format ? await inspectVideo(files[0]!.blob) : null
    const ms = performance.now() - started
    return { data: await b64(small ? await smaller(files[0]!.blob) : files[0]!.blob), type: files[0]!.blob.type, ms, total: p.total, words, seen }
  },
  /** Asks for a file of a line whose book differs from the drawing by one letter. Says how many files came out, and why not. */
  async wrongLetter(a: Ask) {
    try {
      return { files: (await made(a, (t) => t.replace(/\p{L}(?=\P{L}*$)/u, (c) => (c === 'x' ? 'y' : 'x')))).files.length, says: '' }
    } catch (e) {
      return { files: 0, says: (e as Error).message }
    }
  },
  /** Makes a carousel of six and says how many files came out. */
  async slides() {
    return (await made({ look: 'porch', text: 'w70', format: 'carousel', size: 'feed', breaks: [14, 28, 42, 56] })).files.length
  },
  /** One finished picture, as a small JPG for the front page. */
  async snap(a: Ask, card: number, width: number, bookId?: string) {
    const { p } = build(a, bookId)
    const k = width / p.frame.w
    const c = new OffscreenCanvas(width, Math.round(p.frame.h * k))
    const g = c.getContext('2d')!
    g.scale(k, k)
    drawStill(g, p, Math.min(card < 0 ? p.cards.length + card : card, p.cards.length - 1))
    return b64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }))
  },
  /** The set that "Fill my set" makes from these lines of the sample, as the pictures a reader would see first. */
  async set(look: LookId, words: string[], height: number) {
    const doc = structuredClone(sample.doc)
    doc.series['sample-series']!.look = look
    const rec = doc.books[SAMPLE_JANE]!
    rec.pieceIds = []
    const lines = words.map((w, n): Line => {
      const start = jane.text.indexOf(w)
      if (start < 0) throw new Error(`not in the sample: ${w}`)
      return { id: `set-${n}`, bookId: SAMPLE_JANE, source: 'book', start, end: start + w.length, words: w, quotes: 'auto', createdAt: n }
    })
    for (const l of lines) doc.lines[l.id] = l
    const pieces = fillSet(doc, rec, lines, jane)
    const mix = mixSet(pieces)
    const out: { format: string; w: number; data: string }[] = []
    for (const piece of pieces) {
      const p = prepare(compose({ ...piece, mix: mix[piece.id] }, { doc, book: (id) => books[id] ?? null, credit: false }), kit, new OffscreenCanvas(8, 8).getContext('2d')!)
      const c = new OffscreenCanvas(Math.round((p.frame.w * height) / p.frame.h), height)
      const g = c.getContext('2d')!
      g.scale(height / p.frame.h, height / p.frame.h)
      drawStill(g, p, 0)
      out.push({ format: piece.format, w: c.width, data: await b64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 })) })
    }
    return out
  },
  /** Opens a finished video again and measures how far five frames are from what the preview draws. */
  async compare(a: Ask) {
    const { files, p } = await made({ ...a, credit: true })
    p.scene.credit = true
    const input = new Input({ source: new BlobSource(files[0]!.blob), formats: [MP4, WEBM] })
    const track = (await input.getPrimaryVideoTrack())!
    const sink = new CanvasSink(track, { width: 270, height: 480, fit: 'fill' })
    const out: number[] = []
    for (const part of [0, 0.23, 0.5, 0.77, 0.98]) {
      const n = Math.min(Math.floor((part * p.total) / 1000 * 30), Math.ceil(p.total / 1000 * 30) - 1)
      const got = (await sink.getCanvas(n / 30 + 0.001))!
      const full = new OffscreenCanvas(p.frame.w, p.frame.h)
      drawFrame(full.getContext('2d')!, p, (n * 1000) / 30)
      const c = new OffscreenCanvas(270, 480)
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.imageSmoothingQuality = 'high'
      g.drawImage(full, 0, 0, 270, 480)
      const x = g.getImageData(0, 0, 270, 480).data
      g.drawImage(got.canvas as CanvasImageSource, 0, 0, 270, 480)
      const y = g.getImageData(0, 0, 270, 480).data
      let sum = 0
      for (let i = 0; i < x.length; i += 4) sum += Math.abs(x[i]! - y[i]!) + Math.abs(x[i + 1]! - y[i + 1]!) + Math.abs(x[i + 2]! - y[i + 2]!)
      out.push(sum / (x.length / 4) / 3)
    }
    input.dispose()
    return out
  },
  looks: LOOK_LIST.map((l) => l.id),
  safe: (size: SizeId) => FRAMES[size].safe,
  async ready() {
    await loadFonts(LOOK_LIST.flatMap((l) => [l.face.family, l.face.key?.family ?? l.face.family]).concat('bricolage-grotesque', 'literata'))
    for (const c of sample.covers) covers[c.key] = await createImageBitmap(await drawSampleCover(c.which))
  },
  /** One row for each ask, one frame for each moment. */
  sheet(asks: Ask[], moments: number[], width = 240, stills = false, grounds?: number[]) {
    document.body.replaceChildren()
    for (const a of asks) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;gap:6px;padding:3px'
      for (const ask of grounds ? grounds.map((ground) => ({ ...a, ground })) : [a]) {
        const { p } = ask.second ? build(ask, SAMPLE_HEIGHTS) : build(ask)
        const f = p.frame
        const k = width / f.w
        const times = stills ? p.cards.map((_, n) => n) : moments.map((m) => m * (p.total - 1))
        for (const t of times) {
          const c = document.createElement('canvas')
          c.width = width * 1.5
          c.height = Math.round(f.h * k * 1.5)
          c.style.cssText = `width:${width}px;height:${Math.round(f.h * k)}px`
          const g = c.getContext('2d')!
          g.scale(k * 1.5, k * 1.5)
          if (stills) drawStill(g, p, t)
          else drawFrame(g, p, t)
          row.append(c)
        }
      }
      document.body.append(row)
    }
  },
  /** Everything a test needs to know about one layout. */
  inspect(a: Ask) {
    const { p, scene } = build(a)
    const f = FRAMES[scene.size]
    const out: { size: number; left: number; right: number; top: number; bottom: number }[] = []
    for (const c of p.cards) {
      if (!c.block) continue
      out.push({
        size: c.block.size,
        left: Math.min(...c.block.runs.map((r) => r.x)),
        right: Math.max(...c.block.runs.map((r) => r.x + r.w)),
        top: Math.min(...c.block.runs.map((r) => r.y - r.size * 0.78)),
        bottom: Math.max(...c.block.runs.map((r) => r.y + r.size * 0.22)),
      })
    }
    return { frame: f, cards: out, words: placedWords(p), total: p.total, grounds: p.pal.grounds, ink: p.pal.ink, count: p.cards.length }
  },
  /**
   * Looks for shapes under any text of a piece. The picture is drawn with no letters at all, then every
   * place where letters would go is searched for an edge. Also says how far the finished text is from
   * letters set last on that clean ground: above 0, something was painted over them.
   */
  touched(a: Ask): { edge: number; over: number; where: string; overAt: string } {
    // The line under stressed words belongs to them and is no shape in their way, so shapes are looked for without it.
    if (!a.stress && a.look === 'cold') return { ...api.touched({ ...a, stress: [] }), ...(({ over, overAt }) => ({ over, overAt }))(api.touched({ ...a, stress: lineToks(line(a.text), jane, a.look).flatMap((t, k) => (t.key ? [k] : [])) })) }
    const { p } = build(a)
    const out = { edge: 0, over: 0, where: '', overAt: '' }
    const { w, h } = p.frame
    const pen = () => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
    const [clean, full] = [pen(), pen()]
    for (const [n, card] of p.cards.entries()) for (const moment of p.scene.format === 'video' ? [0.4, 0.7, 0.95] : [0.9]) {
      const t = card.start + card.dur * moment
      drawFrame(full, p, t)
      const calls: (() => void)[] = []
      const g = Object.assign(clean, { fillText: (text: string, x: number, y: number) => {
        const [m, font, kerning, color, alpha] = [clean.getTransform(), clean.font, clean.fontKerning, clean.fillStyle, clean.globalAlpha]
        calls.push(() => { clean.setTransform(m); clean.font = font; clean.fontKerning = kerning; clean.fillStyle = color; clean.globalAlpha = alpha; clean.fillText(text, x, y) })
      } })
      drawFrame(g, p, t)
      delete (clean as Partial<typeof clean>).fillText
      // Row by row for the words. The marker behind them is what Marked Page is, and Far Signal's own cursor moves along the rows until all have come.
      const b = card.block
      const rows = b && a.look !== 'marked' && (a.look !== 'signal' || moment >= 0.9) ? b.rows.map((r) => ({ x: r.x, y: r.y + b.lineHeight / 2 - b.size * 0.46, w: r.w, h: b.size * 1.06 })) : []
      const rects = [...rows, ...textRects(p, n).slice(b ? 1 : 0)]
      const under = rects.map((r) => clean.getImageData(r.x, r.y, r.w, r.h))
      clean.save()
      for (const call of calls) call()
      clean.restore()
      rects.forEach((r, k) => {
        const name = `card ${n} at ${moment}, text ${k}`
        const [x, y] = [clean.getImageData(r.x, r.y, r.w, r.h).data, full.getImageData(r.x, r.y, r.w, r.h).data]
        // The short bar on a card without a cover is a text here, and it is no letter.
        if (r.h < 8) return
        for (let i = 0; i < x.length; i++) if (Math.abs(x[i]! - y[i]!) > out.over) { out.over = Math.abs(x[i]! - y[i]!); out.overAt = name }
        const e = edgeIn(under[k]!)
        if (e > out.edge) { out.edge = e; out.where = name }
      })
    }
    return out
  },
  /** Every word as it was painted, with its color, its face, its contrast with what is behind it, and whether a line runs under all of it. Beside that, whether Pieces shows it as stressed. */
  painted(a: Ask): { text: string; color: string; face: string; contrast: number; lined: boolean; marked: boolean }[][] {
    const { p, line: l } = build(a)
    const said = lineToks(l, jane, a.look)
    let from = 0
    return p.cards.filter((c) => c.block && c.spec.kind === 'words').map((card) => {
      const seen: { text: string; x: number; y: number; color: string }[] = []
      const g = new OffscreenCanvas(p.frame.w, p.frame.h).getContext('2d')!
      Object.assign(g, { fillText: (text: string, x: number, y: number) => seen.push({ text, x, y, color: String(g.fillStyle) }) })
      drawFrame(g, p, card.start + card.dur * 0.95)
      const toks = (card.spec as { toks: Tok[] }).toks
      const mine = said.slice(from, (from += toks.length))
      // The same card twice without its letters: once with only the lines under them, once with nothing.
      const runs = card.block!.runs
      const bare = () => { const c = new OffscreenCanvas(p.frame.w, p.frame.h).getContext('2d', { willReadFrequently: true })!; drawFrame(c, p, card.start + card.dur * 0.95); return c }
      card.block!.runs = runs.map((r) => ({ ...r, text: '', underline: false }))
      const lines = bare()
      const keys = toks.map((t) => t.key)
      for (const t of toks) t.key = false
      const empty = bare()
      toks.forEach((t, k) => { t.key = keys[k]! })
      card.block!.runs = runs
      return runs.map((r) => {
        const color = seen.find((s) => s.text === r.text && Math.abs(s.x - r.x) < 1 && Math.abs(s.y - r.y) < 1)?.color ?? 'none'
        const strip = (c: typeof lines) => c.getImageData(r.x, r.y + r.size * 0.05, r.w, r.size * 0.2)
        const [x, y] = [strip(lines), strip(empty)]
        let under = 0
        for (let col = 0; col < x.width; col++) for (let row = 0; row < x.height; row++) {
          const i = (row * x.width + col) * 4
          if (Math.abs(x.data[i]! - y.data[i]!) + Math.abs(x.data[i + 1]! - y.data[i + 1]!) + Math.abs(x.data[i + 2]! - y.data[i + 2]!) > 90) { under++; break }
        }
        const [red, green, blue] = empty.getImageData(r.x + r.w / 2, r.y - r.size * 0.3, 1, 1).data
        return { text: r.text, color, face: r.font.family, contrast: color === 'none' ? 0 : contrast(color, rgbToHex([red!, green!, blue!])), lined: under > x.width * 0.9, marked: !!mine[r.tok]!.key }
      })
    })
  },
  /** How long a video stands still, compared ten times a second. A frame is still when fewer than 26 of its pixels at half size have clearly changed. */
  frozen(a: Ask): { share: number; longest: number; at: number } {
    const { p } = build(a)
    const g = new OffscreenCanvas(540, 960).getContext('2d', { willReadFrequently: true })!
    g.scale(540 / p.frame.w, 960 / p.frame.h)
    let last: Uint8ClampedArray | null = null
    const out = { share: 0, longest: 0, at: 0 }
    let [n, still, run] = [0, 0, 0]
    for (let t = 50; t < p.total - 50; t += 100) {
      drawFrame(g, p, t)
      const d = g.getImageData(0, 0, 540, 960).data
      if (last) {
        let moved = 0
        for (let i = 0; i < d.length && moved < 26; i += 4) if (Math.abs(d[i]! - last[i]!) + Math.abs(d[i + 1]! - last[i + 1]!) + Math.abs(d[i + 2]! - last[i + 2]!) > 12) moved++
        n++
        if (moved < 26) { still++; run++; if (run * 100 > out.longest) { out.longest = run * 100; out.at = t } } else run = 0
      }
      last = d
    }
    out.share = still / n
    return out
  },
  /** How each card breaks into rows, how many of those are bad, and how the titles break. */
  rows(a: Ask) {
    const { p } = build(a)
    return p.cards.map((c, n) => ({
      rows: c.block && c.spec.kind === 'words' ? c.block.rows.map((r) => (c.spec as { toks: Tok[] }).toks.slice(r.first, r.last + 1).map((t, k) => (t.space && k ? ' ' : '') + t.text).join('')) : [],
      flaws: c.block && c.spec.kind === 'words' ? rowFlaws(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      uneven: c.block && c.spec.kind === 'words' ? unevenRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      loose: c.block && c.spec.kind === 'words' ? looseRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      tripped: c.block && c.spec.kind === 'words' ? trippedRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      trailing: c.block && c.spec.kind === 'words' ? trailing(c.spec.toks, c.block) : 0,
      cut: c.block && c.spec.kind === 'words' ? cutRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      mixed: c.block && c.spec.kind === 'words' ? mixedRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1])) : 0,
      thin: c.block && c.spec.kind === 'words' ? thinRows(c.spec.toks, c.block.rows.map((r) => [r.first, r.last + 1, r.w]), c.block.box.w) : 0,
      size: c.block?.size ?? 0,
      small: c.block ? [] : layClosing(p, n).texts.map((t) => t.rows.map((r) => r.text)),
      covers: c.block ? [] : layClosing(p, n).covers.map((x) => x.r),
      boards: c.block ? [] : layClosing(p, n).boards.map((x) => x.r),
      /** Where each of the small texts stands, and how large it is. */
      texts: (c.block ? [titleLine(p, n)] : layClosing(p, n).texts).flatMap((t) => (t ? [{ size: t.size, says: t.rows.map((r) => r.text).join(' / '), r: bounds(smallRects(t)) }] : [])),
      foot: ((t) => t && { size: t.size, rows: t.rows.map((r) => r.text) })(titleLine(p, n)),
    }))
  },
  /**
   * What the small credit changes: the pixels that differ with and without it, away from the credit itself, as a part of the picture.
   * Marked Page and Far Signal draw over the place the credit leaves, the first across the whole page.
   */
  creditOnly(a: Ask): { share: number; most: number; where: string } {
    const [on, off] = [true, false].map((credit) => build({ ...a, credit }).p) as [ReturnType<typeof build>['p'], ReturnType<typeof build>['p']]
    const out = { share: on.cards.length === off.cards.length ? 0 : 1, most: 0, where: '' }
    const { w, h } = on.frame
    const k = 270 / w
    const draw = (p: typeof on, t: number) => {
      const g = new OffscreenCanvas(270, Math.round(h * k)).getContext('2d', { willReadFrequently: true })!
      g.scale(k, k)
      drawFrame(g, p, t)
      return g
    }
    on.cards.forEach((card, n) => {
      const t = card.start + card.dur * 0.9
      const own = textRects(on, n).at(-1)!
      const [x, y] = [draw(on, t), draw(off, t)].map((g) => {
        g.fillStyle = '#000'
        if (a.look === 'marked') g.fillRect(0, own.y - 120, w, own.h + 240)
        else g.fillRect(own.x - 40, own.y - 40, own.w + 80, own.h + 80)
        return g.getImageData(0, 0, g.canvas.width, g.canvas.height).data
      }) as [Uint8ClampedArray, Uint8ClampedArray]
      let far = 0
      for (let i = 0; i < x.length; i += 4) {
        const by = Math.max(Math.abs(x[i]! - y[i]!), Math.abs(x[i + 1]! - y[i + 1]!), Math.abs(x[i + 2]! - y[i + 2]!))
        if (by > 6) far++
        if (by > out.most) { out.most = by; out.where = `card ${n} at ${Math.round((i / 4) % 270 / k)}, ${Math.round(Math.floor(i / 4 / 270) / k)}` }
      }
      out.share = Math.max(out.share, far / (x.length / 4))
    })
    return out
  },
  /** The free space under the words of each card, from the lowest pixel of them, with any line or marker, to the highest of the title. Without a title, to the credit or its place. */
  under(a: Ask): number[] {
    const { p } = build(a)
    const { w, h } = p.frame
    const seen = (paint: (g: OffscreenCanvasRenderingContext2D) => void) => {
      const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
      paint(g)
      const { data } = g.getImageData(0, 0, w, h)
      const rows: number[] = []
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]! > 60) { rows.push(y); break }
      return rows
    }
    return p.cards.flatMap((card, index) => {
      if (!card.block) return []
      const ct = card.dur * 0.95
      // The page around the words in Marked Page is no part of them.
      const words = seen((g) => p.look.words({ ctx: Object.assign(g, { drawImage: () => undefined }), p, card, index, t: card.start + ct, ct }))
      return [seen((g) => drawSmall(g, titleLine(p, index) ?? creditLine(p, index)))[0]! - words.at(-1)!]
    })
  },
  /** How different two pictures of the same words are: the average distance of a pixel, of 255. */
  apart(a: Ask, b: Ask): number {
    const [x, y] = [a, b].map((ask) => {
      const { p } = build(ask)
      const c = new OffscreenCanvas(54, Math.round((54 * p.frame.h) / p.frame.w))
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.scale(54 / p.frame.w, 54 / p.frame.w)
      drawStill(g, p, 0)
      return g.getImageData(0, 0, c.width, c.height).data
    }) as [Uint8ClampedArray, Uint8ClampedArray]
    let sum = 0
    for (let i = 0; i < x.length; i++) if (i % 4 < 3) sum += Math.abs(x[i]! - y[i]!)
    return sum / ((x.length / 4) * 3)
  },
  /** The spread of light behind the words of every card, with the words left out. Near 0 means one flat color. */
  behind(a: Ask) {
    const cards = build(a).p.cards.length
    return Array.from({ length: cards }, (_, n) => n).filter((n) => build(a).p.cards[n]!.block).map((n) => { const m = api.measured(a, 0.9, n); return m.high - m.low })
  },
  /** Reads real pixels just around the letters: the hardest place for contrast. */
  measured(a: Ask, moment: number, n?: number): { low: number; high: number } {
    const { p } = build(a)
    const c = new OffscreenCanvas(p.frame.w, p.frame.h)
    const g = c.getContext('2d', { willReadFrequently: true })!
    const card = n === undefined ? p.cards.find((x) => x.block)! : p.cards[n]!
    const t = card.start + card.dur * moment
    // The same frame with the words left out shows exactly what is behind them.
    const runs = card.block!.runs
    card.block!.runs = runs.map((r) => ({ ...r, text: '', underline: false }))
    try { drawFrame(g, p, t) } finally { card.block!.runs = runs }
    const xs = runs.flatMap((r) => [r.x, r.x + r.w])
    const ys = runs.flatMap((r) => [r.y - r.size * 0.7, r.y + r.size * 0.1])
    const x0 = Math.max(0, Math.floor(Math.min(...xs)))
    const y0 = Math.max(0, Math.floor(Math.min(...ys)))
    const w = Math.min(p.frame.w, Math.ceil(Math.max(...xs))) - x0
    const h = Math.min(p.frame.h, Math.ceil(Math.max(...ys))) - y0
    const d = g.getImageData(x0, y0, w, h).data
    const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    const lums: number[] = []
    for (let i = 0; i < d.length; i += 4 * 97) lums.push(0.2126 * lin(d[i]!) + 0.7152 * lin(d[i + 1]!) + 0.0722 * lin(d[i + 2]!))
    lums.sort((x, y) => x - y)
    return { low: lums[Math.floor(lums.length * 0.01)]!, high: lums[Math.floor(lums.length * 0.99)]! }
  },
  /** A short name for the finished picture. The same picture has the same name. */
  async print(a: Ask): Promise<string> {
    const { p } = build(a)
    const c = new OffscreenCanvas(p.frame.w, p.frame.h)
    const g = c.getContext('2d')!
    drawStill(g, p, 0)
    const sum = await crypto.subtle.digest('SHA-256', g.getImageData(0, 0, c.width, c.height).data)
    return [...new Uint8Array(sum)].map((v) => v.toString(16).padStart(2, '0')).join('')
  },
  /** Contrast of each letter with exactly what is behind it: the worst tenth of the solid part of the letters. */
  letters(a: Ask, moment: number) {
    const { p } = build(a)
    const w = 540
    const h = Math.round((p.frame.h * w) / p.frame.w)
    const c = new OffscreenCanvas(w, h)
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.scale(w / p.frame.w, w / p.frame.w)
    const card = p.cards.find((x) => x.block)!
    const t = moment === 0 ? 0 : card.start + card.dur * moment
    drawFrame(g, p, t)
    const on = g.getImageData(0, 0, w, h).data
    const runs = card.block!.runs
    card.block!.runs = runs.map((r) => ({ ...r, text: '', underline: false }))
    try { drawFrame(g, p, t) } finally { card.block!.runs = runs }
    const off = g.getImageData(0, 0, w, h).data
    const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * lin(d[i]!) + 0.7152 * lin(d[i + 1]!) + 0.0722 * lin(d[i + 2]!)
    const diff = (i: number) => Math.abs(on[i]! - off[i]!) + Math.abs(on[i + 1]! - off[i + 1]!) + Math.abs(on[i + 2]! - off[i + 2]!) > 60
    const out: number[] = []
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = (y * w + x) * 4
      if (!diff(i) || !diff(i - 8) || !diff(i + 8) || !diff(i - w * 8) || !diff(i + w * 8)) continue
      const [m, n] = [lum(on, i), lum(off, i)]
      out.push((Math.max(m, n) + 0.05) / (Math.min(m, n) + 0.05))
    }
    out.sort((x, y) => x - y)
    return { count: out.length, worst: out[Math.floor(out.length * 0.1)] ?? 0 }
  },
  /** How many times in any one second the whole picture gets clearly lighter and darker. Three is the limit. */
  flash(a: Ask) {
    const { p } = build(a)
    const c = new OffscreenCanvas(54, 96)
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.scale(54 / p.frame.w, 96 / p.frame.h)
    const turns: number[] = []
    let from = -1
    let way = 0
    let last = -1
    for (let t = 0; t < p.total; t += 1000 / 30) {
      drawFrame(g, p, t)
      const d = g.getImageData(0, 0, 54, 96).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255
      const v = sum / (54 * 96)
      if (from < 0) from = last = v
      const now = Math.sign(v - last)
      if (now && now !== way) { from = last; way = now }
      if (Math.abs(v - from) > 0.1) { if (turns.at(-1) !== t && (turns.length === 0 || way !== 0)) turns.push(t); from = v }
      last = v
    }
    return Math.max(0, ...turns.map((t) => turns.filter((x) => x >= t && x < t + 1000).length))
  },
}
export type Lab = typeof api
;(window as unknown as { lab: Lab }).lab = api
document.title = 'ready'
