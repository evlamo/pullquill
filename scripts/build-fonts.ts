/** Copies the font files and their license texts into public/fonts, and records which letters each one really has. */
import { cpSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { create } from 'fontkit'

interface Source {
  key: string
  name: string
  pkg: string
  files: { part: string; style: 'normal' | 'italic'; weight: string; stretch?: string }[]
  /** Capital letters come from this face instead. */
  capitals?: { key: string; pkg: string; part: string }
}

const SOURCES: Source[] = [
  { key: 'literata', name: 'Literata', pkg: '@fontsource-variable/literata', files: [
    { part: 'standard-normal', style: 'normal', weight: '200 900' },
    { part: 'standard-italic', style: 'italic', weight: '200 900' }] },
  { key: 'bricolage-grotesque', name: 'Bricolage Grotesque', pkg: '@fontsource-variable/bricolage-grotesque', files: [
    { part: 'standard-normal', style: 'normal', weight: '200 800', stretch: '75% 100%' }] },
  { key: 'caprasimo', name: 'Caprasimo', pkg: '@fontsource/caprasimo', files: [{ part: '400-normal', style: 'normal', weight: '400' }] },
  { key: 'im-fell-double-pica', name: 'IM Fell Double Pica', pkg: '@fontsource/im-fell-double-pica', files: [
    { part: '400-normal', style: 'normal', weight: '400' },
    { part: '400-italic', style: 'italic', weight: '400' }] },
  { key: 'grenze-gotisch', name: 'Grenze Gotisch', pkg: '@fontsource-variable/grenze-gotisch', files: [{ part: 'wght-normal', style: 'normal', weight: '100 900' }],
    // Blackletter capitals are hard to read: Isolde looks like Dsolde. The plain face of the same family has clear ones.
    capitals: { key: 'grenze', pkg: '@fontsource/grenze', part: '600-normal' } },
  { key: 'grenze', name: 'Grenze', pkg: '@fontsource/grenze', files: [
    { part: '500-normal', style: 'normal', weight: '500' },
    { part: '500-italic', style: 'italic', weight: '500' }] },
  { key: 'big-shoulders', name: 'Big Shoulders', pkg: '@fontsource-variable/big-shoulders', files: [{ part: 'wght-normal', style: 'normal', weight: '100 900' }] },
  { key: 'young-serif', name: 'Young Serif', pkg: '@fontsource/young-serif', files: [{ part: '400-normal', style: 'normal', weight: '400' }] },
  // The width is pinned at 75 so a mono line holds a readable number of words.
  { key: 'martian-mono', name: 'Martian Mono', pkg: '@fontsource-variable/martian-mono', files: [{ part: 'standard-normal', style: 'normal', weight: '100 800', stretch: '75%' }] },
]

const ranges = (points: Iterable<number>): [number, number][] => {
  const out: [number, number][] = []
  for (const p of [...new Set(points)].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && p === last[1] + 1) last[1] = p
    else out.push([p, p])
  }
  return out
}

const isCapital = (p: number) => /\p{Lu}/u.test(String.fromCodePoint(p))
const asRange = (points: number[]) => ranges(points).map(([a, b]) => `U+${a.toString(16)}${b > a ? `-${b.toString(16)}` : ''}`).join(', ')

mkdirSync('public/fonts', { recursive: true })
mkdirSync('src/generated', { recursive: true })
const data: Record<string, unknown> = {}
for (const s of SOURCES) {
  const root = `node_modules/${s.pkg}`
  mkdirSync(`public/fonts/${s.key}`, { recursive: true })
  cpSync(`${root}/LICENSE`, `public/fonts/${s.key}/OFL.txt`)
  const unicode = JSON.parse(readFileSync(`${root}/unicode.json`, 'utf8')) as Record<string, string>
  const files = []
  let cover: Set<number> | undefined
  for (const f of s.files) {
    const own = new Set<number>()
    for (const subset of ['latin', 'latin-ext']) {
      const file = `${s.key}-${subset}-${f.part}.woff2`
      try { statSync(`${root}/files/${file}`) } catch { continue }
      cpSync(`${root}/files/${file}`, `public/fonts/${s.key}/${file}`)
      const font = create(readFileSync(`${root}/files/${file}`)) as unknown as { characterSet: number[] }
      const kept = s.capitals ? font.characterSet.filter((p) => !isCapital(p)) : font.characterSet
      for (const p of kept) own.add(p)
      files.push({ url: `fonts/${s.key}/${file}`, style: f.style, weight: f.weight, stretch: f.stretch, unicodeRange: s.capitals ? asRange(kept) : unicode[subset] })
      if (!s.capitals) continue
      const c = s.capitals
      const plain = `${c.key}-${subset}-${c.part}.woff2`
      mkdirSync(`public/fonts/${c.key}`, { recursive: true })
      cpSync(`node_modules/${c.pkg}/files/${plain}`, `public/fonts/${c.key}/${plain}`)
      const caps = (create(readFileSync(`public/fonts/${c.key}/${plain}`)) as unknown as { characterSet: number[] }).characterSet.filter(isCapital)
      for (const p of caps) own.add(p)
      // The same weight range as the blackletter, so the browser treats the two files as one face.
      files.push({ url: `fonts/${c.key}/${plain}`, style: f.style, weight: f.weight, unicodeRange: asRange(caps) })
    }
    const before: Set<number> = cover ?? own
    cover = new Set([...before].filter((p) => own.has(p)))
  }
  data[s.key] = { name: s.name, files, cover: ranges(cover ?? []) }
}
writeFileSync('src/generated/fonts.json', JSON.stringify(data) + '\n')
console.log(`Fonts ready: ${SOURCES.length} families`)
