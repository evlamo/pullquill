import { create } from 'zustand'
import type { Format } from '../scene/types.ts'
import type { PieceKind } from '../store/model.ts'

/** What is open on screen right now. None of this is the author's work, so none of it is saved. */
interface Ui {
  /** The line being played, for each book. */
  line: Record<string, string>
  /** The piece open in Pieces and in Set, for each book. */
  piece: Record<string, string>
  work: { kind: PieceKind; format: Format }
  details: string | null
  /** Series the author has agreed to restyle, though some pieces were already downloaded. */
  restyle: Record<string, boolean>
  askRestyle: { seriesId: string; then: () => void } | null
  update: boolean
}

export const useUi = create<Ui>(() => ({ line: {}, piece: {}, work: { kind: 'line', format: 'video' }, details: null, restyle: {}, askRestyle: null, update: false }))
export const setUi = useUi.setState

export const pickLine = (bookId: string, id: string) => setUi((s) => ({ line: { ...s.line, [bookId]: id } }))
export const pickPiece = (bookId: string, id: string) => setUi((s) => ({ piece: { ...s.piece, [bookId]: id } }))
