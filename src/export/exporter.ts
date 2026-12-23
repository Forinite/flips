/** Turns a timeline into files. Every format draws through paintFrame(), so editor-only elements can't leak in. */
import { BlobSource, BufferTarget, AudioBufferSource, CanvasSource, EncodedPacketSink, EncodedVideoPacketSource, Input, ALL_FORMATS, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeAudio, canEncodeVideo } from 'mediabunny'
import { registerAacEncoder } from '@mediabunny/aac-encoder'
import { Zip, ZipPassThrough } from 'fflate'
import encoderUrl from 'h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js?url'
import { Comp, Project } from '../engine/types'
import { paintFrame } from '../engine/render'
import { mixdown } from '../engine/audio'
import { ctx2d, makeCanvas } from '../engine/surface'
import { media, renderer } from '../state/editor'
import { safeName } from '../platform'

export type Format = 'mp4' | 'webm' | 'gif' | 'png' | 'sprite'
export interface ExportOptions {
  format: Format; name: string
  width: number; height: number; fps: number
  from: number; to: number              // project frames, end exclusive
  quality: number                        // 0…1
  effort: 'fast' | 'balanced' | 'small'  // compression
  audio: boolean
  transparent: boolean
  loop: boolean; colors: number          // gif
  columns: number; padding: number; order: 'rows' | 'columns'; unique: boolean // sprite sheet
}
export interface Report { done: number; total: number; label: string }
export class Cancelled extends Error { constructor() { super('Cancelled') } }
const breathe = () => new Promise<void>(r => setTimeout(r))
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** Output frames → the project frame each one shows. */
export function plan(p: Project, o: Pick<ExportOptions, 'from' | 'to' | 'fps'>): number[] {
  const n = Math.max(1, Math.round((o.to - o.from) / p.fps * o.fps))
  return Array.from({ length: n }, (_, i) => Math.min(o.to - 1, o.from + Math.floor(i * p.fps / o.fps + 1e-6)))
}
/** Consecutive output frames that show the same picture. */
export function runs(p: Project, comp: Comp, frames: number[]): { frame: number; count: number }[] {
  const out: { frame: number; count: number }[] = []
  let last = ''
  for (const f of frames) { const s = renderer.signature(p, comp, f); if (s === last) out[out.length - 1].count++; else { out.push({ frame: f, count: 1 }); last = s } }
  return out
}
export const videoBitrate = (o: Pick<ExportOptions, 'width' | 'height' | 'fps' | 'quality' | 'effort'>) =>
  Math.round(o.width * o.height * Math.min(60, Math.max(10, o.fps)) * (0.03 + 0.17 * o.quality * o.quality) * (o.effort === 'small' ? 0.6 : o.effort === 'fast' ? 1.25 : 1)) + 80000

export async function runExport(p: Project, comp: Comp, o: ExportOptions, report: (r: Report) => void, signal: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const check = () => { if (signal.aborted) throw new Cancelled() }
  const w = o.format === 'mp4' || o.format === 'webm' ? even(o.width) : Math.round(o.width), h = o.format === 'mp4' || o.format === 'webm' ? even(o.height) : Math.round(o.height)
  const frames = plan(p, o), name = safeName(o.name), cv = makeCanvas(w, h), g = ctx2d(cv, o.format === 'gif')
  const draw = async (f: number) => { await renderer.prepare(p, comp, f); g.imageSmoothingQuality = 'high'; paintFrame(renderer, g, p, comp, f, w, h, !o.transparent) }

  if (o.format === 'mp4' || o.format === 'webm') {
    const sound = o.audio ? await mixdown(p, comp, media, o.from, o.to) : null
    check()
    const alpha = o.format === 'webm' && o.transparent, bitrate = videoBitrate({ ...o, width: w, height: h })
    // MP4 has no transparency, so there is always a solid colour behind the art.
    const paintOpaque = async (f: number) => {
      await draw(f)
      if (!alpha) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = p.background.transparent || !p.background.visible ? '#ffffff' : p.background.color; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over' }
    }
    const native = o.format === 'webm' || await canEncodeVideo('avc', { width: w, height: h, bitrate } as any).catch(() => false)
    const out = new Output({ format: o.format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() })
    let track2: AudioBufferSource | null = null
    const addSound = async () => {
      if (!sound) return
      const codec = o.format === 'mp4' ? 'aac' as const : 'opus' as const
      if (codec === 'aac' && !(await canEncodeAudio('aac').catch(() => false))) registerAacEncoder()
      track2 = new AudioBufferSource({ codec, bitrate: Math.round(96000 + 128000 * o.quality) } as any); out.addAudioTrack(track2)
    }
    if (native) {
      const codec = o.format === 'mp4' ? 'avc' as const : (await canEncodeVideo('vp9', { width: w, height: h } as any).catch(() => false)) ? 'vp9' as const : 'vp8' as const
      const src = new CanvasSource(cv, { codec, bitrate, keyFrameInterval: 2, latencyMode: o.effort === 'fast' ? 'realtime' : 'quality', ...(alpha ? { alpha: 'keep' } : {}) } as any)
      out.addVideoTrack(src, { frameRate: o.fps })
      await addSound(); await out.start()
      try {
        let last = ''
        for (let i = 0; i < frames.length; i++) {
          check()
          const s = renderer.signature(p, comp, frames[i])
          if (s !== last) { await paintOpaque(frames[i]); last = s }
          await src.add(i / o.fps, 1 / o.fps)
          report({ done: i + 1, total: frames.length, label: 'Encoding video' })
          if (i % 4 === 0) await breathe()
        }
        report({ done: frames.length, total: frames.length, label: sound ? 'Adding sound' : 'Finishing' })
        if (sound) await (track2 as unknown as AudioBufferSource).add(sound)
        await out.finalize()
      } catch (e) { await out.cancel().catch(() => {}); throw e }
    } else {
      // No H.264 encoder on this device: use the bundled software encoder, then add the soundtrack.
      const enc = await (await softwareEncoder()).createH264MP4Encoder()
      enc.width = w; enc.height = h; enc.frameRate = o.fps; enc.quantizationParameter = Math.round(40 - 24 * o.quality) + (o.effort === 'small' ? 4 : 0); enc.speed = o.effort === 'fast' ? 9 : o.effort === 'small' ? 2 : 5; enc.groupOfPictures = Math.max(10, o.fps * 2)
      enc.initialize()
      let bytes: Uint8Array<ArrayBuffer>
      try {
        let last = '', px: Uint8ClampedArray | null = null
        for (let i = 0; i < frames.length; i++) {
          check()
          const s = renderer.signature(p, comp, frames[i])
          if (s !== last || !px) { await paintOpaque(frames[i]); px = g.getImageData(0, 0, w, h).data; last = s }
          enc.addFrameRgba(px)
          report({ done: i + 1, total: frames.length, label: 'Encoding video' }); await breathe()
        }
        enc.finalize(); bytes = enc.FS.readFile(enc.outputFilename).slice()
      } finally { enc.delete() }
      if (!sound) return { blob: new Blob([bytes], { type: 'video/mp4' }), name: `${name}.mp4` }
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([bytes])) }), track = (await input.getPrimaryVideoTrack())!, cfg = (await track.getDecoderConfig())!
      const src = new EncodedVideoPacketSource('avc'); out.addVideoTrack(src, { frameRate: o.fps })
      await addSound(); await out.start()
      let first = true
      for await (const k of new EncodedPacketSink(track).packets()) { await src.add(k, first ? { decoderConfig: cfg } as any : undefined); first = false }
      await (track2 as unknown as AudioBufferSource).add(sound); await out.finalize()
    }
    return { blob: new Blob([(out.target as BufferTarget).buffer!], { type: `video/${o.format}` }), name: `${name}.${o.format}` }
  }

  if (o.format === 'gif') {
    const w8 = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' }), list = runs(p, comp, frames)
    try {
      w8.postMessage({ type: 'start' })
      const step = 100 / o.fps // GIF time runs in hundredths of a second: carry the rounding so the total stays right
      let t = 0, shown = 0
      for (let i = 0; i < list.length; i++) {
        check()
        await draw(list[i].frame)
        const px = g.getImageData(0, 0, w, h).data.buffer
        t += list[i].count * step
        const delay = Math.max(2, Math.round(t) - shown); shown += delay
        const ack = new Promise<void>((ok, no) => { w8.onmessage = () => ok(); w8.onerror = e => no(new Error(e.message)) })
        w8.postMessage({ type: 'frame', pixels: px, w, h, delay: delay * 10, transparent: o.transparent, repeat: o.loop ? 0 : -1, colors: o.colors }, [px])
        await ack
        report({ done: i + 1, total: list.length, label: 'Building GIF' })
      }
      const bytes = await new Promise<Uint8Array<ArrayBuffer>>((ok, no) => { w8.onmessage = e => { if (e.data.type === 'done') ok(e.data.bytes) }; w8.onerror = e => no(new Error(e.message)); w8.postMessage({ type: 'end' }) })
      return { blob: new Blob([bytes], { type: 'image/gif' }), name: `${name}.gif` }
    } finally { w8.terminate() }
  }

  const parts: BlobPart[] = [], zip = new Zip((err, data) => { if (err) throw err; parts.push(data as Uint8Array<ArrayBuffer>) })
  const add = async (file: string, b: Blob | string) => { const f = new ZipPassThrough(file); zip.add(f); f.push(typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(await b.arrayBuffer()), true) }
  if (o.format === 'png') {
    const pad = Math.max(4, String(frames.length).length)
    let last = '', png: Blob | null = null
    for (let i = 0; i < frames.length; i++) {
      check()
      const s = renderer.signature(p, comp, frames[i])
      if (s !== last || !png) { await draw(frames[i]); png = await cv.convertToBlob({ type: 'image/png' }); last = s }
      await add(`${name}_${String(i + 1).padStart(pad, '0')}.png`, png)
      report({ done: i + 1, total: frames.length, label: 'Saving images' })
    }
    zip.end()
    return { blob: new Blob(parts, { type: 'application/zip' }), name: `${name} PNG sequence.zip` }
  }

  // sprite sheet
  const cells = o.unique ? runs(p, comp, frames) : frames.map(f => ({ frame: f, count: 1 })), { cols, rows, W, H } = sheetSize(cells.length, w, h, o)
  if (W > 16384 || H > 16384 || W * H > 200e6) throw new Error(`The sheet would be ${W} × ${H} pixels, which is too large. Use a smaller cell size or fewer frames.`)
  const sheet = makeCanvas(W, H), q = ctx2d(sheet), meta: any[] = []
  if (!o.transparent) { q.fillStyle = p.background.transparent || !p.background.visible ? '#ffffff' : p.background.color; q.fillRect(0, 0, W, H) }
  for (let i = 0; i < cells.length; i++) {
    check()
    const c = o.order === 'rows' ? i % cols : Math.floor(i / rows), r = o.order === 'rows' ? Math.floor(i / cols) : i % rows, x = o.padding + c * (w + o.padding), y = o.padding + r * (h + o.padding)
    await draw(cells[i].frame); q.drawImage(cv, x, y)
    meta.push({ index: i, x, y, w, h, frame: cells[i].frame + 1, durationMs: Math.round(cells[i].count / o.fps * 1000) })
    report({ done: i + 1, total: cells.length, label: 'Placing frames' })
    if (i % 4 === 0) await breathe()
  }
  const type = o.quality >= 0.99 ? 'image/png' : 'image/webp', img = `${name}.${type === 'image/png' ? 'png' : 'webp'}`
  await add(img, await sheet.convertToBlob({ type, quality: 0.5 + o.quality * 0.5 }))
  await add(`${name}.json`, JSON.stringify({ image: img, width: W, height: H, columns: cols, rows, cell: { w, h }, padding: o.padding, order: o.order, fps: o.fps, loop: o.loop, frames: meta }, null, 2))
  zip.end()
  return { blob: new Blob(parts, { type: 'application/zip' }), name: `${name} sprite sheet.zip` }
}
/** The encoder is published as a classic script that defines a global, so it is loaded as one. */
let hme: Promise<any> | null = null
const softwareEncoder = () => (hme ??= new Promise((ok, no) => {
  const el = document.createElement('script')
  el.src = encoderUrl; el.onload = () => ok((window as any).HME); el.onerror = () => { hme = null; no(new Error('The video encoder could not be loaded.')) }
  document.head.append(el)
}))
export function sheetSize(n: number, w: number, h: number, o: { columns: number; padding: number }) {
  const cols = Math.max(1, Math.min(o.columns, n)), rows = Math.ceil(n / cols)
  return { cols, rows, W: cols * (w + o.padding) + o.padding, H: rows * (h + o.padding) + o.padding }
}
/** Estimates the result from a few encoded sample frames. */
export async function estimate(p: Project, comp: Comp, o: ExportOptions): Promise<number> {
  const frames = plan(p, o), secs = frames.length / o.fps
  if (o.format === 'mp4' || o.format === 'webm') { const still = runs(p, comp, frames).length / frames.length; return videoBitrate(o) / 8 * secs * (0.15 + 0.6 * still) + (o.audio ? secs * 20000 : 0) }
  const list = o.format === 'png' || !o.unique && o.format === 'sprite' ? frames.map(f => ({ frame: f, count: 1 })) : runs(p, comp, frames), k = Math.min(1, 480 / Math.max(o.width, o.height)), w = Math.max(1, Math.round(o.width * k)), h = Math.max(1, Math.round(o.height * k))
  let sum = 0
  const picks = [...new Set([0, Math.floor(list.length / 2), list.length - 1])]
  for (const i of picks) { const c = makeCanvas(w, h); await renderer.prepare(p, comp, list[i].frame); paintFrame(renderer, ctx2d(c), p, comp, list[i].frame, w, h, !o.transparent); sum += (await c.convertToBlob({ type: 'image/png' })).size }
  return sum / picks.length / Math.pow(k, 1.4) * list.length * (o.format === 'gif' ? 0.7 : 1)
}
