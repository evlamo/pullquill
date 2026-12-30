import { loadFonts, type Ctx } from '../looks/fonts.ts'
import type { Picture } from '../looks/kit.ts'
import type { Scene } from '../scene/types.ts'
import { TOO_LONG_MS } from '../scene/words.ts'
import { drawStill, fontsFor, placedWords, prepare } from './draw.ts'
import { encode, FPS, frameCount, inspectVideo, type VideoKind } from './encode.ts'
import type { WorkerJob, WorkerNews } from './worker.ts'

export interface Made { name: string; blob: Blob }

export interface MakeOptions {
  covers: Record<string, Picture>
  /** What each line must read, letter for letter. Checked against what the layout placed. */
  expect: { lineId?: string; text: string }[]
  video: VideoKind
  progress: (part: number) => void
  signal: AbortSignal
}

export class Stopped extends Error {}

const pageCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** Makes the files for one piece. Names are added later. */
export async function makePiece(s: Scene, o: MakeOptions): Promise<Made[]> {
  if (!s.cards.length) throw new Error('There are no words in this piece yet.')
  await loadFonts(fontsFor(s))
  const canvas = pageCanvas(2, 2)
  const ctx = canvas.getContext('2d', { alpha: false })! as Ctx
  const p = prepare(s, { canvas: pageCanvas, covers: o.covers }, ctx)
  for (const e of o.expect) {
    if (placedWords(p, e.lineId) !== e.text) throw new Error('The words on screen don’t match your book, so nothing was saved. Remove this line and mark it again.')
  }
  if (o.signal.aborted) throw new Stopped()

  if (s.format !== 'video') {
    canvas.width = p.frame.w
    canvas.height = p.frame.h
    const out: Made[] = []
    for (let k = 0; k < p.cards.length; k++) {
      if (o.signal.aborted) throw new Stopped()
      drawStill(ctx, p, k)
      const blob = await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be saved.'))), 'image/png'))
      out.push({ name: `${String(k + 1).padStart(2, '0')}.png`, blob })
      o.progress((k + 1) / p.cards.length)
    }
    canvas.width = canvas.height = 1
    return out
  }

  if (o.video === 'none') throw new Error('This browser can’t make video. Carousels and graphics still work.')
  if (p.total > TOO_LONG_MS) throw new Error('This would run over 60 seconds. Make a carousel from it, or choose a shorter line.')
  const kind = o.video
  const buffer = await inWorker(s, kind, o)
  const blob = new Blob([buffer], { type: kind === 'mp4' ? 'video/mp4' : 'video/webm' })
  const seen = await inspectVideo(blob)
  const frames = frameCount(p.total)
  if (seen.width !== p.frame.w || seen.height !== p.frame.h || seen.frames !== frames || Math.abs(seen.seconds - frames / FPS) > 0.2) {
    throw new Error('The finished file did not pass our check, so it was not saved. Try again.')
  }
  return [{ name: `video.${kind}`, blob }]
}

async function inWorker(scene: Scene, kind: 'mp4' | 'webm', o: MakeOptions): Promise<ArrayBuffer> {
  const onPage = () => encode({ scene, covers: o.covers, kind, makeCanvas: pageCanvas, breathe: true, stopped: () => o.signal.aborted, progress: (d, of) => o.progress(d / of) })
    .catch((e: unknown) => { throw o.signal.aborted ? new Stopped() : e })
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return onPage()
  const covers: Record<string, ImageBitmap> = {}
  for (const [k, c] of Object.entries(o.covers)) covers[k] = await createImageBitmap(c as ImageBitmapSource)
  // One worker for each file, closed when done, so memory never builds up over a long set.
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<ArrayBuffer>((done, fail) => {
      const stop = () => fail(new Stopped())
      if (o.signal.aborted) return stop()
      o.signal.addEventListener('abort', stop, { once: true })
      worker.onerror = (e) => { e.preventDefault(); fail(Object.assign(new Error('worker'), { early: true })) }
      worker.onmessage = ({ data }: MessageEvent<WorkerNews>) => {
        if (data.type === 'progress') o.progress(data.done / data.of)
        else if (data.type === 'done') done(data.buffer)
        else fail(Object.assign(new Error(data.message), { early: data.early }))
      }
      worker.postMessage({ scene, covers, kind } satisfies WorkerJob, Object.values(covers))
    })
  } catch (e) {
    if (e instanceof Stopped) throw e
    if ((e as { early?: boolean }).early) return await onPage()
    throw e
  } finally {
    worker.terminate()
  }
}
