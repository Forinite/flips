import { ALL_FORMATS, BlobSource, CanvasSink, Input, WrappedCanvas } from 'mediabunny'
import { ID, MediaMeta, uid } from './types'

let actx: AudioContext | null = null
export const audioCtx = () => (actx ??= new AudioContext({ latencyHint: 'interactive' }))

/** Reads a video by timestamp. Sequential requests reuse one decoder run, so playback and scrubbing forward are cheap. */
export class VideoReader {
  private sink: CanvasSink | null = null
  private iter: AsyncGenerator<WrappedCanvas, void, unknown> | null = null
  private cur: WrappedCanvas | null = null
  private next: WrappedCanvas | null = null
  private lock: Promise<unknown> = Promise.resolve()
  private cache = new Map<number, ImageBitmap>()
  private el: HTMLVideoElement | null = null
  width = 0; height = 0; duration = 0
  constructor(private blob: Blob) {}

  async open(): Promise<this> {
    try {
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(this.blob) })
      const track = await input.getPrimaryVideoTrack()
      if (!track || !(await track.canDecode())) throw new Error('undecodable')
      this.width = (track as any).displayWidth ?? await (track as any).getDisplayWidth(); this.height = (track as any).displayHeight ?? await (track as any).getDisplayHeight()
      this.duration = await input.computeDuration()
      const k = Math.min(1, 1920 / Math.max(this.width, this.height))
      this.sink = new CanvasSink(track, { poolSize: 0, width: Math.round(this.width * k), height: Math.round(this.height * k), fit: 'fill', alpha: true })
    } catch {
      // Formats the frame-accurate decoder can't open may still play in a regular video element.
      const v = document.createElement('video')
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(this.blob)
      await new Promise<void>((ok, no) => { v.onloadeddata = () => ok(); v.onerror = () => no(new Error('This video format is not supported on this device.')) })
      this.el = v; this.width = v.videoWidth; this.height = v.videoHeight; this.duration = v.duration
    }
    return this
  }
  private key = (t: number) => Math.round(t * 1000)
  peek(t: number) { return this.cache.get(this.key(t)) ?? null }

  frame(t: number): Promise<ImageBitmap | null> {
    const hit = this.peek(t)
    if (hit) return Promise.resolve(hit)
    const run = this.lock.then(() => this.read(t))
    this.lock = run.catch(() => {})
    return run
  }
  private async read(t: number): Promise<ImageBitmap | null> {
    const hit = this.peek(t)
    if (hit) return hit
    let bmp: ImageBitmap | null = null
    if (this.el) {
      const v = this.el, want = Math.min(t, Math.max(0, this.duration - 0.01))
      if (Math.abs(v.currentTime - want) > 0.001) { await new Promise<void>(ok => { v.onseeked = () => ok(); v.currentTime = want }) }
      bmp = await createImageBitmap(v)
    } else if (this.sink) {
      const e = 0.0005
      if (!this.iter || !this.cur || t + e < this.cur.timestamp || t > this.cur.timestamp + 1.5) {
        await this.iter?.return()
        this.iter = this.sink.canvases(Math.max(0, t))
        this.cur = (await this.iter.next()).value ?? await this.sink.getCanvas(t)
        this.next = this.cur ? (await this.iter.next()).value ?? null : null
      }
      while (this.next && this.next.timestamp <= t + e) { this.cur = this.next; this.next = (await this.iter!.next()).value ?? null }
      if (this.cur) bmp = await createImageBitmap(this.cur.canvas as OffscreenCanvas)
    }
    if (bmp) {
      this.cache.set(this.key(t), bmp)
      while (this.cache.size > 48) { const k = this.cache.keys().next().value!; this.cache.delete(k) }
    }
    return bmp
  }
  close() { void this.iter?.return(); this.iter = null; this.cache.clear(); if (this.el) { URL.revokeObjectURL(this.el.src); this.el.src = '' } }
}

export interface Loaded { blob: Blob; bitmap?: ImageBitmap; audio?: AudioBuffer | null; peaks?: Float32Array; reader?: VideoReader }
export const PEAKS_PER_SEC = 100

function computePeaks(b: AudioBuffer): Float32Array {
  const n = Math.max(1, Math.ceil(b.duration * PEAKS_PER_SEC)), step = b.sampleRate / PEAKS_PER_SEC, out = new Float32Array(n)
  for (let ch = 0; ch < Math.min(2, b.numberOfChannels); ch++) {
    const d = b.getChannelData(ch)
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * step), z = Math.min(d.length, Math.floor((i + 1) * step))
      let m = 0
      for (let j = a; j < z; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v }
      if (m > out[i]) out[i] = m
    }
  }
  return out
}

export class MediaStore {
  items = new Map<ID, Loaded>()
  private jobs = new Map<ID, Promise<Loaded | null>>()
  fetchBlob: (id: ID) => Promise<Blob | null> = async () => null
  onReady: () => void = () => {}

  reset() { for (const i of this.items.values()) { i.reader?.close(); i.bitmap?.close() } this.items.clear(); this.jobs.clear() }
  get(id: ID) { return this.items.get(id) }

  ensure(meta: MediaMeta): Promise<Loaded | null> {
    const hit = this.items.get(meta.id)
    if (hit) return Promise.resolve(hit)
    let job = this.jobs.get(meta.id)
    if (!job) {
      job = (async () => {
        const blob = await this.fetchBlob(meta.id)
        if (!blob) return null
        const l = await this.decode(blob, meta.type)
        this.items.set(meta.id, l); this.jobs.delete(meta.id); this.onReady()
        return l
      })().catch(() => null)
      this.jobs.set(meta.id, job)
    }
    return job
  }
  private async decode(blob: Blob, type: MediaMeta['type']): Promise<Loaded> {
    if (type === 'image') return { blob, bitmap: await createImageBitmap(blob) }
    const audio = async () => { try { return await audioCtx().decodeAudioData(await blob.arrayBuffer()) } catch { return null } }
    if (type === 'audio') {
      const a = await audio()
      if (!a) throw new Error('This audio file could not be read. Try MP3, WAV or M4A.')
      return { blob, audio: a, peaks: computePeaks(a) }
    }
    const reader = await new VideoReader(blob).open()
    const a = blob.size < 400e6 ? await audio() : null
    return { blob, reader, audio: a, peaks: a ? computePeaks(a) : undefined }
  }

  /** Decodes a new file and registers it. Throws a readable error when the file can't be used. */
  async add(blob: Blob, name: string, type: MediaMeta['type'], id = uid('m')): Promise<MediaMeta> {
    let l: Loaded
    try { l = await this.decode(blob, type) } catch (e) {
      throw new Error(e instanceof Error && /format|could not/.test(e.message) ? e.message : `"${name}" could not be read. The file may be damaged or in an unsupported format.`)
    }
    this.items.set(id, l)
    const m: MediaMeta = { id, type, name, mime: blob.type, size: blob.size }
    if (l.bitmap) { m.width = l.bitmap.width; m.height = l.bitmap.height }
    if (l.reader) { m.width = l.reader.width; m.height = l.reader.height; m.duration = l.reader.duration; m.hasAudio = !!l.audio }
    if (type === 'audio') m.duration = l.audio!.duration
    return m
  }
}
export function fileType(f: { type: string; name: string }): MediaMeta['type'] | null {
  if (f.type.startsWith('image/')) return 'image'
  if (f.type.startsWith('audio/')) return 'audio'
  if (f.type.startsWith('video/')) return 'video'
  const e = f.name.split('.').pop()?.toLowerCase() ?? ''
  if (/^(png|jpe?g|webp|gif|bmp|avif|svg)$/.test(e)) return 'image'
  if (/^(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/.test(e)) return 'audio'
  if (/^(mp4|mov|webm|mkv|m4v|avi|ogv)$/.test(e)) return 'video'
  return null
}
