import { Comp, Project } from './types'
import { compLength } from './doc'
import { FrameCache } from './render'
import { MediaStore, audioCtx } from './media'
import { collectCues, scheduleCues } from './audio'

export interface PlayOptions {
  from: number; loop: boolean; rate: number; range?: [number, number] | null
  width: number; height: number
  show: (bmp: ImageBitmap | null, frame: number) => void
  onStop: (frame: number) => void
}
/**
 * Real-time playback. The audio clock is the master when there is sound, so pictures follow the soundtrack:
 * if a frame isn't ready in time it is skipped rather than letting sound and picture drift apart.
 */
export class Player {
  playing = false
  stats = { shown: 0, late: 0 }
  private raf = 0
  private nodes: AudioBufferSourceNode[] = []
  private out: GainNode | null = null
  private token = 0
  private frame = 0
  private o: PlayOptions | null = null
  constructor(private cache: FrameCache, private media: MediaStore) {}

  async play(p: Project, comp: Comp, o: PlayOptions) {
    this.stop(true)
    const token = ++this.token
    this.o = o; this.playing = true; this.stats = { shown: 0, late: 0 }
    const a = o.range ? o.range[0] : 0, b = o.range ? o.range[1] : compLength(comp), len = Math.max(1, b - a)
    const start = o.from >= a && o.from < b - (o.loop ? 0 : 1) ? o.from : a
    this.frame = start
    const cues = collectCues(p, comp), ctx = cues.length ? audioCtx() : null
    if (ctx && ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))])
    await Promise.all(cues.map(q => p.media[q.mediaId] && this.media.ensure(p.media[q.mediaId])))
    // Buffer a little before starting so the first moments don't stutter.
    const pre = Math.min(len, Math.max(4, Math.round(p.fps * 0.35 * o.rate))), t0 = performance.now()
    for (let i = 0; i < pre && performance.now() - t0 < 700; i++) { if (token !== this.token) return; await this.cache.get(p, comp, a + ((start - a + i) % len), o.width, o.height) }
    if (token !== this.token) return

    const audio = ctx && ctx.state === 'running' ? ctx : null
    const now = audio ? () => audio.currentTime : () => performance.now() / 1000
    const lag = audio ? ((audio as any).outputLatency || audio.baseLatency || 0) : 0
    const spf = 1 / p.fps / o.rate, origin = now() + (audio ? 0.06 : 0) - (start - a) * spf
    let scheduled = 0 // loop passes already sent to the audio thread
    if (audio) { this.out = audio.createGain(); this.out.connect(audio.destination) }
    const schedule = () => {
      if (!audio || !this.out) return
      while ((o.loop || scheduled === 0) && now() > origin + scheduled * len * spf - 1) {
        const first = scheduled === 0
        const nodes = scheduleCues(audio, this.out, this.media, cues, p.fps, first ? start : a, b, origin + (first ? start - a : scheduled * len) * spf, o.rate)
        for (const n of nodes) n.onended = () => { this.nodes = this.nodes.filter(x => x !== n) }
        this.nodes.push(...nodes); scheduled++
      }
    }
    // Render ahead of the playhead.
    void (async () => {
      const ahead = Math.min(len, Math.max(8, Math.round(p.fps * 0.8)))
      let ready = -1
      while (token === this.token) {
        const cur = Math.floor((now() - origin) / spf)
        let i = Math.max(cur, ready)
        for (; i <= cur + ahead && token === this.token; i++) { if (!o.loop && i >= len) break; await this.cache.get(p, comp, a + (((i % len) + len) % len), o.width, o.height).catch(() => {}); if (Math.floor((now() - origin) / spf) > i + 1) i = Math.floor((now() - origin) / spf) }
        ready = i
        await new Promise(r => setTimeout(r, 8))
      }
    })()
    let last = -1
    const tick = () => {
      if (token !== this.token) return
      schedule()
      const n = Math.max(0, Math.floor((now() - lag - origin) / spf + 1e-6))
      if (!o.loop && n >= len) { this.frame = b - 1; this.stop(); return }
      if (n !== last) {
        const f = a + (n % len), bmp = this.cache.peek(this.cache.key(p, comp, f, o.width, o.height))
        if (last >= 0 && n > last + 1) this.stats.late += n - last - 1
        if (bmp) { this.stats.shown++; last = n; this.frame = f; o.show(bmp, f) }
      }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }
  stop(silent = false) {
    if (!this.playing) return
    this.token++; this.playing = false
    cancelAnimationFrame(this.raf)
    for (const n of this.nodes) { try { n.onended = null; n.stop() } catch { /* already ended */ } }
    this.nodes = []; this.out?.disconnect(); this.out = null
    if (!silent) this.o?.onStop(this.frame)
  }
}
