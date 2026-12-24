/** The Studio timeline, painted on one canvas so that thousands of frames cost no more than the ones in view. */
import { Clip, ID, Track } from '../engine/types'
import { clipAt, compLength, findClip, mapTracks } from '../engine/doc'
import * as TL from '../engine/timeline'
import { PEAKS_PER_SEC } from '../engine/media'
import { ownTouches } from './tap'
import * as E from '../state/editor'
import { get, set, useStore } from '../state/store'
import { prefs, setLayout, usePrefs } from '../state/prefs'
import { clipMenu, emptyMenu } from './menus'

/** Sizes and look. The phone layout switches `touch` on for larger, separate frame cells. */
export const skin = { touch: false, ruler: 26, row: 42, small: 22 }
export const setSkin = (touch: boolean) => Object.assign(skin, touch ? { touch, ruler: 44, row: 66, small: 34 } : { touch, ruler: 26, row: 42, small: 22 })
export const rowHeight = (t: Track) => (t.collapsed ? skin.small : t.kind === 'audio' && skin.touch ? 52 : skin.row)
export const rows = (): Track[] => { const c = E.comp(); return [...c.tracks.filter(t => t.kind !== 'audio').reverse(), ...c.tracks.filter(t => t.kind === 'audio')] }
export const TINT: Record<Clip['kind'], [string, string]> = { cel: ['#31404b', '#7cc4e8'], image: ['#3f4430', '#b9c766'], video: ['#3f3850', '#ab93dc'], audio: ['#263f37', '#5fc49a'], group: ['#4b3f28', '#e2b45a'], text: ['#4a3440', '#e08fb1'] }

type Hit = { kind: 'ruler'; frame: number } | { kind: 'clip'; clip: Clip; track: Track; part: 'body' | 'left' | 'right'; frame: number } | { kind: 'empty'; track: Track | null; frame: number }
interface Drag { move(x: number, y: number, e: PointerEvent): void; up(e: PointerEvent): void; cancel?(): void }

export class TimelineView {
  sx = 0; sy = 0
  onScroll: (y: number) => void = () => {}
  private g: CanvasRenderingContext2D
  private W = 1; private H = 1; private dpr = 1
  private drag: Drag | null = null
  private touches = new Map<number, { x: number; y: number }>()
  private pinch: { d: number; ppf: number; at: number } | null = null
  private ghost: { box?: { x: number; y: number; w: number; h: number }; line?: number; into?: ID; row?: ID } = {}
  private off: (() => void)[] = []
  private hold = 0
  constructor(private host: HTMLElement, private cv: HTMLCanvasElement) {
    this.g = cv.getContext('2d')!
    const ro = new ResizeObserver(() => this.resize()); ro.observe(host); this.off.push(() => ro.disconnect())
    const on = (k: string, f: (e: any) => void, o?: AddEventListenerOptions) => { cv.addEventListener(k, f, o); this.off.push(() => cv.removeEventListener(k, f)) }
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e)); on('pointerup', e => this.up(e)); on('pointercancel', e => this.up(e, true))
    on('dblclick', e => this.double(e)); on('contextmenu', e => { e.preventDefault(); this.menu(e.clientX, e.clientY) }); on('wheel', e => this.wheel(e), { passive: false })
    this.off.push(ownTouches(cv, e => { this.drag = null; this.double(e) }))
    this.off.push(E.onPaint(() => this.paint()))
    this.off.push(useStore.subscribe((s, b) => { if (s.frame !== b.frame && s.playing) { this.follow(); this.paint() } else if (s.project !== b.project || s.frame !== b.frame || s.selClips !== b.selClips || s.active !== b.active || s.path !== b.path || s.range !== b.range) { if (s.path !== b.path) this.sx = 0; if (s.frame !== b.frame && !this.drag) this.follow(); E.repaint() } }))
    this.off.push(usePrefs.subscribe((s, b) => { if (s.layout !== b.layout) E.repaint() }))
    this.resize()
  }
  destroy() { this.off.forEach(f => f()) }
  get ppf() { return prefs().layout.ppf }
  private resize() {
    const r = this.host.getBoundingClientRect()
    this.dpr = Math.min(2, devicePixelRatio || 1); this.W = r.width; this.H = r.height
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr)); this.cv.height = Math.max(1, Math.round(r.height * this.dpr)); this.paint()
  }
  private X = (f: number) => f * this.ppf - this.sx
  private F = (x: number) => (x + this.sx) / this.ppf
  private follow() { const x = this.X(get().frame); if (x < 0) this.sx = Math.max(0, get().frame * this.ppf - 40); else if (x > this.W - this.ppf - 24) this.sx = get().frame * this.ppf - (get().playing ? 40 : this.W - this.ppf - 40) }
  scrollY(y: number) { const total = rows().reduce((n, t) => n + rowHeight(t), 0); this.sy = Math.max(0, Math.min(Math.max(0, total - this.H + skin.ruler + 30), y)); this.onScroll(this.sy); this.paint() }
  zoom(ppf: number, atX = this.X(get().frame)) { const f = this.F(atX), n = Math.max(1.5, Math.min(120, ppf)); setLayout({ ppf: n }); this.sx = Math.max(0, f * n - atX); this.paint() }
  fit() { this.sx = 0; this.zoom((this.W - 30) / E.length(), 0) }

  paint() {
    const s = get(), g = this.g, d = this.dpr
    if (!s.project || !s.path.length || this.W < 2) return
    const p = s.project, c = E.comp(), len = compLength(c), { W, H, ppf } = this, act = E.activeTrack(), sel = new Set(s.selClips)
    g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#17181b'; g.fillRect(0, 0, W, H)
    g.font = '11px "IBM Plex Sans Variable", sans-serif'; g.textBaseline = 'middle'
    const f0 = Math.max(0, Math.floor(this.F(0))), f1 = Math.ceil(this.F(W)), step = tickStep(ppf, p.fps)
    let y = skin.ruler - this.sy
    g.save(); g.beginPath(); g.rect(0, skin.ruler, W, H - skin.ruler); g.clip()
    const list = rows()
    list.forEach((t, i) => {
      const h = rowHeight(t)
      if (y + h > skin.ruler && y < H) {
        if (skin.touch) { g.fillStyle = t.id === act?.id ? '#26292e' : '#17181b'; g.fillRect(0, y + 1, W, h - 2); if (ppf >= 11 && t.kind !== 'audio') { g.strokeStyle = t.id === act?.id ? '#3d4249' : '#2b2e34'; g.lineWidth = 1; const o = Math.min(3, ppf / 10); for (let f = f0; f <= f1; f++) { g.beginPath(); g.roundRect(this.X(f) + o, y + 5, ppf - 2 * o, h - 10, Math.min(10, ppf / 3)); g.stroke() } } }
        else { g.fillStyle = t.id === act?.id ? '#25282d' : t.kind === 'audio' ? '#1a1f1e' : i % 2 ? '#1c1d21' : '#1f2124'; g.fillRect(0, y, W, h)
        if (this.ghost.row === t.id) { g.fillStyle = 'rgba(124,196,232,.1)'; g.fillRect(0, y, W, h) }
        g.fillStyle = 'rgba(255,255,255,.045)'
        if (ppf >= 7) for (let f = f0; f <= f1; f++) g.fillRect(Math.round(this.X(f)), y, 1, h)
        g.fillStyle = 'rgba(255,255,255,.07)'; for (let f = Math.ceil(f0 / step) * step; f <= f1; f += step) g.fillRect(Math.round(this.X(f)), y, 1, h) }
        if (t.holdLast && t.clips.length) { const e = t.clips[t.clips.length - 1], x0 = this.X(e.start + e.dur), x1 = this.X(len); if (x1 > x0) { g.strokeStyle = 'rgba(124,196,232,.5)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x0 + 3, y + h / 2); g.lineTo(x1, y + h / 2); g.stroke(); g.setLineDash([]) } }
        const a = t.clips
        let lo = 0, hi = a.length
        while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].start + a[m].dur <= f0) lo = m + 1; else hi = m }
        for (let k = lo; k < a.length && a[k].start <= f1; k++) this.clip(t, a[k], y, h, sel.has(a[k].id))
        if (!skin.touch) { g.fillStyle = '#121315'; g.fillRect(0, y + h - 1, W, 1) }
      }
      y += h
    })
    const xe = this.X(len)
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(Math.max(0, xe), skin.ruler, W, H); g.fillStyle = '#4a4e56'; g.fillRect(xe, skin.ruler, 1, H)
    if (s.range) { g.fillStyle = 'rgba(240,96,77,.07)'; g.fillRect(this.X(s.range[0]), skin.ruler, (s.range[1] - s.range[0]) * ppf, H) }
    if (this.ghost.line !== undefined) { g.fillStyle = '#7cc4e8'; g.fillRect(this.X(this.ghost.line) - 1, skin.ruler, 2, H) }
    if (this.ghost.box) { const b = this.ghost.box; g.fillStyle = 'rgba(124,196,232,.14)'; g.strokeStyle = '#7cc4e8'; g.fillRect(b.x, b.y, b.w, b.h); g.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h) }
    g.restore()
    if (skin.touch) { this.touchRuler(g, f0, f1, step, xe); return }
    // ruler
    g.fillStyle = '#212327'; g.fillRect(0, 0, W, skin.ruler)
    if (s.range) { g.fillStyle = 'rgba(240,96,77,.35)'; g.fillRect(this.X(s.range[0]), skin.ruler - 5, (s.range[1] - s.range[0]) * ppf, 5) }
    g.fillStyle = '#9aa0a8'; g.textAlign = 'left'
    for (let f = Math.floor(f0 / step) * step; f <= f1; f += step) { const x = Math.round(this.X(f)); g.fillStyle = '#4a4e56'; g.fillRect(x, 15, 1, 11); g.fillStyle = '#9aa0a8'; g.fillText(String(f + 1), x + 4, 12) }
    g.fillStyle = '#34373d'; g.fillRect(0, skin.ruler - 1, W, 1)
    // playhead: a frame-wide marker, because a frame is a span and not an instant
    const px = this.X(s.frame), pw = Math.max(2, ppf)
    g.fillStyle = 'rgba(240,96,77,.16)'; g.fillRect(px, skin.ruler, pw, H)
    g.fillStyle = '#f0604d'; g.beginPath(); g.roundRect(px, 5, Math.max(9, pw), skin.ruler - 9, 4); g.fill(); g.fillRect(px, skin.ruler - 6, 1.5, H)
    if (ppf >= 20) { g.fillStyle = '#1a1b1e'; g.textAlign = 'center'; g.font = '600 11px "IBM Plex Sans Variable", sans-serif'; g.fillText(String(s.frame + 1), px + pw / 2, 14) }
  }

  /** Phone ruler: a numbered chip per frame, or seconds when zoomed out. */
  private touchRuler(g: CanvasRenderingContext2D, f0: number, f1: number, step: number, xe: number) {
    const { W, H, ppf } = this, s = get(), p = E.project(), R = skin.ruler, font = '"IBM Plex Sans Variable", sans-serif'
    g.fillStyle = '#17181b'; g.fillRect(0, 0, W, R); g.textAlign = 'center'
    const chip = (x: number, w: number, bg: string | null, line: string | null) => { g.beginPath(); g.roundRect(x, 8, w, 27, 8); if (bg) { g.fillStyle = bg; g.fill() } if (line) { g.strokeStyle = line; g.lineWidth = 1; g.stroke() } }
    if (s.range) { g.fillStyle = 'rgba(240,96,77,.3)'; g.fillRect(this.X(s.range[0]), R - 6, (s.range[1] - s.range[0]) * ppf, 4) }
    if (ppf >= 28) for (let f = f0; f <= f1; f++) { const used = this.X(f) < xe - 1; chip(this.X(f) + 3, ppf - 6, used ? '#2f3238' : null, used ? null : '#2f3238'); g.fillStyle = used ? '#dfe2e6' : '#7b818a'; g.font = `12px ${font}`; g.fillText(String(f + 1), this.X(f) + ppf / 2, 22) }
    else {
      chip(this.X(0), Math.max(10, xe - this.X(0)), '#2f3238', null); g.fillStyle = '#9aa0a8'; g.font = `12px ${font}`
      const st = [1, 2, 5, 10, 15, 30, 60, 120, 300].find(n => n * p.fps * ppf >= 58) ?? 600
      if (st * p.fps * ppf < W * 1.5) for (let q = Math.floor(f0 / p.fps / st) * st; q * p.fps <= f1; q += st) { const x = this.X(q * p.fps); g.fillStyle = '#4a4e56'; g.fillRect(x, 30, 1, 8); g.fillStyle = '#a3a9b1'; if (q) g.fillText(`${Math.floor(q / 60)}:${String(q % 60).padStart(2, '0')}`, x, 22) }
      else for (let f = Math.floor(f0 / step) * step; f <= f1; f += step) g.fillText(String(f + 1), this.X(f) + ppf / 2, 22)
    }
    const label = String(s.frame + 1), cx = this.X(s.frame) + ppf / 2, w = Math.max(ppf >= 28 ? ppf - 6 : 0, 20 + label.length * 8)
    g.fillStyle = '#f0604d'; g.fillRect(cx - 0.75, 34, 1.5, H); g.beginPath(); g.roundRect(cx - w / 2, 8, w, 27, 8); g.fill()
    g.fillStyle = '#1c0d0a'; g.font = `650 13px ${font}`; g.fillText(label, cx, 22)
  }

  private clip(t: Track, k: Clip, y: number, h: number, sel: boolean) {
    const g = this.g, p = E.project(), x0 = this.X(k.start), w0 = k.dur * this.ppf, x = Math.max(-8, x0), w = Math.min(this.W + 8, x0 + w0) - x, pad = skin.touch ? 5 : 2, top = y + pad, ch = h - (skin.touch ? 10 : 5), rad = skin.touch ? 10 : 4, [bg, fg] = TINT[k.kind]
    if (w < 0.5) return
    g.save(); g.beginPath(); g.roundRect(x + 0.5, top, Math.max(1, w - 1), ch, Math.min(rad, w / 3)); g.fillStyle = bg; g.fill(); g.clip()
    g.globalAlpha = k.hidden || !t.visible || k.muted || (k.kind === 'audio' && t.muted) ? 0.35 : 1
    const tw = Math.min(ch * p.width / p.height, ch * 2.2, skin.touch ? Math.max(1, w0 - 2) : Infinity)
    const pic = (src: CanvasImageSource, sw: number, sh: number, at: number, max: number) => { const kk = (skin.touch ? Math.max : Math.min)(tw / sw, ch / sh), dw = sw * kk, dh = sh * kk, dx = (Math.min(tw, max) - dw) / 2; if (max < 5) return; g.drawImage(src, 0, 0, sw, sh, at + (skin.touch ? dx : Math.max(0, dx)), top + (ch - dh) / 2, dw, dh) }
    if (!t.collapsed) {
      if (k.kind === 'cel') {
        g.fillStyle = 'rgba(246,243,236,.92)'; g.fillRect(x0 + 1, top, Math.min(tw, w0 - 2), ch)
        const c = E.cels.thumb(k.celId!, { x: 0, y: 0, w: p.width, h: p.height })
        if (c) pic(c, c.width, c.height, x0 + 1, w0 - 2)
        if (w0 > tw + 12) { g.strokeStyle = fg; g.globalAlpha *= 0.7; g.beginPath(); g.moveTo(x0 + tw + 6, top + ch / 2); g.lineTo(x0 + w0 - 7, top + ch / 2); g.lineTo(x0 + w0 - 11, top + ch / 2 - 3.5); g.moveTo(x0 + w0 - 7, top + ch / 2); g.lineTo(x0 + w0 - 11, top + ch / 2 + 3.5); g.stroke() }
      } else if (k.kind === 'image') { const b = E.media.get(k.mediaId!)?.bitmap; if (b) pic(b, b.width, b.height, x0 + 1, w0 - 2) }
      else if (k.kind === 'video') { const r = E.media.get(k.mediaId!)?.reader, b = r?.peek(0); if (b) pic(b, b.width, b.height, x0 + 1, w0 - 2); else if (r) void r.frame(0).then(() => E.repaint()) }
      else if (k.kind === 'group' && p.comps[k.compId!]) { const [a, b] = E.thumbSize(p, 96), sub = p.comps[k.compId!], key = E.frames.key(p, sub, 0, a, b), hit = E.frames.peek(key); if (hit) pic(hit, a, b, x0 + 1, w0 - 2); else if (!get().playing) void E.frames.get(p, sub, 0, a, b).then(() => E.repaint()) }
    }
    if (k.kind === 'audio' || (k.kind === 'video' && w0 > tw)) {
      const m = E.media.get(k.mediaId!)
      if (m?.peaks && !t.collapsed) {
        const from = k.kind === 'video' ? x0 + tw + 4 : x0, mid = top + ch * (k.kind === 'video' ? 0.68 : 0.58), amp = ch * (k.kind === 'video' ? 0.28 : 0.38) * Math.min(1.4, k.volume)
        g.fillStyle = fg; g.beginPath()
        for (let q = Math.max(from, x); q < x + w; q += 2) { const s0 = (k.offset + (q - x0) / this.ppf) / p.fps, s1 = (k.offset + (q + 2 - x0) / this.ppf) / p.fps; let v = 0; const j1 = Math.min(m.peaks.length, Math.ceil(s1 * PEAKS_PER_SEC)); for (let j = Math.floor(s0 * PEAKS_PER_SEC); j < j1; j++) if (m.peaks[j] > v) v = m.peaks[j]; const hh = Math.max(0.6, v * amp); g.rect(q, mid - hh, 1.4, hh * 2) }
        g.fill()
      }
      g.strokeStyle = 'rgba(255,255,255,.55)'
      if (k.fadeIn) { g.beginPath(); g.moveTo(x0, top + ch); g.lineTo(x0 + k.fadeIn * this.ppf, top); g.stroke() }
      if (k.fadeOut) { g.beginPath(); g.moveTo(x0 + w0 - k.fadeOut * this.ppf, top); g.lineTo(x0 + w0, top + ch); g.stroke() }
    }
    if (k.kind === 'group' && k.loop === 'loop' && p.comps[k.compId!]) { const l = compLength(p.comps[k.compId!]); g.fillStyle = 'rgba(0,0,0,.45)'; for (let f = l - k.offset; f < k.dur; f += l) g.fillRect(this.X(k.start + f), top, 1.5, ch) }
    const label = k.kind === 'group' ? p.comps[k.compId!]?.name : k.kind === 'text' ? k.text!.value.replace(/\n/g, ' ') : k.kind === 'cel' ? k.name : k.name ?? ''
    if (label && w0 > 34) { const lx = Math.max(x0, 0) + (t.collapsed || k.kind === 'audio' || k.kind === 'text' ? (skin.touch && sel ? 22 : 6) : tw + 8); g.fillStyle = '#eef0f2'; g.globalAlpha = 0.95; g.textAlign = 'left'; g.fillText(label, lx, k.kind === 'audio' && !t.collapsed ? top + 8 : top + (k.kind === 'cel' ? 8 : t.collapsed ? ch / 2 : 9)) }
    g.restore()
    g.lineWidth = sel ? 2 : 1; g.strokeStyle = this.ghost.into === k.id ? '#ffffff' : sel ? '#f3f5f7' : fg + '88'; g.beginPath(); g.roundRect(x + (sel ? 1 : 0.5), top + (sel ? 0.5 : 0), Math.max(1, w - (sel ? 2 : 1)), ch - (sel ? 1 : 0), Math.min(rad, w / 3)); g.stroke(); g.lineWidth = 1
    if (sel && skin.touch && w0 > 20) { // big grips: the edge is what a thumb is after
      const gw = Math.min(16, w0 / 3), grip = (gx: number) => { g.fillStyle = '#f0604d'; g.beginPath(); g.roundRect(gx, top, gw, ch, 7); g.fill(); g.fillStyle = '#1c0d0a'; g.fillRect(gx + gw / 2 - 1, top + ch / 2 - 8, 2, 16) }
      g.strokeStyle = '#f0604d'; g.lineWidth = 2.5; g.beginPath(); g.roundRect(x + 1, top, Math.max(1, w - 2), ch, Math.min(rad, w / 3)); g.stroke(); g.lineWidth = 1
      if (w0 > 40) { grip(x0 + w0 - gw); if (!TL.isSequence(t)) grip(x0) }
    } else if (sel && w0 > 16) { g.fillStyle = '#f3f5f7'; g.fillRect(x0 + w0 - 5, top + ch / 2 - 6, 2, 12); if (!TL.isSequence(t)) g.fillRect(x0 + 3, top + ch / 2 - 6, 2, 12) }
    if (k.celId && w0 > 20 && linked(k)) { g.fillStyle = '#7cc4e8'; g.beginPath(); g.arc(x0 + w0 - 9, top + 7, 2.5, 0, 7); g.fill() }
  }

  private rowAt(y: number): { t: Track; top: number } | null { let a = skin.ruler - this.sy; for (const t of rows()) { const h = rowHeight(t); if (y >= a && y < a + h) return { t, top: a }; a += h } return null }
  hit(x: number, y: number, touch = false): Hit {
    const f = this.F(x)
    if (y < skin.ruler) return { kind: 'ruler', frame: Math.max(0, Math.floor(f)) }
    const r = this.rowAt(y), frame = Math.max(0, Math.floor(f))
    if (!r) return { kind: 'empty', track: null, frame }
    const near = touch ? 14 : 6, w = (k: Clip) => k.dur * this.ppf, grab = (k: Clip) => Math.min(near, w(k) / 3)
    const k = clipAt(r.t, frame)
    if (k) {
      const x0 = this.X(k.start), part = x > x0 + w(k) - grab(k) ? 'right' : x < x0 + grab(k) && !TL.isSequence(r.t) ? 'left' : 'body'
      return { kind: 'clip', clip: k, track: r.t, part, frame }
    }
    return { kind: 'empty', track: r.t, frame }
  }
  private xy(e: PointerEvent | MouseEvent): [number, number] { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  private snap(f: number, skip: Set<ID>): number {
    if (!prefs().snapping) return f
    const tol = 7 / this.ppf
    let best = f, bd = tol
    const see = (v: number) => { const q = Math.abs(v - f); if (q < bd) { bd = q; best = v } }
    see(get().frame); see(0); see(E.length()); if (get().range) get().range!.forEach(see)
    for (const t of E.comp().tracks) for (const k of t.clips) if (!skip.has(k.id)) { see(k.start); see(k.start + k.dur) }
    return best
  }

  private down(e: PointerEvent) {
    set({ menu: null })
    const [x, y] = this.xy(e)
    try { this.cv.setPointerCapture(e.pointerId) } catch { /* synthetic */ }
    const touch = e.pointerType === 'touch'
    if (touch) {
      this.touches.set(e.pointerId, { x, y })
      if (this.touches.size === 2) { this.drag?.cancel?.(); this.drag = null; clearTimeout(this.hold); const [a, b] = [...this.touches.values()]; this.pinch = { d: Math.max(20, Math.abs(a.x - b.x)), ppf: this.ppf, at: this.F((a.x + b.x) / 2) }; return }
      this.hold = window.setTimeout(() => { this.drag?.cancel?.(); this.drag = null; this.menu(e.clientX, e.clientY) }, 520)
    }
    if (e.button === 2) return
    if (e.button === 1) { const s = this.sx, v = this.sy; this.drag = { move: (a, b) => { this.sx = Math.max(0, s - a + x); this.scrollY(v - b + y) }, up() {} }; return }
    const h = this.hit(x, y, touch)
    if (h.kind === 'ruler') {
      if (e.shiftKey || e.altKey) { const a = h.frame; this.drag = { move: q => { const b = Math.max(0, Math.floor(this.F(q))); set({ range: [Math.min(a, b), Math.max(a, b) + 1] }) }, up: () => {} }; return }
      E.goTo(h.frame, { keep: true, sound: true }); this.drag = { move: q => E.goTo(Math.max(0, Math.floor(this.F(q))), { keep: true, sound: true }), up() {} }; return
    }
    const tapped = h.kind === 'clip' ? h : null
    if (touch && tapped && !get().selClips.includes(tapped.clip.id)) { // drag scrolls until something is selected
      const s = this.sx, v = this.sy; let moved = false
      this.drag = { move: (a, b) => { if (Math.hypot(a - x, b - y) > 8) { moved = true; clearTimeout(this.hold) } if (moved) { this.sx = Math.max(0, s - a + x); this.scrollY(v - b + y) } }, up: () => { if (moved) return; if (get().multi) { set(q => ({ selClips: [...q.selClips, tapped.clip.id], focus: 'clip' })); return } E.selectClips([tapped.clip.id], tapped.track.id); E.goTo(tapped.frame, { keep: true }) } }
      return
    }
    if (h.kind === 'empty') {
      if (h.track) E.setActive(h.track.id)
      if (touch) { const s = this.sx, v = this.sy; let moved = false; this.drag = { move: (a, b) => { if (Math.hypot(a - x, b - y) > 8) { moved = true; clearTimeout(this.hold) } if (moved) { this.sx = Math.max(0, s - a + x); this.scrollY(v - b + y) } }, up: () => { if (!moved) { E.selectClips([]); E.goTo(h.frame) } } }; return }
      const base = e.shiftKey || e.ctrlKey || e.metaKey ? get().selClips : []
      let moved = false
      this.drag = {
        move: (a, b) => {
          if (!moved && Math.hypot(a - x, b - y) < 4) return
          moved = true
          const bx = { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(a - x), h: Math.abs(b - y) }; this.ghost = { box: bx }
          const ids: ID[] = []; let top = skin.ruler - this.sy
          for (const t of rows()) { const hh = rowHeight(t); if (top < bx.y + bx.h && top + hh > bx.y && !t.locked) for (const k of t.clips) if (this.X(k.start) < bx.x + bx.w && this.X(k.start + k.dur) > bx.x) ids.push(k.id); top += hh }
          set({ selClips: [...new Set([...base, ...ids])], focus: ids.length ? 'clip' : 'track' }); this.paint()
        },
        up: () => { this.ghost = {}; if (!moved) { E.selectClips([]); if (h.track) E.setActive(h.track.id); E.goTo(h.frame) } this.paint() },
      }
      return
    }
    this.clipDown(h, x, y, e)
  }
  private clipDown(h: Extract<Hit, { kind: 'clip' }>, x: number, y: number, e: PointerEvent) {
    const { clip: k, track: t } = h, s = get(), multi = e.ctrlKey || e.metaKey || s.multi
    if (h.part !== 'body' && !t.locked) {
      E.selectClips([k.id], t.id)
      const ses = E.drag(k.kind === 'cel' ? 'Change frame duration' : 'Trim'), max = E.sourceLeft(k), all = prefs().syncLayers && TL.isSequence(t)
      this.drag = {
        move: a => {
          const f = Math.round(this.snap(this.F(a), new Set([k.id])))
          if (h.part === 'left') ses.update(c => TL.trimStart(c, k.id, f))
          else { const d = Math.max(1, Math.min(max, f - k.start)); ses.update(c => (all ? (d > k.dur ? TL.changeHold(c, k.start + k.dur - 1, d - k.dur) : TL.removeTime(c, k.start + d, k.start + k.dur)) : TL.setDuration(c, k.id, d, max))) }
        }, up: () => ses.done(), cancel: () => ses.cancel(),
      }
      return
    }
    if (multi) { set({ selClips: s.selClips.includes(k.id) ? s.selClips.filter(i => i !== k.id) : [...s.selClips, k.id], focus: 'clip' }); return }
    if (e.shiftKey && s.selClips.length) {
      const first = findClip(E.comp(), s.selClips[0]), a = Math.min(first?.clip.start ?? k.start, k.start), b = Math.max(first ? first.clip.start + first.clip.dur : 0, k.start + k.dur), list = rows(), i0 = list.findIndex(r => r.id === first?.track.id), i1 = list.findIndex(r => r.id === t.id)
      set({ selClips: [...new Set([s.selClips[0], ...list.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).flatMap(r => r.clips.filter(c => c.start >= a && c.start + c.dur <= b).map(c => c.id))])], focus: 'clip' }); return
    }
    const keep = s.selClips.includes(k.id)
    if (!keep) E.selectClips([k.id], t.id); else set(q => ({ active: { ...q.active, [E.compId()]: t.id }, focus: 'clip' }))
    if (t.locked) { this.drag = { move() {}, up: () => { E.goTo(h.frame, { keep: true }) } }; return }
    let moved = false, ses: ReturnType<typeof E.drag> | null = null, copy = e.altKey
    const ids = new Set(keep ? s.selClips : [k.id]), start = Math.min(...E.comp().tracks.flatMap(r => r.clips.filter(c => ids.has(c.id)).map(c => c.start))), end = Math.max(...E.comp().tracks.flatMap(r => r.clips.filter(c => ids.has(c.id)).map(c => c.start + c.dur)))
    this.drag = {
      move: (a, b) => {
        if (!moved) { if (Math.hypot(a - x, b - y) < (e.pointerType === 'touch' ? 9 : 4)) return; moved = true; clearTimeout(this.hold); if (copy) { E.duplicateFrames(); copy = false; return } ses = E.drag('Move clip') }
        if (!ses) return
        const raw = (a - x) / this.ppf, s1 = this.snap(start + raw, ids), e1 = this.snap(end + raw, ids)
        let dt = Math.round(s1 !== start + raw ? s1 - start : e1 !== end + raw ? e1 - end : raw)
        dt = Math.max(-start, dt)
        const over = this.rowAt(b), o = over && over.t.id !== t.id ? this.hit(a, b) : null
        this.ghost = {}
        if (o?.kind === 'clip' && o.clip.kind === 'group' && !ids.has(o.clip.id)) { this.ghost.into = o.clip.id; ses.update(c => c); this.paint(); return }
        const to = over && over.t.id !== t.id && (over.t.kind === 'audio') === (t.kind === 'audio') && !over.t.locked && (ids.size === 1 || t.clips.filter(c => ids.has(c.id)).length === ids.size) ? over.t.id : null
        if (to) this.ghost.row = to
        this.ghost.line = start + dt
        ses.update(c => TL.moveClips(c, ids, dt, to)); this.paint()
      },
      up: () => {
        const into = this.ghost.into; this.ghost = {}
        if (!moved) { if (keep && s.selClips.length > 1) E.selectClips([k.id], t.id); E.goTo(h.frame, { keep: true }) }
        else if (into) { ses?.cancel(); E.moveIntoGroup([...ids], into) }
        else ses?.done()
        this.paint()
      },
      cancel: () => { this.ghost = {}; ses?.cancel() },
    }
  }
  private move(e: PointerEvent) {
    const [x, y] = this.xy(e)
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x, y })
    if (this.pinch && this.touches.size >= 2) { const [a, b] = [...this.touches.values()], n = Math.max(1.5, Math.min(120, this.pinch.ppf * Math.max(20, Math.abs(a.x - b.x)) / this.pinch.d)); setLayout({ ppf: n }); this.sx = Math.max(0, this.pinch.at * n - (a.x + b.x) / 2); this.paint(); return }
    if (this.drag) { this.drag.move(x, y, e); return }
    if (e.pointerType !== 'touch') { const h = this.hit(x, y); this.cv.style.cursor = h.kind === 'clip' ? (h.part !== 'body' && !h.track.locked ? 'ew-resize' : 'pointer') : h.kind === 'ruler' ? 'col-resize' : 'default' }
  }
  private up(e: PointerEvent, cancelled = false) {
    clearTimeout(this.hold); this.touches.delete(e.pointerId)
    if (this.pinch) { if (!this.touches.size) this.pinch = null; return }
    const d = this.drag; this.drag = null
    if (d) { if (cancelled) d.cancel?.(); else d.up(e) }
  }
  private wheel(e: WheelEvent) {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey || e.altKey) { this.zoom(this.ppf * Math.exp(-e.deltaY * (Math.abs(e.deltaY) > 40 ? 0.0022 : 0.012)), this.xy(e)[0]); return }
    this.sx = Math.max(0, Math.min(E.length() * this.ppf + 400, this.sx + (e.shiftKey ? e.deltaY : e.deltaX)))
    if (!e.shiftKey && e.deltaY) this.scrollY(this.sy + e.deltaY); else this.paint()
  }
  private double(e: MouseEvent) {
    const h = this.hit(...this.xy(e))
    if (h.kind === 'clip' && h.clip.kind === 'group') E.openGroup(h.clip.id)
    else if (h.kind === 'clip' && h.clip.kind === 'text') { set({ tool: 'move', textEdit: h.clip.id }) }
    else if (h.kind === 'empty' && h.track?.kind === 'draw' && !h.track.locked) {
      const tr = h.track, k = E.targetCel()
      if (k?.next) E.commit('Add frame', E.project() && { ...E.project(), comps: { ...E.project().comps, [E.compId()]: mapTracks(E.comp(), t => (t.id === tr.id ? { ...t, clips: [...t.clips, { ...k.clip, start: h.frame, dur: 1 }].sort((a, b) => a.start - b.start) } : t)) } })
    }
  }
  private menu(cx: number, cy: number) {
    const r = this.cv.getBoundingClientRect(), h = this.hit(cx - r.left, cy - r.top)
    if (h.kind === 'clip') { if (!get().selClips.includes(h.clip.id)) E.selectClips([h.clip.id], h.track.id); set({ menu: { x: cx, y: cy, items: clipMenu(h.clip) } }) }
    else { if (h.kind === 'empty' && h.track) E.setActive(h.track.id); E.goTo(h.frame); set({ menu: { x: cx, y: cy, items: emptyMenu() } }) }
  }
}
export let timeline: TimelineView | null = null
export const setTimeline = (t: TimelineView | null) => { timeline = t }
export function tickStep(ppf: number, fps: number) { for (const s of [1, 2, 5, 10, fps, fps * 2, fps * 5, fps * 10, fps * 30, fps * 60]) if (s * ppf >= 44) return s; return fps * 120 }
let linkKey: object | null = null, linkSet = new Set<ID>()
function linked(k: Clip): boolean {
  const p = E.project()
  if (linkKey !== p.comps) { linkKey = p.comps; const n = new Map<ID, number>(); for (const c of Object.values(p.comps)) for (const t of c.tracks) for (const x of t.clips) if (x.celId) n.set(x.celId, (n.get(x.celId) ?? 0) + 1); linkSet = new Set([...n].filter(([, v]) => v > 1).map(([i]) => i)) }
  return linkSet.has(k.celId!)
}
