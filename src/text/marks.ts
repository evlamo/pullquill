/** The signs people type for italics, bold and headings in a file that can hold only letters. */

/** _word_, *word*, **word**, ***word*** and __word__. A star beside a letter on the outer side is no sign, as in "f***" or "note*", and neither is the line in "snake_case". */
const EMPHASIS = new RegExp([
  String.raw`(?<![\p{L}\p{N}*])(?:`,
  String.raw`\*{3}(?=\S)(?<both>[^*]{1,1500}?)(?<=\S)\*{3}|`,
  String.raw`\*{2}(?=\S)(?<bold>(?:[^*]|\*(?!\*)|\*(?=\*\*(?!\*))){1,1500}?)(?<=\S)\*{2}|`,
  String.raw`\*(?=\S)(?<star>(?:[^*]|\*\*[^*]{1,300}\*\*){1,1500}?)(?<=\S)\*`,
  String.raw`)(?![\p{L}\p{N}*])`,
  // "21_st_" is common in old books, so a number may stand in front.
  String.raw`|(?<![\p{L}_])(?:__(?=\S)(?<strong>[^_]{1,1500}?)(?<=\S)__|_(?=\S)(?<line>[^_]{1,1500}?)(?<=\S)_)`,
].join(''), 'gu')

/** Cuts text where italics begin and end, and leaves the signs out. Bold has no place in our lettering, so only its signs go. */
export function readEmphasis(t: string, italic = false): { t: string; i: boolean }[] {
  const out: { t: string; i: boolean }[] = []
  let at = 0
  for (const m of t.matchAll(EMPHASIS)) {
    const g = m.groups!
    out.push({ t: t.slice(at, m.index), i: italic })
    const leans = g.both ?? g.star ?? g.line
    out.push(...(leans !== undefined ? readEmphasis(leans, true) : readEmphasis((g.bold ?? g.strong)!, italic)))
    at = m.index + m[0].length
  }
  out.push({ t: t.slice(at), i: italic })
  return out.filter((s) => s.t)
}

/** "# Chapter One". Three signs in a row are a break between scenes, and "#1" is a number. */
const HEADING = /^[ \t]*#{1,6}[ \t]+(?=.*[\p{L}\p{N}])(.+?)(?:[ \t]+#+)?[ \t]*$/u
export const headingIn = (row: string): string | null => HEADING.exec(row)?.[1] ?? null

// A sign with \ before it is meant as itself. It waits as a letter nobody uses until the others are read.
const HIDE = 0xe000
export const unhide = (t: string): string => t.replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HIDE))

const SETTINGS = /^---[ \t]*\n(?:[\w-]+:.*\n|[ \t]+.*\n|- .*\n)+(?:---|\.\.\.)[ \t]*\n/

/** The title and the name in the block of settings on top of a Markdown file. */
export function settingsOf(raw: string): { title?: string; author?: string } {
  const top = SETTINGS.exec(raw)?.[0] ?? ''
  const say = (key: string) => new RegExp(`^${key}:[ \\t]*(["']?)(\\S.*?)\\1[ \\t]*$`, 'm').exec(top)?.[2]
  return { title: say('title'), author: say('author') }
}

/** A Markdown file without what is no part of the story: links, pictures, notes, comments, quote signs and the block of settings on top. */
export const fromMarkdown = (raw: string): string => raw
  .replace(SETTINGS, '')
  .replace(/\\([!-/:-@[-`{-~])/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + HIDE))
  .replace(/\\$/gm, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\[\^[^\]\n]+\]:.*(?:\n[ \t]+\S.*)*$/gm, '')
  .replace(/\[\^[^\]\n]+\]/g, '')
  .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')
  .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
  .replace(/^[ \t]*(?:>[ \t]?)+/gm, '')
  .replace(/(^|\n[ \t]*\n)([^\n]{1,80})\n(?:=+|-{2,})[ \t]*(?=\n|$)/g, (all, before: string, title: string) => (/[\p{L}\p{N}]/u.test(title) ? `${before}# ${title}` : all))
