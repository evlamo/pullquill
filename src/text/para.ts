import type { Para } from './types.ts'

const DROP = /[­​‎‏⁠﻿]/
const SPACE = /[\s\u0085]/

/** Collects text with italics. Runs of spaces and line ends become one space, nothing else changes. */
export class ParaBuilder {
  private out: string[] = []
  private length = 0
  private last = ''
  private pending: string | null = null
  private ranges: [number, number][] = []

  push(text: string, italic: boolean): void {
    for (const ch of text) {
      if (DROP.test(ch)) continue
      if (SPACE.test(ch)) {
        // A fixed space survives only if it is the sole space there. See settle().
        const fixed = ch === ' ' || ch === ' '
        this.pending = this.pending === null && fixed ? ch : ' '
        continue
      }
      if (this.pending !== null) {
        if (this.length) this.add(settle(this.last, this.pending, ch), italic && this.wasItalic())
        this.pending = null
      }
      this.add(ch, italic)
    }
  }

  private wasItalic(): boolean {
    const last = this.ranges.at(-1)
    return !!last && last[1] === this.length
  }

  private add(s: string, italic: boolean): void {
    if (italic) {
      const last = this.ranges.at(-1)
      if (last && last[1] === this.length) last[1] += s.length
      else this.ranges.push([this.length, this.length + s.length])
    }
    this.out.push(s)
    this.last = s
    this.length += s.length
  }

  get empty(): boolean {
    return this.length === 0
  }

  done(heading = false): Para | null {
    if (!this.length) return null
    const p: Para = { t: this.out.join('') }
    if (this.ranges.length) p.i = this.ranges
    if (heading) p.h = true
    return p
  }
}

/** French spacing beside marks must not break onto a new line. Any other fixed space is an ordinary one. */
function settle(before: string, space: string, after: string): string {
  if (space === ' ') return ' '
  return before === '«' || '»?!:;'.includes(after) ? ' ' : ' '
}
