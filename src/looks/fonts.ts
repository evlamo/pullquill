import { asset } from '../asset.ts'
import data from '../generated/fonts.json' with { type: 'json' }
import type { FontUse, LookId, Measure } from '../scene/types.ts'

interface FontFile { url: string; style: string; weight: string; stretch?: string; unicodeRange: string }
interface FontData { name: string; files: FontFile[]; cover: [number, number][] }
const FONTS = data as unknown as Record<string, FontData>

export const LOOK_FONTS: Record<LookId, string[]> = {
  marked: ['literata'],
  meet: ['caprasimo'],
  burn: ['im-fell-double-pica'],
  thorn: ['grenze', 'grenze-gotisch'],
  cold: ['big-shoulders'],
  porch: ['young-serif'],
  signal: ['martian-mono'],
}

export const fontNames = (): { key: string; name: string }[] => Object.entries(FONTS).map(([key, f]) => ({ key, name: f.name }))

export const family = (key: string) => `PQ ${key}`
export const fontCss = (f: FontUse, size: number): string => `${f.italic ? 'italic ' : ''}${f.weight} ${size}px "${family(f.family)}"`

/** Emoji and other small pictures. No face here has them, so the device draws them, and the words around them keep their lettering. */
const PICTURE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0e\ufe0f\u20e3\u{e0020}-\u{e007f}]/gu

/** True when every letter of the text exists in a face. */
export function hasLetters(key: string, text: string): boolean {
  const cover = FONTS[key]!.cover
  for (const ch of new Set(text.replace(PICTURE, ''))) {
    const p = ch.codePointAt(0)!
    if (p === 0x20 || p === 0xa0 || p === 0x202f) continue
    if (!cover.some(([a, b]) => p >= a && p <= b)) return false
  }
  return true
}

/** Literata has the letters some looks lack. Here it is as heavy as the face it stands in for. */
const LENT: Record<string, number> = { caprasimo: 900, 'im-fell-double-pica': 460, 'grenze-gotisch': 700, 'big-shoulders': 800 }
const checked = new Map<string, boolean>()

/** The face for one word or title: the look's own, or Literata where that one lacks a letter. */
export function faceWith(own: { family: string; weight: number }, text: string): { family: string; weight: number } {
  const key = `${own.family}|${text}`
  let has = own.family === 'literata' || checked.get(key)
  if (has === undefined) {
    if (checked.size > 20_000) checked.clear()
    checked.set(key, (has = hasLetters(own.family, text)))
  }
  return has ? own : { family: 'literata', weight: LENT[own.family] ?? 560 }
}

const loading = new Map<string, Promise<void>>()

/** Loads the exact files, on the page or in a worker. Nothing is measured until this has finished. */
export function loadFonts(keys: string[]): Promise<void> {
  return Promise.all([...new Set(keys)].map((key) => {
    let p = loading.get(key)
    if (!p) {
      p = Promise.all(FONTS[key]!.files.map(async (f) => {
        const face = new FontFace(family(key), `url(${asset(f.url)})`, {
          style: f.style, weight: f.weight, unicodeRange: f.unicodeRange, ...(f.stretch ? { stretch: f.stretch } : {}),
        })
        await face.load()
        const set = (globalThis as unknown as { fonts: FontFaceSet }).fonts ?? document.fonts
        set.add(face)
      })).then(() => undefined)
      p.catch(() => loading.delete(key))
      loading.set(key, p)
    }
    return p
  })).then(() => undefined)
}

/** In these faces a long dash is so short that it looks like a hyphen, so it is drawn wider by this much. */
export const LONG_DASH: Record<string, number> = { 'martian-mono': 2, 'young-serif': 1.6 }

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function canvasMeasure(ctx: Ctx): Measure {
  const seen = new Map<string, number>()
  return (text, font, size) => {
    const css = fontCss(font, size)
    const key = `${css}|${text}`
    let w = seen.get(key)
    if (w === undefined) {
      ctx.font = css
      ctx.fontKerning = 'normal'
      w = ctx.measureText(text).width
      const wide = LONG_DASH[font.family]
      if (wide) for (const ch of text) if (ch === '—') w += ctx.measureText(ch).width * (wide - 1)
      if (seen.size > 20_000) seen.clear()
      seen.set(key, w)
    }
    return w
  }
}
