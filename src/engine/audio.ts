import { Clip, Comp, ID, Project } from './types'
import { compLength } from './doc'
import { MediaStore, audioCtx } from './media'

/** One audible piece of sound, in frames relative to the start of the timeline being played. */
export interface Cue { clip: ID; mediaId: ID; start: number; dur: number; offset: number; gain: number; fadeIn: number; fadeOut: number }

/** Flattens a timeline and everything nested inside it into a list of cues. */
export function collectCues(p: Project, comp: Comp, seen: ID[] = []): Cue[] {
  if (seen.includes(comp.id)) return []
  const out: Cue[] = []
  for (const t of comp.tracks) {
    if (t.muted) continue
    for (const c of t.clips) {
      if (c.muted || c.volume <= 0) continue
      if (c.kind === 'audio' || (c.kind === 'video' && p.media[c.mediaId!]?.hasAudio))
        out.push({ clip: c.id, mediaId: c.mediaId!, start: c.start, dur: c.dur, offset: c.offset, gain: c.volume, fadeIn: c.fadeIn ?? 0, fadeOut: c.fadeOut ?? 0 })
      else if (c.kind === 'group') {
        const sub = p.comps[c.compId!]
        if (!sub) continue
        const len = compLength(sub), inner = collectCues(p, sub, [...seen, comp.id])
        if (!inner.length) continue
        const passes = c.loop === 'loop' ? Math.ceil((c.dur + c.offset) / len) : 1
        for (let n = 0; n < passes; n++) for (const q of inner) {
          // Sound may outlast the pictures inside a group; a looping group cuts it at the loop point.
          const cap = c.loop === 'loop' ? Math.min(q.dur, len - q.start) : q.dur
          const s = q.start + n * len - c.offset, a = Math.max(0, s), e = Math.min(c.dur, s + cap)
          if (e > a) out.push({ ...q, clip: c.id, start: c.start + a, dur: e - a, offset: q.offset + a - s, gain: q.gain * c.volume, fadeIn: a > s ? 0 : q.fadeIn, fadeOut: e < s + cap ? 0 : q.fadeOut })
        }
      }
    }
  }
  return out
}

/** Schedules cues on any audio context. `from` and `to` are frames; `at` is the context time of `from`. */
export function scheduleCues(ctx: BaseAudioContext, dest: AudioNode, media: MediaStore, cues: Cue[], fps: number, from: number, to: number, at: number, rate = 1): AudioBufferSourceNode[] {
  const nodes: AudioBufferSourceNode[] = []
  for (const q of cues) {
    const buf = media.get(q.mediaId)?.audio
    if (!buf) continue
    const s = Math.max(q.start, from), e = Math.min(q.start + q.dur, to)
    const offset = (q.offset + s - q.start) / fps, len = Math.min((e - s) / fps, buf.duration - offset)
    if (e <= s || len <= 0) continue
    const n = ctx.createBufferSource(), g = ctx.createGain(), t0 = at + (s - from) / fps / rate, sec = (f: number) => f / fps / rate
    n.buffer = buf; n.playbackRate.value = rate
    const into = s - q.start, left = q.start + q.dur - e
    g.gain.setValueAtTime(q.fadeIn > into ? q.gain * into / q.fadeIn : q.gain, t0)
    if (q.fadeIn > into) g.gain.linearRampToValueAtTime(q.gain, t0 + sec(q.fadeIn - into))
    if (q.fadeOut > left) {
      const fs = Math.max(s, q.start + q.dur - q.fadeOut)
      g.gain.setValueAtTime(q.gain, t0 + sec(fs - s)); g.gain.linearRampToValueAtTime(q.gain * left / q.fadeOut, t0 + sec(e - s))
    }
    n.connect(g).connect(dest); n.start(t0, offset, len); nodes.push(n)
  }
  return nodes
}

/** Renders the soundtrack of a frame range. Null when it is silent. */
export async function mixdown(p: Project, comp: Comp, media: MediaStore, from: number, to: number, sampleRate = 48000): Promise<AudioBuffer | null> {
  const cues = collectCues(p, comp).filter(q => q.start < to && q.start + q.dur > from)
  await Promise.all(cues.map(q => p.media[q.mediaId] && media.ensure(p.media[q.mediaId])))
  if (!cues.some(q => media.get(q.mediaId)?.audio)) return null
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((to - from) / p.fps * sampleRate)), sampleRate)
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -1; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.knee.value = 0
  limiter.connect(ctx.destination)
  scheduleCues(ctx, cues.length > 1 ? limiter : ctx.destination, media, cues, p.fps, from, to, 0)
  return ctx.startRendering()
}

/** Plays a short snippet at a frame while scrubbing. */
export function scrubSound(p: Project, comp: Comp, media: MediaStore, frame: number) {
  const ctx = audioCtx()
  if (ctx.state !== 'running') return
  scheduleCues(ctx, ctx.destination, media, collectCues(p, comp), p.fps, frame, frame + Math.max(1, p.fps * 0.08), ctx.currentTime)
}
export const clipHasSound = (p: Project, c: Clip) => c.kind === 'audio' || c.kind === 'group' || (c.kind === 'video' && !!p.media[c.mediaId!]?.hasAudio)
