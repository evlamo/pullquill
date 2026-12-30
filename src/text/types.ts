/** One paragraph. Once a book is opened these are frozen: the book is never edited. */
export interface Para {
  t: string
  /** Italic ranges inside t. */
  i?: [number, number][]
  /** A chapter heading. */
  h?: boolean
}

export interface Chapter {
  id: string
  title: string
  /** Index of its first paragraph. */
  start: number
  /** "other" is front and back matter: it can be read, but is not counted as story. */
  kind: 'story' | 'other'
}

export interface BookText {
  paras: Para[]
  chapters: Chapter[]
}

export interface Opened {
  text: BookText
  title?: string
  author?: string
  cover?: { bytes: Uint8Array; type: string }
  notes: string[]
}

/** A plain message for the author. Nothing is changed when one is thrown. */
export class OpenError extends Error {}
