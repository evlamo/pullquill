import { BlobSource, BufferTarget, CanvasSource, canEncodeVideo, Input, MP4, Mp4OutputFormat, Output, WEBM, WebMOutputFormat } from 'mediabunny'
import type { Ctx } from '../looks/fonts.ts'
import { loadFonts } from '../looks/fonts.ts'
import type { Picture } from '../looks/kit.ts'
import type { Scene } from '../scene/types.ts'
import { drawFrame, fontsFor, prepare } from './draw.ts'

export type VideoKind = 'mp4' | 'webm' | 'none'
export const FPS = 30
const BITRATE = 8_000_000

/** Asked once, when the app opens, so nobody finds out at the end. */
export async function checkVideo(): Promise<VideoKind> {
  if (typeof VideoEncoder === 'undefined') return 'none'
  const size = { width: 1080, height: 1920, bitrate: BITRATE, frameRate: FPS }
  try {
    if (await canEncodeVideo('avc', size)) return 'mp4'
    if (await canEncodeVideo('vp9', size)) return 'webm'
  } catch {
    // A browser that throws here can't be trusted with the real thing.
  }
  return 'none'
}

export const frameCount = (totalMs: number): number => Math.ceil((totalMs / 1000) * FPS)

export interface EncodeJob {
  scene: Scene
  covers: Record<string, Picture>
  kind: Exclude<VideoKind, 'none'>
  makeCanvas: (w: number, h: number) => OffscreenCanvas | HTMLCanvasElement
  progress: (done: number, of: number) => void
  stopped?: () => boolean
  /** On the page, hand control back often so buttons keep working. */
  breathe?: boolean
}

/** Draws every frame and writes the file. Runs in a worker, or on the page where a worker can't. */
export async function encode(job: EncodeJob): Promise<ArrayBuffer> {
  await loadFonts(fontsFor(job.scene))
  const canvas = job.makeCanvas(2, 2)
  const ctx = canvas.getContext('2d', { alpha: false }) as Ctx
  const p = prepare(job.scene, { canvas: job.makeCanvas, covers: job.covers }, ctx)
  canvas.width = p.frame.w
  canvas.height = p.frame.h
  const target = new BufferTarget()
  const output = new Output({ format: job.kind === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target })
  const source = new CanvasSource(canvas, { codec: job.kind === 'mp4' ? 'avc' : 'vp9', bitrate: BITRATE, keyFrameInterval: 2 })
  output.addVideoTrack(source, { frameRate: FPS })
  await output.start()
  const frames = frameCount(p.total)
  try {
    for (let n = 0; n < frames; n++) {
      if (job.stopped?.()) throw new Error('stopped')
      drawFrame(ctx, p, (n * 1000) / FPS)
      await source.add(n / FPS, 1 / FPS)
      if (n % 5 === 0) job.progress(n, frames)
      if (job.breathe && n % 2 === 0) await new Promise((r) => setTimeout(r, 0))
    }
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => undefined)
    throw e
  }
  job.progress(frames, frames)
  if (!target.buffer) throw new Error('The file came out empty.')
  return target.buffer
}

/** Opens the finished file again and checks it, before the author ever sees it. */
export async function inspectVideo(blob: Blob): Promise<{ width: number; height: number; seconds: number; frames: number; audio: boolean }> {
  const input = new Input({ source: new BlobSource(blob), formats: [MP4, WEBM] })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('No picture in the file.')
    const stats = await track.computePacketStats()
    return {
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      seconds: await track.computeDuration(),
      frames: stats.packetCount,
      audio: (await input.getPrimaryAudioTrack()) !== null,
    }
  } finally {
    input.dispose()
  }
}
