import { strToU8, zipSync, type Zippable } from 'fflate'
import { ended, inMarks, shorten } from '../kit/caption.ts'
import { indexBook } from '../text/book.ts'
import { showLine } from '../text/shown.ts'
import type { BookText } from '../text/types.ts'
import { moveLines } from './actions.ts'
import { Moved, sameText, Taken, type Files } from './db.ts'
import { lostText, newId, SCHEMA, titleOf, type BookRec, type Doc, type Line, type Piece, type Series, type Settings } from './model.ts'
import { crc32 } from '../text/crc.ts'
import { repairs, tidyDoc, title } from './mend.ts'
import { APP, Bad, readBackup, textCheck, type Backup } from './read.ts'
import { backupShelf, commitWhole, coverBlob, DEFAULTS, editionFor, flush, loadCoverUrls, plainText, refreshShelf, sameBytes, textAt, textKey, useStore, whyNot } from './store.ts'

/**
 * One ZIP for the shelf. A restore has four steps: read the file (read.ts), decide what would change here, ask,
 * and write. Writing is one transaction, so all of it is stored or none of it. A book that is here too goes back to how
 * it was in the backup, and one Undo takes that back. A book whose manuscript the backup does not have stays as it is
 * when it is here, with its series.
 */

/** Names each manuscript and cover that could not be put in, such as "the manuscript of “Tide”". Check the bytes before offering it. */
export async function makeBackup(missing: (what: string) => void = () => {}): Promise<Blob> {
  const not: string[] = []
  const copy = await backupShelf((what) => not.push(what))
  const { doc, settings } = copy
  const zip: Zippable = {}
  const texts: string[] = []
  const covers: string[] = []
  const checks: Record<string, string> = {}
  const owners: Record<string, string> = {}
  for (const l of Object.values(doc.lines)) owners[`mark:${l.id}`] = l.bookId
  for (const p of Object.values(doc.pieces)) owners[`post:${p.id}`] = p.bookId
  for (const b of Object.values(doc.books)) {
    owners[`title:${b.id}`] = b.title
    if (lostText(b)) not.push(`the manuscript of “${titleOf(b)}”`)
    else if (b.hasText) {
      const t = copy.texts.get(textKey(b.id, b.edition))
      if (t) {
        const bytes = strToU8(JSON.stringify(plainText(t)))
        zip[`texts/${b.id}.json`] = bytes
        checks[b.id] = textCheck(b, bytes)
        texts.push(b.id)
      } else not.push(`the manuscript of “${titleOf(b)}”`)
    }
    if (b.cover) {
      const blob = copy.covers.get(b.cover)
      if (blob) {
        const image = new Uint8Array(await blob.arrayBuffer())
        owners[`cover:${b.id}`] = `${b.cover}:${crc32(image)}`
        zip[`covers/${b.cover}`] = [image, { level: 0 }]
        if (!covers.includes(b.cover)) covers.push(b.cover)
      } else not.push(`the cover of “${titleOf(b)}”`)
    }
  }
  zip['backup.json'] = strToU8(JSON.stringify({ app: APP, schema: SCHEMA, made: new Date().toISOString(), doc, settings, texts, covers, checks, owners }))
  const pack = () => {
    const left = not.map((what) => `Not in this backup: ${what}.\n`).join('')
    zip['READ-ME.txt'] = strToU8(`This is a Pullquill backup. To use it, open Pullquill, go to Shelf, and choose Restore a backup.\nIt holds your manuscripts, so keep it somewhere private.\n${left}`)
    return new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
  }
  // Try the download itself, not the objects we meant to write. Only repack if the note changes.
  const file = pack()
  const back = await readBackup(file)
  const before = not.length
  if (!same({ ...settings, id: 0 }, { ...back.settings, id: 0 })) not.push('the settings')
  for (const s of Object.values(doc.series)) {
    if (s.bookIds.length && !Object.hasOwn(back.doc.series, s.id)) not.push(`the series “${s.name}”`)
  }
  for (const b of Object.values(doc.books)) {
    if (!Object.hasOwn(back.doc.books, b.id)) not.push(`the book ${title(b)}`)
    if (texts.includes(b.id) && !back.texts.has(b.id)) not.push(`the manuscript of ${title(b)}`)
    if (b.cover && covers.includes(b.cover) && !back.covers.has(b.cover)) not.push(`the cover of ${title(b)}`)
  }
  for (const [what, table] of [['mark', 'lines'], ['post', 'pieces']] as const) {
    for (const row of Object.values(doc[table])) {
      const b = doc.books[row.bookId]
      if (!Object.hasOwn(back.doc[table], row.id)) not.push(`a ${what}${b ? ` in ${title(b)}` : ''}`)
    }
  }
  not.forEach(missing)
  if (before === not.length) return file
  const labelled = pack()
  await readBackup(labelled)
  return labelled
}

/** How many whole books came back, and a sentence for each thing the backup did not have. */
export type Restored = { ok: true; books: number; notes?: string[] } | { ok: false; says: string }

/** `ask` is given the titles of the books here that would change, and a sentence for each thing that goes another way than usual. Without a yes nothing changes. */
export async function restoreBackup(file: Blob, ask: (titles: string[], more: string[], made?: string) => Promise<boolean> = async () => true): Promise<Restored> {
  try {
    const backup = await readBackup(file)
    for (let tries = 0; tries < 20; tries++) {
      await flush()
      await refreshShelf()
      const { doc, settings } = useStore.getState()
      const plan = await decide(structuredClone(backup.doc), backup)
      if (!plan.next) return { ok: false, says: plan.notes.join(' ') }
      if ((plan.titles.length || plan.more.length) && !(await ask(plan.titles, plan.more, backup.made))) return { ok: false, says: 'Nothing was changed.' }
      // A different caption can give the same question. Consent applies to the records, not the wording.
      const now = useStore.getState()
      if (now.doc !== doc || !same(now.settings, settings)) continue
      try {
        const kept = await commitWhole('Restore a backup', plan.next, { files: plan.files, settings: plan.settings, sure: { doc, settings } })
        await loadCoverUrls()
        const notes = [...plan.notes, ...(kept ? [] : ['This browser is not saving anything right now, so all of this is only in this tab.'])]
        return { ok: true, books: plan.whole, ...(notes.length ? { notes } : {}) }
      } catch (e) {
        if (!(e instanceof Moved || e instanceof Taken)) return { ok: false, says: `${whyNot(e)}, so the backup was not restored. Nothing was changed.${e instanceof DOMException && e.name === 'QuotaExceededError' ? ' Free some disk space, then try again.' : ''}` }
        continue
      }
    }
    return { ok: false, says: 'Another tab keeps changing your shelf, so the backup was not restored. Nothing was changed. Close the other tab, then try again.' }
  } catch (e) {
    return { ok: false, says: e instanceof Bad ? e.message : 'This backup could not be read. Nothing was changed.' }
  }
}

/** What a restore would do here. Nothing is changed yet. */
interface Plan {
  /** Books here that would change. */
  titles: string[]
  more: string[]
  notes: string[]
  whole: number
  files: Files
  settings?: Partial<Settings>
  /** Missing when nothing at all would come back. */
  next?: (now: Doc) => Doc
}

async function decide(doc: Doc, backup: Backup): Promise<Plan> {
  const { doc: here, settings: set } = useStore.getState()
  const notes: string[] = []
  /** For the question, before anything is done. */
  const more: string[] = []
  const n = backup.issues.length
  if (n) {
    const says = `${n === 1 ? '1 thing' : `${n} things`} in this backup could not be matched: ${repairs(backup.issues)}.`
    more.push(says)
    notes.push(says)
  }
  /** How many of those sentences are no reason to ask: they only say what stays as it is. */
  let quiet = 0
  const kept = new Set<string>()
  const files: Files = { texts: new Map(), covers: new Map() }
  /** Books here whose manuscript or cover is another one than in the backup. */
  const differ = new Set<string>()
  const texts = new Map<string, { old: BookText | undefined; text: BookText }>()
  let whole = Object.keys(doc.books).length

  for (const b of Object.values(doc.books)) {
    const mine = here.books[b.id]
    const text = backup.texts.get(b.id)
    if (text) {
      b.hasText = true
      const old = mine?.hasText ? await textAt(textKey(b.id, mine.edition)).catch(() => undefined) : undefined
      if (mine && old && sameText(old, text)) {
        b.edition = mine.edition
        files.texts.set(textKey(b.id, b.edition), text)
        continue
      }
      b.edition = await editionFor(b.id, b.edition, text)
      files.texts.set(textKey(b.id, b.edition), text)
      if (!mine) continue
      texts.set(b.id, { old, text })
      if (!mine.hasText) continue
      differ.add(b.id)
      more.push(old ? `The manuscript of “${titleOf(mine)}” here is a different one. Going back puts the one from the backup in its place.`
        : `The manuscript of “${titleOf(mine)}” can’t be read here, so it can’t be compared. Going back puts the one from the backup in its place.`)
      continue
    }
    // Made without it, or a book of only pasted lines. Otherwise the file should be in the ZIP.
    const without = !b.hasText || (!!backup.listed && !backup.listed.includes(b.id))
    if (!b.hasText && !lostText(b) && !mine?.hasText) continue
    whole--
    const not = without ? 'is not in this backup' : 'is not whole in this backup'
    if (mine && (mine.hasText || !without)) {
      // The copy here may be whole, so it stays.
      kept.add(b.id)
      more.push(`“${titleOf(mine)}” stays as it is here, because its manuscript ${not}.`)
      quiet++
      notes.push(`The manuscript of “${titleOf(b)}” ${not}, so your copy here was not changed.`)
    } else {
      b.hasText = false
      more.push(`The manuscript of “${titleOf(b)}” ${not}.`)
      notes.push(`The manuscript of “${titleOf(b)}” ${not}. Its marks and captions are back. Open the book and add the file again.`)
    }
  }
  for (const id of kept) leaveOut(doc, id)
  if (kept.size && !Object.keys(doc.books).length) return { titles: [], more, notes, whole, files }
  const places = kept.size ? keepSeries(doc, here, kept) : []

  for (const b of Object.values(doc.books)) {
    const mine = here.books[b.id]
    const old = mine?.cover ? await coverBlob(mine.cover) : undefined
    if (!b.cover) {
      if (old) differ.add(b.id)
      continue
    }
    const state = backup.missingCovers.has(b.cover) ? 'missing' : 'not whole'
    const cover = backup.covers.get(b.cover)
    if (cover) {
      if (mine?.cover && old && (await sameBytes(old, cover))) {
        b.cover = mine.cover
        files.covers.set(b.cover, cover)
        continue
      }
      const there = await coverBlob(b.cover)
      // Undo needs the cover that is here, so another one never gets its key.
      if (there ? !(await sameBytes(there, cover)) : mine?.cover === b.cover) b.cover = `cover-${newId()}`
      files.covers.set(b.cover, cover)
      if (mine) differ.add(b.id)
    } else if (mine?.cover && old) {
      b.cover = mine.cover
      b.coverColors = mine.coverColors
      notes.push(`The cover of “${titleOf(b)}” is ${state} in this backup, so the cover here was not changed.`)
    } else {
      delete b.cover
      delete b.coverColors
      const says = `The cover of “${titleOf(b)}” is ${state} in this backup. Add it again.`
      more.push(says)
      notes.push(says)
    }
  }

  const other = Object.keys(doc.books).filter((k) => here.books[k] && (differ.has(k) || !sameBook(k, doc, here)))
  for (const s of places) {
    const shown = s.shows?.filter((id) => other.includes(id)).map((id) => titleOf(doc.books[id]!)) ?? []
    const posts = shown.length ? ` Posts about the whole series show ${names(shown)} as in the backup.` : ''
    more.push(s.ask + posts)
    quiet++
    notes.push(s.note + posts)
  }
  more.push(...alongWith(doc, here))

  // Lines that are only here go to their words in the manuscript that comes back.
  const books = [...texts].map(([id, t]) => ({ id, old: t.old ? indexBook(t.old) : null, next: indexBook(t.text) }))
  const own = (now: Doc) => books.map(({ id, old, next }) => moveLines(Object.values(now.lines).filter((l) => l.bookId === id && !doc.lines[l.id]), old, next))
  const lost = own(here).flatMap((m) => m.lost)
  if (lost.length) {
    const says = `${lost.length === 1 ? 'This line you marked since then is' : 'These lines you marked since then are'} not in the manuscript from the backup: ${ended(lost.map(words).join('; '))}`
    more.push(says)
    notes.push(`${says} Mark ${lost.length === 1 ? 'it' : 'them'} again to use ${lost.length === 1 ? 'it' : 'them'}.`)
  }

  const next = (now: Doc): Doc => {
    const [first, then] = kept.size ? [now.shelf, doc.shelf] : [doc.shelf, now.shelf]
    // Posts made since then go. What is still being made is no post yet, and stays.
    const since = (p: Piece) => !!doc.books[p.bookId] && !doc.pieces[p.id] && (!p.id.startsWith('draft-') || now.books[p.bookId]?.pieceIds.includes(p.id))
    const pieces = Object.fromEntries(Object.entries(now.pieces).filter(([, p]) => !since(p)))
    const all = tidyDoc({
      series: { ...now.series, ...Object.fromEntries(Object.values(doc.series).map((s) => [s.id, { ...s, bookIds: orderOf(s, now) }])) },
      books: { ...now.books, ...doc.books }, lines: { ...now.lines, ...Object.assign({}, ...own(now).map((m) => m.lines)), ...doc.lines }, pieces: { ...pieces, ...doc.pieces },
      shelf: [...first, ...then.filter((s) => !first.includes(s))],
    })
    // A series goes when its last book went back to another one.
    const gone = new Set(Object.values(all.series).filter((s) => !s.bookIds.length && now.series[s.id]?.bookIds.length).map((s) => s.id))
    return gone.size ? { ...all, series: Object.fromEntries(Object.entries(all.series).filter(([k]) => !gone.has(k))), shelf: all.shelf.filter((k) => !gone.has(k)) } : all
  }
  more.push(...orders(here, next(here)))

  const changed = settingsThatDiffer(set, backup.settings)
  const untouched = !Object.keys(here.books).length && same({ ...set, id: 0 }, { ...DEFAULTS, id: 0 })
  if (changed.length && kept.size) {
    // The credit is drawn on every post, so the settings stay along with a book that stays.
    const says = `Your settings stay as they are here, because a book stays as it is. ${changed.map((c) => c.says).join(' ')}`
    more.push(says)
    quiet++
    notes.push(says)
  } else if (changed.length && !untouched) more.push(`Your settings go back too. ${changed.map((c) => c.says).join(' ')}`)
  const settings = changed.length && !kept.size ? Object.fromEntries(changed.map((c) => [c.key, backup.settings[c.key]])) : undefined
  // With only the books that stay as they are, there is nothing to ask about.
  const asks = other.length > 0 || more.length > quiet
  return { titles: other.map((k) => titleOf(here.books[k]!)), more: asks ? more : [], notes, whole, files, settings, next }
}

const words = (l: Line): string => inMarks(shorten(showLine(l, null).text, 90))

/** The same, whatever the order of the fields. A field that is missing, empty or off is the same as one that is not there. */
function same(a: unknown, b: unknown): boolean {
  const plain = (_: string, v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== false).sort(([x], [y]) => (x < y ? -1 : 1))) : v)
  return JSON.stringify(a, plain) === JSON.stringify(b, plain)
}

/** Whether a book here is as it is in the backup, with its marks, posts and look. Its manuscript and cover are compared before this. */
function sameBook(id: string, backup: Doc, here: Doc): boolean {
  // A series that stays as it is here is not in the backup any more by now.
  const series = backup.series[backup.books[id]!.seriesId]
  const [a, b] = [backup, here].map((d) => {
    const own = <T extends { id: string; bookId: string }>(t: Record<string, T>) => Object.values(t).filter((x) => x.bookId === id).sort((x, y) => (x.id < y.id ? -1 : 1))
    return [{ ...d.books[id], edition: 0 }, series && { ...d.series[d.books[id]!.seriesId], bookIds: [] }, own(d.lines), own(d.pieces)]
  })
  return same(a, b)
}

const SAYS: [key: Exclude<keyof Settings, 'id'>, name: string, value?: (v: unknown) => string][] = [
  ['pen', 'Pen name'], ['website', 'Website'], ['note', 'Line on the end card'], ['textSize', 'Text size', (v) => ['small', 'medium', 'large'][v as number]!],
  ['overlay', 'App buttons over previews', (v) => (v ? 'on' : 'off')], ['credit', 'Credit to Pullquill', (v) => (v ? 'on' : 'off')],
]
const typed = (v: unknown): string => (v ? `“${String(v)}”` : 'empty')

function settingsThatDiffer(here: Settings, backup: Partial<Settings>): { key: keyof Settings; says: string }[] {
  return SAYS.filter(([key]) => backup[key] !== undefined && backup[key] !== here[key]).map(([key, name, value = typed]) => ({ key, says: `${name}: ${value(here[key])} here, ${value(backup[key])} in the backup.` }))
}

/** Every order that would change, of the books in a series and of the shelf, as it is and as it would be. */
function orders(here: Doc, next: Doc): string[] {
  const moved = (a: string[], b: string[], name: (id: string) => string) => {
    const [x, y] = [a.filter((id) => b.includes(id)), b.filter((id) => a.includes(id))]
    const all = (l: string[]) => `${l.slice(0, 12).map(name).join(', ')}${l.length > 12 ? ` and ${l.length - 12} more` : ''}`
    return x.join() === y.join() ? '' : `Here: ${all(x)}. In the backup: ${all(y)}.`
  }
  const title = (id: string) => `“${titleOf(here.books[id]!)}”`
  const out: string[] = []
  for (const s of Object.values(next.series)) {
    const says = here.series[s.id] && moved(here.series[s.id]!.bookIds, s.bookIds, title)
    if (says) out.push(`The reading order${s.name ? ` of “${s.name}”` : ''} goes back too. ${says}`)
  }
  const shelf = moved(here.shelf, next.shelf, (id) => (here.series[id]!.name ? `“${here.series[id]!.name}”` : title(here.series[id]!.bookIds[0]!)))
  return shelf ? [...out, `The order of your shelf goes back too. ${shelf}`] : out
}

/** “A”, “B” and “C”. */
const names = (titles: string[]): string => titles.map((t) => `“${t}”`).join(', ').replace(/, (?=“[^“]*$)/, ' and ')

/** The books of a series as they are in the backup, and then the ones that are only here, in their order here. */
const orderOf = (s: Series, here: Doc): string[] => [...new Set([...s.bookIds, ...(here.series[s.id]?.bookIds ?? [])])]

/** A book that is only here goes along when its series goes back to another look, name or order. The author is asked about that too. */
function alongWith(backup: Doc, here: Doc): string[] {
  return Object.values(backup.series).flatMap((s) => {
    const was = here.series[s.id]
    const only = was?.bookIds.filter((id) => here.books[id] && !backup.books[id]) ?? []
    if (!was || !only.length) return []
    const order = orderOf(s, here).filter((id) => was.bookIds.includes(id))
    if (same({ ...s, bookIds: order }, was)) return []
    return [`${names(only.map((id) => titleOf(here.books[id]!)))} ${only.length === 1 ? 'is' : 'are'} in the same series as a book in this backup, so the look, name and order of ${only.length === 1 ? 'its' : 'their'} series go back too.`]
  })
}

/**
 * A book that stays as it is here keeps its series as well. So a book that shares it here goes back without the series, and one
 * that is not here comes back in a series of its own. Gives a sentence for each, and the books that posts of the kept ones show.
 */
function keepSeries(backup: Doc, here: Doc, kept: Set<string>): { ask: string; note: string; shows?: string[] }[] {
  const held = new Map<string, BookRec[]>()
  for (const id of kept) { const b = here.books[id]!; held.set(b.seriesId, [...(held.get(b.seriesId) ?? []), b]) }
  const shared = new Map<string, BookRec[]>()
  const apart = new Map<string, BookRec[]>()
  const said: { ask: string; note: string; shows?: string[] }[] = []
  const add = (m: Map<string, BookRec[]>, key: string, b: BookRec) => m.set(key, [...(m.get(key) ?? []), b])
  for (const b of Object.values(backup.books)) {
    const at = here.books[b.id]?.seriesId
    if (at && held.has(at)) add(shared, at, b)
    else if (held.has(b.seriesId)) {
      if (at) {
        const says = `“${titleOf(b)}” stays in the series it is in here${backup.series[at] ? '' : ', with its look'}.`
        said.push({ ask: says, note: says })
      } else add(apart, b.seriesId, b)
    }
    if (at && (held.has(at) || held.has(b.seriesId))) b.seriesId = at
  }
  const title = (bs: BookRec[]) => names(bs.map(titleOf))
  for (const [at, bs] of shared) {
    const stay = held.get(at)!
    const says = `${title(bs)} ${bs.length === 1 ? 'shares' : 'share'} a series with ${title(stay)}, so the series stays as it is here, with its look and order.`
    const showsAll = stay.some((b) => b.pieceIds.some((p) => here.pieces[p]?.kind === 'seriesLines' || here.pieces[p]?.kind === 'seriesOrder'))
    said.push({ ask: says, note: says, ...(showsAll ? { shows: bs.map((b) => b.id) } : {}) })
  }
  for (const [from, bs] of apart) {
    const old = backup.series[from]!
    bs.sort((a, b) => old.bookIds.indexOf(a.id) - old.bookIds.indexOf(b.id))
    const home: Series = { ...old, id: newId(), name: bs.length === 1 ? '' : old.name, bookIds: old.bookIds.filter((id) => bs.some((b) => b.id === id)) }
    delete home.sample
    backup.series[home.id] = home
    backup.shelf = [...backup.shelf, home.id]
    for (const b of bs) b.seriesId = home.id
    const stay = held.get(from)!
    const so = `so that ${title(stay)} ${stay.length === 1 ? 'stays as it is' : 'stay as they are'} here.`
    const one = bs.length === 1
    const was = `${title(bs)} ${one ? 'was' : 'were'} in a series with ${title(stay)}.`
    said.push({ ask: `${was} ${one ? 'It comes back by itself' : 'They come back in a series of their own'}, ${so}`, note: `${was} ${one ? 'It stands by itself' : 'They have a series of their own'} now, ${so}` })
  }
  const used = new Set(Object.values(backup.books).map((b) => b.seriesId))
  for (const id of Object.keys(backup.series)) if (held.has(id) || !used.has(id)) delete backup.series[id]
  return said
}

/** Takes a book out of what is restored, with its marks and posts. */
function leaveOut(d: Doc, id: string): void {
  delete d.books[id]
  for (const l of Object.values(d.lines)) if (l.bookId === id) delete d.lines[l.id]
  for (const p of Object.values(d.pieces)) if (p.bookId === id) delete d.pieces[p.id]
}
