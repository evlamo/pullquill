import type { Scene } from '../scene/types.ts'
import { encode } from './encode.ts'

export interface WorkerJob { scene: Scene; covers: Record<string, ImageBitmap>; kind: 'mp4' | 'webm' }
export type WorkerNews =
  | { type: 'progress'; done: number; of: number }
  | { type: 'done'; buffer: ArrayBuffer }
  | { type: 'failed'; message: string; early: boolean }

const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerJob>) => void) | null; postMessage(m: WorkerNews, t?: Transferable[]): void }

scope.onmessage = async ({ data }) => {
  let drawn = 0
  try {
    if (typeof OffscreenCanvas === 'undefined' || typeof FontFace === 'undefined' || !(self as unknown as { fonts?: unknown }).fonts) throw new Error('This worker can’t draw words.')
    const buffer = await encode({
      ...data,
      makeCanvas: (w, h) => new OffscreenCanvas(w, h),
      progress: (done, of) => { drawn = done; scope.postMessage({ type: 'progress', done, of }) },
    })
    scope.postMessage({ type: 'done', buffer }, [buffer])
  } catch (e) {
    scope.postMessage({ type: 'failed', message: e instanceof Error ? e.message : String(e), early: drawn < 10 })
  }
}
