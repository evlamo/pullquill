export type SizeId = 'story' | 'feed' | 'square' | 'wide'
export type LookId = 'marked' | 'meet' | 'burn' | 'thorn' | 'cold' | 'porch' | 'signal'
export type Step = 0 | 1 | 2
export type Place = 'upper' | 'middle' | 'lower'
export type Format = 'video' | 'carousel' | 'graphic'

export interface Rect { x: number; y: number; w: number; h: number }

export interface Frame {
  w: number
  h: number
  /** Words never leave this area. */
  safe: Rect
  min: number
  max: number
}

/** 1080 x 1920 keeps clear of the buttons that apps lay over a video. The figures are our own cautious reading. */
export const FRAMES: Record<SizeId, Frame> = {
  story: { w: 1080, h: 1920, safe: { x: 120, y: 200, w: 840, h: 1300 }, min: 64, max: 168 },
  feed: { w: 1080, h: 1350, safe: { x: 96, y: 100, w: 888, h: 1150 }, min: 48, max: 160 },
  square: { w: 1080, h: 1080, safe: { x: 90, y: 80, w: 900, h: 920 }, min: 40, max: 148 },
  wide: { w: 1200, h: 628, safe: { x: 80, y: 48, w: 1040, h: 532 }, min: 30, max: 108 },
}

export interface Seg { t: string; i: boolean }

/** One word, or a part of one after a hyphen or long dash. */
export interface Tok {
  text: string
  segs: Seg[]
  /** A space comes before it. */
  space: boolean
  /** Must begin a new row, as a trope in a list does. */
  row?: boolean
  /** Stressed: in the look's second face, or in a color or with a line of its own. */
  key?: boolean
}

export type CardSpec =
  | { kind: 'words'; toks: Tok[]; lineId?: string; side?: 'left' | 'right'; foot?: string[] }
  | { kind: 'end'; title: string; pen: string; note: string; cover?: string; number?: string }
  | { kind: 'cover'; title: string; label: string; cover?: string }
  | { kind: 'shelf'; title: string; pen: string; books: { title: string; cover?: string }[]; note: string }

export interface LookSettings {
  lettering: Step
  pace: Step
  place: Place
  ground: number
  /** The app moved the words for variety. They then stay nearer the middle than where the author puts them by hand. */
  varied?: boolean
}

/** Everything needed to draw one piece. Plain data, so it can be handed to a worker. */
export interface Scene {
  format: Format
  size: SizeId
  look: LookId
  settings: LookSettings
  accent: string | null
  /** Another color of the same cover, clearly different from the first. */
  second?: string
  seed: number
  credit: boolean
  cards: CardSpec[]
  /** The printed words around the line, for the look that shows the page. */
  around: { before: string; after: string }
}

export interface FontUse { family: string; weight: number; italic: boolean }

export interface Run {
  text: string
  x: number
  y: number
  w: number
  size: number
  font: FontUse
  /** Italic words are underlined when the face has no italic. */
  underline: boolean
  tok: number
}

export interface Row { x: number; y: number; w: number; first: number; last: number }

export interface Block {
  size: number
  lineHeight: number
  runs: Run[]
  rows: Row[]
  box: Rect
}

export type Measure = (text: string, font: FontUse, size: number) => number
