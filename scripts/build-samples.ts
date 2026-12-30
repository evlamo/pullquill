/**
 * Cuts the two sample chapters out of public domain novels. Run once; the results are committed.
 * Usage: node scripts/build-samples.ts <folder holding jane-eyre.txt and wuthering.txt>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const from = process.argv[2]
if (!from) throw new Error('Give the folder that holds the novels.')
const story = (file: string) => {
  const t = readFileSync(`${from}/${file}`, 'utf8').replace(/^﻿/, '').replace(/\r/g, '')
  const a = /^\*\*\* ?START OF.*$/m.exec(t)!
  return t.slice(a.index + a[0].length, /^\*\*\* ?END OF.*$/m.exec(t)!.index).trim() + '\n'
}
const chapter = (t: string, numeral: string, next: string) => {
  const a = t.search(new RegExp(`^CHAPTER ${numeral}$`, 'm'))
  const b = t.search(new RegExp(`^CHAPTER ${next}$`, 'm'))
  return t.slice(a, b).trim() + '\n'
}
mkdirSync('src/samples', { recursive: true })
mkdirSync('tests/fixtures', { recursive: true })
const jane = story('jane-eyre.txt')
const heights = story('wuthering.txt')
writeFileSync('tests/fixtures/jane-eyre.txt', jane)
writeFileSync('tests/fixtures/wuthering-heights.txt', heights)
writeFileSync('src/samples/jane-eyre-23.txt', chapter(jane, 'XXIII', 'XXIV'))
writeFileSync('src/samples/wuthering-heights-9.txt', chapter(heights, 'IX', 'X'))
