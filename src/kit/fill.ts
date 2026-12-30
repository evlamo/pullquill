import { compose, linesIn } from '../scene/compose.ts'
import type { Format } from '../scene/types.ts'
import { isLost, MOODS, newId, seedOf, type BookRec, type Doc, type Line, type Mix, type Mood, type Piece } from '../store/model.ts'
import { isLate, type Book } from '../text/book.ts'
import { matchLine } from '../text/match.ts'

export const SET_AIM = 12

export function lineIsLate(line: Line, rec: BookRec, book: Book | null): boolean {
  if (!book || line.lateCleared || rec.scope !== 'whole') return false
  const place = line.near ?? (line.source === 'book' ? line.start : line.note === 'retyped' ? lookUp(line, book) : null)
  return place !== null && isLate(book, rec.scope, place)
}

const found = new WeakMap<Line, { book: Book; at: number | null }>()
/** A line retyped with an older version did not keep its place, so the words closest to it are looked up, once. */
function lookUp(line: Line, book: Book): number | null {
  let f = found.get(line)
  if (f?.book !== book) {
    const m = matchLine(line.words, book)
    found.set(line, (f = { book, at: m.kind === 'none' ? null : m.start }))
  }
  return f!.at
}

/** The lines of a piece that may give something away, each judged by its own book: a series piece quotes several. */
export const lateLines = (piece: Piece, doc: Doc, bookOf: (id: string) => Book | null): Line[] =>
  linesIn(piece, doc).filter((l) => lineIsLate(l, doc.books[l.bookId]!, bookOf(l.bookId)))

export const pieceIsLate = (piece: Piece, doc: Doc, bookOf: (id: string) => Book | null): boolean => lateLines(piece, doc, bookOf).length > 0

const setOf = (doc: Doc, rec: BookRec): Piece[] => rec.pieceIds.map((id) => doc.pieces[id]).filter((p): p is Piece => !!p)

/** What a line suits: long ones make better carousels, short ones better graphics. A browser that can't make video gets none. */
function formatsFor(l: Line, video: boolean): Format[] {
  const words = l.words.split(' ').length
  const all: Format[] = words > 60 ? ['carousel', 'video', 'graphic'] : words < 7 ? ['graphic', 'video', 'carousel'] : ['video', 'graphic', 'carousel']
  return video ? all : all.filter((f) => f !== 'video')
}

/** Lines the author chose that are in no piece of the set. Lines that only came along with a conversation do not count. */
export function linesOutside(doc: Doc, rec: BookRec, lines: Line[]): Line[] {
  const used = new Set(setOf(doc, rec).flatMap((p) => linesIn(p, doc).map((l) => l.id)))
  return lines.filter((l) => !l.aside && !isLost(l) && !used.has(l.id))
}

/**
 * When there are more lines than places: one line for each mood that is not in the set yet, then the other lines
 * with a mood, one of each mood at a time, and last the lines without one. Early lines go before late ones.
 */
function pickLines(fresh: Line[], room: number, inSet: (Mood | undefined)[], isLate: (l: Line) => boolean): Set<Line> {
  const turn = new Map<Mood | undefined, number>()
  for (const m of inSet) turn.set(m, (turn.get(m) ?? 0) + 1)
  const ranked = [...fresh].sort((a, b) => Number(isLate(a)) - Number(isLate(b))).map((l) => {
    const n = turn.get(l.mood) ?? 0
    turn.set(l.mood, n + 1)
    return { l, rank: l.mood ? n : Infinity }
  })
  return new Set(ranked.sort((a, b) => (a.rank === b.rank ? 0 : a.rank - b.rank)).slice(0, room).map((r) => r.l))
}

/** A place from 0 to 1 for each line, so that the lines with a mood are spread evenly among the others, and each mood among those. Without any mood there is nothing to spread. */
function spread(lines: Line[]): Map<Line, number> {
  const evenly = <T>(groups: T[][]) => groups.flatMap((g) => g.map((x, n) => ({ x, at: (n + 0.5) / g.length }))).sort((a, b) => a.at - b.at)
  if (!lines.some((l) => l.mood)) return new Map()
  const moody = evenly(MOODS.map((m) => lines.filter((l) => l.mood === m.id))).map((r) => r.x)
  return new Map(evenly([moody, lines.filter((l) => !l.mood)]).map((r) => [r.x, r.at]))
}

/**
 * Adds pieces until the set has about a month of posts. Every chosen line comes once before any comes
 * again, and lines from late in the book go last. Pieces already made stay where they are.
 */
export function fillSet(doc: Doc, rec: BookRec, lines: Line[], book: Book | null, aim = SET_AIM, video = true): Piece[] {
  const have = setOf(doc, rec)
  const room = Math.max(0, aim - have.length)
  const uses = new Map<string, number>()
  const count: Record<Format, number> = { video: 0, carousel: 0, graphic: 0 }
  for (const p of have) {
    count[p.format]++
    for (const id of p.lineIds) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  const draft = (l: Line, format: Format): Piece => ({ id: newId(), bookId: rec.id, kind: 'line', format, size: format === 'video' ? 'story' : 'feed', lineIds: [l.id], breaks: {}, seed: seedOf(l.id) })
  // A carousel with nothing to show on a third slide is not worth a swipe. A tall graphic, for stories, takes its place.
  const swipes = new Map(lines.map((l) => [l.id, compose(draft(l, 'carousel'), { doc: { ...doc, lines: { ...doc.lines, [l.id]: l } }, book: () => book, credit: false }).cards.length >= 3]))
  const kindOf = (l: Line, f: Format): Format => (f === 'carousel' && !swipes.get(l.id) ? 'graphic' : f)
  const made = new Set(have.filter((p) => p.kind === 'line').map((p) => `${p.lineIds[0]}:${p.format === 'graphic' && p.size === 'story' && swipes.get(p.lineIds[0]!) === false ? 'carousel' : p.format}`))
  const open = (l: Line) => formatsFor(l, video).filter((f) => !made.has(`${l.id}:${f}`))
  const spare = (list: Line[]) => list.reduce((n, l) => n + open(l).length, 0)

  const chosen = (l: Line) => !l.aside
  const isLateLine = (l: Line) => lineIsLate(l, rec, book)
  const unused = lines.filter((l) => chosen(l) && !uses.has(l.id))
  const picked = unused.length > room ? pickLines(unused, room, [...uses.keys()].map((id) => doc.lines[id]?.mood), isLateLine) : null
  const pool = picked ? lines.filter((l) => picked.has(l)) : lines
  const late = pool.filter(isLateLine)
  const early = pool.filter((l) => !late.includes(l))
  const fresh = late.filter((l) => chosen(l) && !uses.has(l.id) && open(l).length).length
  // Late lines not used yet keep a place at the end. Lines that came along with a conversation only fill what is left.
  const earlyRoom = Math.min(room, Math.max(early.filter((l) => chosen(l) && !uses.has(l.id)).length, room - fresh))
  const earlyChosen = Math.min(earlyRoom, spare(early.filter(chosen)))
  const lateChosen = Math.min(room - earlyChosen, spare(late.filter(chosen)))
  const earlyAside = Math.min(room - earlyChosen - lateChosen, spare(early.filter((l) => !chosen(l))))
  const lateAside = Math.min(room - earlyChosen - lateChosen - earlyAside, spare(late.filter((l) => !chosen(l))))

  const out: Piece[] = []
  const run = (group: Line[], many: number, before: Piece[]) => {
    const row = [...before]
    const place = spread(group)
    for (let n = 0; n < many; n++) {
      const last = row.at(-1)
      const mood = last && doc.lines[last.lineIds[0] ?? '']?.mood
      let best: { l: Line; f: Format; cost: number[] } | null = null
      for (const [k, l] of group.entries()) {
        const wants = open(l)
        for (const f of wants) {
          const kind = kindOf(l, f)
          const cost = [
            last?.lineIds.includes(l.id) ? 1 : 0,
            row.length > 1 && row.slice(-2).every((p) => p.format === kind) ? 1 : 0,
            uses.get(l.id) ?? 0,
            // Moods are spread over the set, and the same one does not come twice in a row when another is near.
            (place.get(l) ?? 0) + (l.mood && l.mood === mood ? 1 / group.length : 0),
            // Of what this line suits, the kind the set has least of.
            count[kind] + formatsFor(l, video).indexOf(f) * 0.9 + (last?.format === kind ? 0.8 : 0),
            k,
          ]
          if (!best || cheaper(cost, best.cost)) best = { l, f, cost }
        }
      }
      if (!best) return
      const { l, f } = best
      made.add(`${l.id}:${f}`)
      uses.set(l.id, (uses.get(l.id) ?? 0) + 1)
      const kind = kindOf(l, f)
      count[kind]++
      const p = kind === f ? draft(l, f) : { ...draft(l, kind), size: 'story' as const }
      row.push(p)
      out.push(p)
    }
  }
  const isLatePiece = (p: Piece) => pieceIsLate(p, doc, (id) => (id === rec.id ? book : null))
  const first = have.filter((p) => !isLatePiece(p))
  run(early.filter(chosen), earlyChosen, first)
  run(early.filter((l) => !chosen(l)), earlyAside, [...first, ...out])
  const second = [...first, ...out, ...have.filter(isLatePiece)]
  const start = out.length
  run(late.filter(chosen), lateChosen, second)
  run(late.filter((l) => !chosen(l)), lateAside, [...second, ...out.slice(start)])
  return out
}

/** The first number that differs decides. */
const cheaper = (a: number[], b: number[]): boolean => {
  const n = a.findIndex((v, k) => v !== b[k])
  return n >= 0 && a[n]! < b[n]!
}

/** Late pieces belong at the end. Everything else keeps its order. */
export function lateLast(ids: string[], doc: Doc, bookOf: (id: string) => Book | null): string[] {
  const late = ids.filter((id) => doc.pieces[id] && pieceIsLate(doc.pieces[id], doc, bookOf))
  return late.length ? [...ids.filter((id) => !late.includes(id)), ...late] : ids
}

/**
 * Gives neighbors different versions of the same look: another of its three backgrounds, and another
 * height for the words. Every other post keeps the author's own background, so the set still belongs together.
 * Posts already downloaded, and versions chosen by hand, are left as they are.
 */
export function mixSet(list: Piece[]): Record<string, Mix> {
  const out: Record<string, Mix> = {}
  const mixOf = (p: Piece | undefined): Mix | undefined => p && (out[p.id] ?? p.mix ?? (p.madeAt ? { ground: 0, place: 0 } : undefined))
  let turn: 1 | 2 = 1
  list.forEach((p, n) => {
    if (mixOf(p)) return
    const [prev, next] = [mixOf(list[n - 1]), mixOf(list[n + 1])]
    const free = ([0, turn, 3 - turn] as Mix['ground'][]).filter((g) => g !== prev?.ground)
    const ground = free.find((g) => g !== next?.ground) ?? free[0]!
    if (ground) turn = (3 - ground) as 1 | 2
    out[p.id] = { ground, place: (((prev?.place ?? 2) + 1) % 3) as Mix['place'] }
  })
  return out
}

export const missingFrom = (have: (Mood | undefined)[]): { id: Mood; name: string }[] => MOODS.filter((m) => !have.includes(m.id))

/** The moods that no piece in the set has. */
export const missingMoods = (doc: Doc, rec: BookRec) => missingFrom(setOf(doc, rec).flatMap((p) => p.lineIds.map((id) => doc.lines[id]?.mood)))
