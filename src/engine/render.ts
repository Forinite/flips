/** Compositing. Everything the user sees or exports goes through Renderer.comp(). */
import { BlendMode, Clip, Comp, Effects, ID, Project, Pt, Rect, Track, blendOp } from './types'
import { compLength, groupTime, shownClip } from './doc'
import { apply, cornersOf, matrixOf, scaleOf } from './geom'
import { Ctx, Surface, ctx2d, makeCanvas } from './surface'
import { CelStore } from './cels'
import { MediaStore } from './media'
import { drawText, layoutText } from './text'
import { drawQuad } from './warp'

type AnyCtx = Ctx | CanvasRenderingContext2D
export interface RenderOptions {
  /** Pixels to show instead of a stored drawing: the stroke or selection in progress. */
  live?: { celId: ID; surface: Surface } | null
  /** Called just before this track is drawn (used for onion skins). */
  before?: { trackId: ID; draw: (ctx: AnyCtx) => void } | null
  from?: number; to?: number // track range, for cached layers while drawing
  smooth?: boolean
}

class Pool {
  private free: OffscreenCanvas[] = []
  take(w: number, h: number): Ctx {
    const i = this.free.findIndex(c => c.width === w && c.height === h)
    const c = i >= 0 ? this.free.splice(i, 1)[0] : makeCanvas(w, h)
    const g = ctx2d(c)
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'
    if (i >= 0) g.clearRect(0, 0, w, h)
    return g
  }
  give(g: Ctx) { this.free.push(g.canvas); while (this.free.length > 6) this.free.shift() }
  clear() { this.free = [] }
}

const hasFx = (f: Effects) => !!(f.blur || f.glow || f.outline || f.shadow || f.pixelate || f.hue || f.saturation || f.brightness || f.contrast)
const FILTERS = typeof OffscreenCanvas !== 'undefined' && 'filter' in (makeCanvas(1, 1).getContext('2d') as object)

export class Renderer {
  pool = new Pool()
  constructor(public cels: CelStore, public media: MediaStore) {}

  /** Draws `src` blurred; falls back to repeated down-sampling where canvas filters don't exist. */
  blurred(g: Ctx, src: OffscreenCanvas, px: number) {
    if (px < 0.3) { g.drawImage(src, 0, 0); return }
    if (FILTERS) { g.save(); g.filter = `blur(${px}px)`; g.drawImage(src, 0, 0); g.restore(); return }
    const k = Math.max(1, px * 1.4), s = this.pool.take(Math.max(1, Math.round(src.width / k)), Math.max(1, Math.round(src.height / k)))
    s.imageSmoothingQuality = 'high'; s.drawImage(src, 0, 0, s.canvas.width, s.canvas.height)
    g.save(); g.imageSmoothingQuality = 'high'; g.drawImage(s.canvas, 0, 0, src.width, src.height); g.restore()
    this.pool.give(s)
  }

  private effects(src: Ctx, f: Effects, k: number): Ctx {
    const W = src.canvas.width, H = src.canvas.height
    let cur = src
    const swap = (fn: (g: Ctx, s: OffscreenCanvas) => void) => { const g = this.pool.take(W, H); fn(g, cur.canvas); this.pool.give(cur); cur = g }
    const tint = (color: string) => { const g = this.pool.take(W, H); g.drawImage(cur.canvas, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, W, H); return g }
    if (f.pixelate && f.pixelate > 1) {
      const p = f.pixelate * k
      swap((g, s) => {
        const w = Math.max(1, Math.round(W / p)), h = Math.max(1, Math.round(H / p)), t = this.pool.take(w, h)
        t.imageSmoothingQuality = 'high'; t.drawImage(s, 0, 0, w, h)
        g.imageSmoothingEnabled = false; g.drawImage(t.canvas, 0, 0, W, H); g.imageSmoothingEnabled = true; this.pool.give(t)
      })
    }
    if ((f.hue || f.saturation || f.brightness || f.contrast) && FILTERS)
      swap((g, s) => { g.filter = `hue-rotate(${f.hue ?? 0}deg) saturate(${1 + (f.saturation ?? 0) / 100}) brightness(${1 + (f.brightness ?? 0) / 100}) contrast(${1 + (f.contrast ?? 0) / 100})`; g.drawImage(s, 0, 0); g.filter = 'none' })
    if (f.blur) swap((g, s) => this.blurred(g, s, f.blur! * k))
    if (f.outline) {
      const t = tint(f.outlineColor ?? '#ffffff'), r = f.outline * k, n = Math.max(12, Math.min(40, Math.round(r * 4)))
      swap((g, s) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.drawImage(t.canvas, Math.cos(a) * r, Math.sin(a) * r) } g.drawImage(s, 0, 0) })
      this.pool.give(t)
    }
    if (f.glow) {
      const t = tint(f.glowColor ?? '#ffd27a')
      swap((g, s) => { this.blurred(g, t.canvas, f.glow! * k); g.globalCompositeOperation = 'lighter'; this.blurred(g, t.canvas, f.glow! * k * 0.4); g.globalCompositeOperation = 'source-over'; g.drawImage(s, 0, 0) })
      this.pool.give(t)
    }
    if (f.shadow) {
      const t = tint(f.shadowColor ?? '#000000')
      swap((g, s) => { g.globalAlpha = 0.5; g.translate(f.shadow! * k * 0.6, f.shadow! * k * 0.8); this.blurred(g, t.canvas, f.shadow! * k * 0.6); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(s, 0, 0) })
      this.pool.give(t)
    }
    return cur
  }

  /** The unscaled bounds of a clip's content in its own space. */
  contentRect(p: Project, c: Clip): Rect {
    if (c.kind === 'image' || c.kind === 'video') { const m = p.media[c.mediaId!]; return { x: 0, y: 0, w: m?.width ?? 100, h: m?.height ?? 100 } }
    if (c.kind === 'text' && c.text) { const l = layoutText(c.text); return { x: 0, y: 0, w: l.w, h: l.h } }
    return { x: 0, y: 0, w: p.width, h: p.height }
  }

  private content(g: AnyCtx, W: number, H: number, M: DOMMatrix, p: Project, c: Clip, t: number, o: RenderOptions) {
    g.setTransform(M)
    switch (c.kind) {
      case 'cel': {
        const s = o.live && o.live.celId === c.celId ? o.live.surface : this.cels.peek(c.celId!)
        if (s) s.drawTo(g); else void this.cels.ensure(c.celId!)
        break
      }
      case 'image': {
        const l = this.media.get(c.mediaId!)
        if (l?.bitmap) g.drawImage(l.bitmap, 0, 0); else if (p.media[c.mediaId!]) void this.media.ensure(p.media[c.mediaId!])
        break
      }
      case 'video': {
        const m = p.media[c.mediaId!], l = this.media.get(c.mediaId!)
        if (!m) break
        if (!l?.reader) { void this.media.ensure(m); break }
        const at = videoTime(p, c, t), f = l.reader.peek(at)
        if (f) g.drawImage(f, 0, 0, m.width!, m.height!); else void l.reader.frame(at).then(() => this.media.onReady())
        break
      }
      case 'text': if (c.text) drawText(g, c.text); break
      case 'group': {
        const sub = p.comps[c.compId!]
        if (!sub) break
        const lt = groupTime(c, t, compLength(sub))
        if (lt !== null) this.comp(g, W, H, M, p, sub, lt, { ...o, from: undefined, to: undefined, before: null })
      }
    }
  }

  /** Bends a bitmap that covers `rect` into the quad described by `tf`. */
  warpInto(g: Ctx, src: OffscreenCanvas, rect: Rect, tf: Clip['tf'], M: DOMMatrix) {
    const full = M.multiply(matrixOf(tf)), out = drawQuad(src, cornersOf(rect, tf).map(q => apply(full, q)), g.canvas.width, g.canvas.height)
    if (out) g.drawImage(out, 0, 0)
  }

  /** Draws one clip at full strength into its own buffer. */
  private isolated(W: number, H: number, M: DOMMatrix, p: Project, c: Clip, t: number, o: RenderOptions, smooth: boolean): Ctx {
    const g = this.pool.take(W, H)
    g.imageSmoothingEnabled = smooth
    if (!c.tf.corners) { this.content(g, W, H, M.multiply(matrixOf(c.tf)), p, c, t, o); g.setTransform(1, 0, 0, 1, 0, 0); return g }
    const r = this.contentRect(p, c), full = M.multiply(matrixOf(c.tf)), k = Math.min(2, Math.max(0.1, scaleOf(full)))
    const sw = Math.min(4096, Math.ceil(r.w * k)), sh = Math.min(4096, Math.ceil(r.h * k)), s = this.pool.take(sw, sh)
    this.content(s, sw, sh, new DOMMatrix([sw / r.w, 0, 0, sh / r.h, -r.x * sw / r.w, -r.y * sh / r.h]), p, c, t, o)
    const quad = cornersOf(r, c.tf).map((q: Pt) => apply(full, q)), out = drawQuad(s.canvas, quad, W, H)
    if (out) g.drawImage(out, 0, 0)
    this.pool.give(s)
    return g
  }

  /** Composites a timeline at frame t into ctx, mapping scene space through M. */
  comp(g: AnyCtx, W: number, H: number, M: DOMMatrix, p: Project, comp: Comp, t: number, o: RenderOptions = {}) {
    const len = compLength(comp), smooth = o.smooth ?? !p.pixelArt, tracks = comp.tracks
    const from = o.from ?? 0, to = o.to ?? tracks.length
    let base: Ctx | null = null // alpha of the layer that clipped layers sit on
    let baseGone = false
    const k = scaleOf(M)
    for (let i = from; i < to; i++) {
      const tr = tracks[i]
      if (o.before?.trackId === tr.id) o.before.draw(g)
      if (tr.kind === 'audio') continue
      if (!tr.clipping) { if (base) { this.pool.give(base); base = null } baseGone = false }
      const c = tr.visible ? shownClip(tr, t, len) : null
      const needBase = !tr.clipping && i + 1 < tracks.length && tracks[i + 1].clipping
      if (!c || c.hidden) { if (!tr.clipping) baseGone = true; continue }
      if (tr.clipping && baseGone) continue
      const alpha = tr.opacity * c.opacity
      if (alpha <= 0 && !needBase) continue
      const flat = c.kind !== 'group' || (alpha === 1 && tr.blend === 'normal' && plainGroup(p, c))
      if (!tr.clipping && !needBase && !c.tf.corners && !hasFx(tr.fx) && flat) {
        g.save()
        g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'medium'
        g.globalAlpha = c.kind === 'group' ? 1 : alpha; g.globalCompositeOperation = blendOp(tr.blend)
        this.content(g, W, H, M.multiply(matrixOf(c.tf)), p, c, t, o)
        g.restore()
        continue
      }
      let iso = this.isolated(W, H, M, p, c, t, o, smooth)
      if (hasFx(tr.fx)) iso = this.effects(iso, tr.fx, k)
      if (tr.clipping && base) { iso.globalCompositeOperation = 'destination-in'; iso.drawImage(base.canvas, 0, 0); iso.globalCompositeOperation = 'source-over' }
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = alpha; g.globalCompositeOperation = blendOp(tr.blend); g.drawImage(iso.canvas, 0, 0)
      g.restore()
      if (needBase) base = iso; else this.pool.give(iso)
    }
    if (base) this.pool.give(base)
  }

  /** Makes sure everything needed at frame t is decoded. */
  async prepare(p: Project, comp: Comp, t: number): Promise<void> {
    const jobs: Promise<unknown>[] = []
    const len = compLength(comp)
    for (const tr of comp.tracks) {
      if (tr.kind === 'audio' || !tr.visible) continue
      const c = shownClip(tr, t, len)
      if (!c || c.hidden) continue
      if (c.kind === 'cel' && !this.cels.peek(c.celId!)) jobs.push(this.cels.ensure(c.celId!))
      else if (c.kind === 'image' && p.media[c.mediaId!]) jobs.push(this.media.ensure(p.media[c.mediaId!]))
      else if (c.kind === 'video' && p.media[c.mediaId!]) jobs.push(this.media.ensure(p.media[c.mediaId!]).then(l => l?.reader?.frame(videoTime(p, c, t))))
      else if (c.kind === 'group' && p.comps[c.compId!]) {
        const sub = p.comps[c.compId!], lt = groupTime(c, t, compLength(sub))
        if (lt !== null) jobs.push(this.prepare(p, sub, lt))
      }
    }
    if (jobs.length) await Promise.all(jobs)
  }

  /** A string that is equal for two frames exactly when they look the same. Lets holds and loops reuse one picture. */
  signature(p: Project, comp: Comp, t: number): string {
    const len = compLength(comp)
    let s = ''
    for (const tr of comp.tracks) {
      if (tr.kind === 'audio') continue
      const c = tr.visible ? shownClip(tr, t, len) : null
      if (!c || c.hidden) { s += '-;'; continue }
      s += trackSig(tr) + clipSig(c)
      if (c.kind === 'cel') s += this.cels.rev(c.celId!)
      else if (c.kind === 'video') s += '@' + Math.round(videoTime(p, c, t) * 1000)
      else if (c.kind === 'group') { const sub = p.comps[c.compId!], lt = sub && groupTime(c, t, compLength(sub)); s += lt == null ? '0' : `(${this.signature(p, sub, lt)})` }
      s += ';'
    }
    return s
  }
}

export const videoTime = (p: Project, c: Clip, t: number) => Math.max(0, Math.min((t - c.start + c.offset) / p.fps, Math.max(0, (p.media[c.mediaId!]?.duration ?? 0) - 0.001)))

/** True when a group can be drawn straight onto the picture below without changing the result. */
function plainGroup(p: Project, c: Clip): boolean {
  const s = p.comps[c.compId!]
  return !s || s.tracks.every(t => t.kind === 'audio' || (t.blend === 'normal'))
}
const tSig = new WeakMap<Track, string>(), cSig = new WeakMap<Clip, string>()
function trackSig(t: Track) {
  let s = tSig.get(t)
  if (!s) { s = `${t.opacity},${t.blend as BlendMode},${+t.clipping},${JSON.stringify(t.fx)}|`; tSig.set(t, s) }
  return s
}
function clipSig(c: Clip) {
  let s = cSig.get(c)
  if (!s) { s = `${c.celId ?? c.mediaId ?? c.compId ?? ''},${c.opacity},${JSON.stringify(c.tf)}${c.text ? JSON.stringify(c.text) : ''}|`; cSig.set(c, s) }
  return s
}

/** Renders finished pictures and keeps them, keyed by what they look like. Playback, thumbnails and export share it. */
export class FrameCache {
  private map = new Map<string, { bmp: ImageBitmap; bytes: number }>()
  private jobs = new Map<string, Promise<ImageBitmap>>()
  bytes = 0
  constructor(private r: Renderer, public budget: number) {}
  key(p: Project, comp: Comp, t: number, w: number, h: number) {
    const b = p.background
    return `${w}x${h}|${b.visible && !b.transparent ? b.color : ''}|${this.r.signature(p, comp, t)}`
  }
  peek(key: string) {
    const e = this.map.get(key)
    if (e) { this.map.delete(key); this.map.set(key, e) }
    return e?.bmp ?? null
  }
  get(p: Project, comp: Comp, t: number, w: number, h: number): Promise<ImageBitmap> {
    const key = this.key(p, comp, t, w, h), hit = this.peek(key)
    if (hit) return Promise.resolve(hit)
    let job = this.jobs.get(key)
    if (!job) {
      job = (async () => {
        await this.r.prepare(p, comp, t)
        const c = makeCanvas(w, h)
        paintFrame(this.r, ctx2d(c), p, comp, t, w, h, true)
        const bmp = c.transferToImageBitmap()
        this.jobs.delete(key)
        this.map.set(key, { bmp, bytes: w * h * 4 }); this.bytes += w * h * 4
        this.evict()
        return bmp
      })()
      job.catch(() => this.jobs.delete(key))
      this.jobs.set(key, job)
    }
    return job
  }
  private evict() {
    for (const [k, e] of this.map) { if (this.bytes <= this.budget || this.map.size <= 2) break; this.map.delete(k); this.bytes -= e.bytes; const b = e.bmp; setTimeout(() => b.close(), 2000) }
  }
  clear() { for (const e of this.map.values()) e.bmp.close(); this.map.clear(); this.bytes = 0 }
}

/** Paints exactly what an export contains: canvas area only, no guides, onion skins or off-canvas artwork. */
export function paintFrame(r: Renderer, g: Ctx, p: Project, comp: Comp, t: number, w: number, h: number, background: boolean) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
  g.clearRect(0, 0, w, h)
  if (background && p.background.visible && !p.background.transparent) { g.fillStyle = p.background.color; g.fillRect(0, 0, w, h) }
  r.comp(g, w, h, new DOMMatrix([w / p.width, 0, 0, h / p.height, 0, 0]), p, comp, t)
  g.setTransform(1, 0, 0, 1, 0, 0)
}
