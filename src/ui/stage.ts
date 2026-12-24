/** The drawing surface: view navigation, tools and overlays. Works directly on canvas elements, outside React. */
import { Clip, ID, Project, Pt, Rect, Transform, identity, isIdentity } from '../engine/types'
import { clipAt, compLength, findClip, newTrack, patchClip, shownClip } from '../engine/doc'
import { apply, boundsOf, clamp, cornersOf, dist, inPoly, intersect, mapRect, matrixOf, outset, roundOut, union } from '../engine/geom'
import { Surface, ctx2d, makeCanvas } from '../engine/surface'
import { RetouchStroke, Stroke } from '../engine/stroke'
import { floodFill } from '../engine/fill'
import { SelectOp, selectShape, transformSelection } from '../engine/selection'
import { ownTouches } from './tap'
import * as E from '../state/editor'
import { Tool, get, set, useStore } from '../state/store'
import { brushById, prefs, setColor, usePrefs } from '../state/prefs'
import { usedSpace } from '../state/shortcuts'

interface Pointer extends Pt { p: number; type: string; shift: boolean; alt: boolean; ctrl: boolean; t: number; sx: number; sy: number }
interface Job { move(p: Pointer): void; up(p: Pointer): void; cancel(): void }
interface Target { rect: Rect; tf: Transform; clip: Clip | null }
interface Float { celId: ID; before: Project; next: Project | null; hole: Surface; pixels: OffscreenCanvas; rect: Rect; tf: Transform; inv: DOMMatrix; touched: Rect }

const INK = '#e8eaed', BLUE = '#7cc4e8', RED = '#f0604d'
const getVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()

export class Stage {
  private g: CanvasRenderingContext2D
  private o: CanvasRenderingContext2D
  private dpr = 1
  private W = 1; private H = 1 // device pixels
  private job: Job | null = null
  private pointers = new Map<number, Pointer>()
  private gesture: { d: number; cx: number; cy: number; z: number; x: number; y: number; moved: boolean; n: number; t: number } | null = null
  private cache: { key: string; below: OffscreenCanvas; above: OffscreenCanvas | null; index: number } | null = null
  private onion: { key: string; c: OffscreenCanvas } | null = null
  private playBmp: ImageBitmap | null = null
  private float: Float | null = null
  private path: Pt[] = []
  private hover: Pointer | null = null
  private space = false
  private snapLines: { v: number[]; h: number[] } = { v: [], h: [] }
  private ants = 0
  private antTimer = 0
  private off: (() => void)[] = []
  private checker: CanvasPattern | null = null
  private fitted = ''
  op: SelectOp = 'replace'

  constructor(private host: HTMLElement, private main: HTMLCanvasElement, private over: HTMLCanvasElement) {
    this.g = main.getContext('2d')!; this.o = over.getContext('2d')!
    const ro = new ResizeObserver(() => this.resize()); ro.observe(host)
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, opt?: AddEventListenerOptions) => { over.addEventListener(k, f as any, opt); this.off.push(() => over.removeEventListener(k, f as any)) }
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e)); on('pointerup', e => this.up(e)); on('pointercancel', e => this.up(e, true))
    on('pointerleave', () => { this.hover = null; this.overlay() })
    on('wheel', e => this.wheel(e), { passive: false }); on('contextmenu', e => e.preventDefault()); on('dblclick', e => this.double(e))
    this.off.push(ownTouches(over, e => this.double(e)))
    const key = (e: KeyboardEvent) => { if (e.code === 'Space') { const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName); this.space = e.type === 'keydown' && !typing; this.cursor() } }
    window.addEventListener('keydown', key); window.addEventListener('keyup', key)
    this.off.push(() => { ro.disconnect(); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key) })
    this.off.push(E.onPaint(() => this.paint()))
    this.off.push(useStore.subscribe((s, b) => {
      if (s.tool !== b.tool || s.view !== b.view || s.selection !== b.selection || s.ruler !== b.ruler || s.mirror !== b.mirror || s.selClips !== b.selClips || s.project !== b.project || s.path !== b.path) E.repaint()
      if (s.tool !== b.tool) { this.cursor(); if (!['move', 'lasso', 'perspective'].includes(s.tool)) this.settle() }
      if (s.selection !== b.selection) this.antLoop()
    }))
    this.off.push(usePrefs.subscribe(() => E.repaint()))
    const settle = () => this.settle()
    E.settlers.add(settle); this.off.push(() => E.settlers.delete(settle))
    E.playSink.show = b => { this.playBmp = b; this.drawPlayback() }
    E.playSink.size = () => { const p = E.project(), k = Math.min(1, get().view.z * this.dpr); return [Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k))] }
    this.resize(); this.cursor(); this.antLoop()
  }
  destroy() { this.settle(); this.off.forEach(f => f()); clearInterval(this.antTimer); E.playSink.show = null }

  /* ---------- view ---------- */
  private resize() {
    const r = this.host.getBoundingClientRect()
    if (!r.width || !r.height) return
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = Math.round(r.width * this.dpr), H = Math.round(r.height * this.dpr)
    if (W === this.W && H === this.H) return
    const old = { w: this.W / this.dpr, h: this.H / this.dpr }, wasFit = !!get().project && Math.abs(get().view.z - this.fitZoom(old)) < 1e-6
    this.W = this.main.width = this.over.width = W; this.H = this.main.height = this.over.height = H
    this.g = this.main.getContext('2d')!; this.checker = null; this.cache = null
    const id = get().project?.id ?? ''
    if (this.fitted !== id || wasFit) { this.fitted = id; this.fit() }
    else set(s => ({ view: { ...s.view, x: s.view.x + (r.width - old.w) / 2, y: s.view.y + (r.height - old.h) / 2 } }))
    this.paint()
  }
  get size() { return { w: this.W / this.dpr, h: this.H / this.dpr } }
  private fitZoom({ w, h } = this.size) { const p = E.project(); const m = Math.min(w, h) < 520 ? 20 : 48; return Math.max(0.02, Math.min((w - m) / p.width, (h - m) / p.height)) }
  /** Whether the whole canvas is centred in view, as Fit leaves it. */
  isFit() { if (!get().project) return true; const z = this.fitZoom(), p = E.project(), v = get().view, { w, h } = this.size; return Math.abs(v.z / z - 1) < 0.01 && Math.abs(v.x - (w - p.width * z) / 2) < 2 && Math.abs(v.y - (h - p.height * z) / 2) < 2 }
  fit() { this.setView(this.fitZoom(), true) }
  private setView(z: number, center: boolean) { const p = E.project(), { w, h } = this.size, v = get().view; set({ view: center ? { z, x: (w - p.width * z) / 2, y: (h - p.height * z) / 2 } : { ...v, z } }) }
  center() { this.setView(get().view.z, true) }
  actual() { this.zoomTo(1) }
  zoomTo(z: number, at?: Pt) {
    const v = get().view, c = at ?? { x: this.size.w / 2, y: this.size.h / 2 }, n = clamp(z, 0.02, 64), k = n / v.z
    set({ view: { z: n, x: c.x - (c.x - v.x) * k, y: c.y - (c.y - v.y) * k } })
  }
  zoomBy(k: number) { this.zoomTo(get().view.z * k) }
  private M() { const v = get().view, d = this.dpr; return new DOMMatrix([v.z * d, 0, 0, v.z * d, v.x * d, v.y * d]) }
  toDoc(sx: number, sy: number): Pt { const v = get().view; return { x: (sx - v.x) / v.z, y: (sy - v.y) / v.z } }
  docAtCenter() { return this.toDoc(this.size.w / 2, this.size.h / 2) }
  clientToDoc(x: number, y: number) { const r = this.over.getBoundingClientRect(); return this.toDoc(x - r.left, y - r.top) }

  /* ---------- painting ---------- */
  private backdrop(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
    const p = E.project(), v = get().view, d = this.dpr
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
    g.fillStyle = getVar('--stage'); g.fillRect(0, 0, this.W, this.H)
    const x = v.x * d, y = v.y * d, w = p.width * v.z * d, h = p.height * v.z * d
    if (p.background.transparent || !p.background.visible) {
      if (!this.checker) { const c = makeCanvas(20, 20), q = ctx2d(c); q.fillStyle = '#d9dadc'; q.fillRect(0, 0, 20, 20); q.fillStyle = '#c3c5c8'; q.fillRect(0, 0, 10, 10); q.fillRect(10, 10, 10, 10); this.checker = this.g.createPattern(c, 'repeat') }
      g.fillStyle = this.checker!
    } else g.fillStyle = p.background.color
    g.fillRect(x, y, w, h)
  }
  private veil() {
    const p = E.project(), v = get().view, d = this.dpr, g = this.g, a = prefs().dimOutside
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = a; g.globalCompositeOperation = 'source-over'; g.fillStyle = getVar('--stage')
    g.beginPath(); g.rect(0, 0, this.W, this.H); g.rect(v.x * d, v.y * d, p.width * v.z * d, p.height * v.z * d); g.fill('evenodd'); g.globalAlpha = 1
  }
  paint() {
    if (!get().project || get().screen !== 'editor') return
    if (get().playing) { this.drawPlayback(); return }
    const p = E.project(), c = E.comp(), f = get().frame, M = this.M(), g = this.g, act = E.activeTrack(), live = E.liveEdit.surface ? { celId: E.liveEdit.celId!, surface: E.liveEdit.surface } : null
    const smooth = !p.pixelArt && get().view.z * this.dpr < 6, before = act && prefs().onion.on ? { trackId: act.id, draw: (x: any) => this.drawOnion(x) } : null
    const index = act ? c.tracks.indexOf(act) : -1
    if (live && index >= 0 && !act!.clipping && !c.tracks[index + 1]?.clipping) {
      const key = `${this.W}x${this.H}|${JSON.stringify(get().view)}|${f}|${index}`
      if (this.cache?.key !== key) {
        const below = makeCanvas(this.W, this.H), b = ctx2d(below)
        this.backdrop(b); E.renderer.comp(b, this.W, this.H, M, p, c, f, { to: index, smooth })
        if (before) before.draw(b)
        let above: OffscreenCanvas | null = null
        if (c.tracks.slice(index + 1).every(t => t.blend === 'normal' || t.kind === 'audio')) { above = makeCanvas(this.W, this.H); E.renderer.comp(ctx2d(above), this.W, this.H, M, p, c, f, { from: index + 1, smooth }) }
        this.cache = { key, below, above, index }
      }
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
      g.drawImage(this.cache.below, 0, 0)
      E.renderer.comp(g, this.W, this.H, M, p, c, f, { from: index, to: index + 1, live, smooth })
      if (this.cache.above) { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.cache.above, 0, 0) } else E.renderer.comp(g, this.W, this.H, M, p, c, f, { from: index + 1, smooth })
    } else {
      this.cache = null
      this.backdrop(g)
      E.renderer.comp(g, this.W, this.H, M, p, c, f, { live, before, smooth })
    }
    this.veil(); this.overlay()
  }
  private drawPlayback() {
    const p = get().project
    if (!p) return
    this.backdrop(this.g)
    if (this.playBmp) { const v = get().view, d = this.dpr; this.g.imageSmoothingEnabled = !p.pixelArt; this.g.imageSmoothingQuality = 'medium'; this.g.drawImage(this.playBmp, v.x * d, v.y * d, p.width * v.z * d, p.height * v.z * d) }
    this.o.setTransform(1, 0, 0, 1, 0, 0); this.o.clearRect(0, 0, this.W, this.H)
  }
  private drawOnion(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
    const o = prefs().onion, p = E.project(), c = E.comp(), f = get().frame, len = compLength(c), act = E.activeTrack()
    if (!act) return
    const ghosts: { t: number; side: 0 | 1; k: number; comp: typeof c }[] = []
    if (o.scope === 'layer') {
      const clips = act.clips.filter(k => k.kind !== 'audio'), cur = clipAt(act, f), solo = { id: 'onion', name: '', tracks: [{ ...act, clipping: false, holdLast: false, blend: 'normal' as const }] }
      const prev = clips.filter(k => k.start + k.dur <= (cur?.start ?? f)).reverse(), next = clips.filter(k => k.start >= (cur ? cur.start + cur.dur : f + 1))
      if (o.wrap && clips.length > 1) { prev.push(...[...clips].reverse().filter(k => k !== cur && !prev.includes(k))); next.push(...clips.filter(k => k !== cur && !next.includes(k))) }
      const seen = new Set<Clip>()
      for (let i = 0; i < Math.max(o.prev, o.next); i++) for (const [list, side, n] of [[prev, 0, o.prev], [next, 1, o.next]] as const) if (i < n && list[i] && !seen.has(list[i])) { seen.add(list[i]); ghosts.push({ t: list[i].start, side, k: i, comp: solo }) }
    } else {
      const s = E.segs(), i = s.findIndex(x => f >= x.start && f < x.end), at = i < 0 ? s.length : i
      const pick = (j: number, side: 0 | 1, k: number) => {
        const q = s[o.wrap ? ((j % s.length) + s.length) % s.length : j]
        if (!q || q === s[i]) return
        ghosts.push({ t: q.start, side, k, comp: { id: 'onion', name: '', tracks: c.tracks.filter(t => t.kind !== 'audio' && shownClip(t, q.start, len) !== shownClip(t, f, len)) } })
      }
      for (let k = 0; k < o.prev; k++) pick(at - 1 - k, 0, k)
      for (let k = 0; k < o.next; k++) pick(at + 1 + k, 1, k)
    }
    if (!ghosts.length) return
    const key = `${this.W}|${JSON.stringify(get().view)}|${JSON.stringify(o)}|` + ghosts.map(q => q.side + E.renderer.signature(p, q.comp, q.t)).join()
    const ready = ghosts.every(q => q.comp.tracks.every(t => { const k = shownClip(t, q.t, len); return !k || k.kind !== 'cel' || E.cels.peek(k.celId!) }))
    if (this.onion?.key !== key || !ready) {
      const out = makeCanvas(this.W, this.H), q = ctx2d(out)
      for (const h of ghosts.sort((a, b) => b.k - a.k)) {
        const t = makeCanvas(this.W, this.H), x = ctx2d(t)
        E.renderer.comp(x, this.W, this.H, this.M(), p, h.comp, h.t)
        x.setTransform(1, 0, 0, 1, 0, 0)
        if (o.tint) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.72; x.fillStyle = h.side ? o.nextColor : o.prevColor; x.fillRect(0, 0, this.W, this.H) }
        q.globalAlpha = o.opacity * Math.pow(0.62, h.k); q.drawImage(t, 0, 0)
      }
      this.onion = { key: ready ? key : '', c: out }
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.drawImage(this.onion!.c, 0, 0); g.restore()
  }

  /* ---------- overlay ---------- */
  private overlay() {
    const g = this.o, d = this.dpr, s = get(), p = s.project
    if (!p) return
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.W, this.H)
    if (s.playing) return
    g.setTransform(d, 0, 0, d, 0, 0)
    const v = s.view, S = (q: Pt): Pt => ({ x: q.x * v.z + v.x, y: q.y * v.z + v.y }), a = S({ x: 0, y: 0 }), b = S({ x: p.width, y: p.height }), G = p.guides
    const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke() }
    if (G.visible) {
      g.save(); g.beginPath(); g.rect(a.x, a.y, b.x - a.x, b.y - a.y)
      if (G.grid && G.gridSize * v.z >= 3) {
        g.save(); g.clip(); g.strokeStyle = `rgba(90,150,185,${G.gridOpacity})`; g.lineWidth = 1; g.beginPath()
        for (let x = G.gridSize; x < p.width; x += G.gridSize) { const q = Math.round(a.x + x * v.z) + 0.5; g.moveTo(q, a.y); g.lineTo(q, b.y) }
        for (let y = G.gridSize; y < p.height; y += G.gridSize) { const q = Math.round(a.y + y * v.z) + 0.5; g.moveTo(a.x, q); g.lineTo(b.x, q) }
        g.stroke(); g.restore()
      }
      if (G.perspective) {
        g.save(); g.clip(); g.strokeStyle = 'rgba(90,150,185,.45)'; g.lineWidth = 1
        const far = Math.hypot(p.width, p.height) * v.z * 6
        G.vanish.slice(0, G.perspective).forEach(q => { const c = S(q); g.beginPath(); for (let i = 0; i < 48; i++) { const t = i / 48 * Math.PI * 2; g.moveTo(c.x, c.y); g.lineTo(c.x + Math.cos(t) * far, c.y + Math.sin(t) * far) } g.stroke() })
        g.restore()
        g.fillStyle = BLUE; G.vanish.slice(0, G.perspective).forEach(q => { const c = S(q); g.beginPath(); g.arc(c.x, c.y, 6, 0, 7); g.fill() })
      }
      g.restore()
      g.strokeStyle = 'rgba(124,196,232,.8)'; g.lineWidth = 1
      if (G.center) { const m = S({ x: p.width / 2, y: p.height / 2 }); g.setLineDash([6, 4]); line(m.x, a.y, m.x, b.y); line(a.x, m.y, b.x, m.y); g.setLineDash([]) }
      for (const x of G.v) line(S({ x, y: 0 }).x, 0, S({ x, y: 0 }).x, this.size.h)
      for (const y of G.h) line(0, S({ x: 0, y }).y, this.size.w, S({ x: 0, y }).y)
    }
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1; g.strokeRect(a.x - 0.5, a.y - 0.5, b.x - a.x + 1, b.y - a.y + 1)
    if (s.mirror.v || s.mirror.h) { const m = S(s.mirror); g.strokeStyle = RED; g.setLineDash([8, 5]); if (s.mirror.v) line(m.x, a.y - 30, m.x, b.y + 30); if (s.mirror.h) line(a.x - 30, m.y, b.x + 30, m.y); g.setLineDash([]); g.fillStyle = RED; g.beginPath(); g.arc(m.x, m.y, 5, 0, 7); g.fill() }
    if (s.ruler.on) this.drawRuler(g, S)
    g.strokeStyle = RED; g.lineWidth = 1
    for (const x of this.snapLines.v) line(S({ x, y: 0 }).x, a.y - 20, S({ x, y: 0 }).x, b.y + 20)
    for (const y of this.snapLines.h) line(a.x - 20, S({ x: 0, y }).y, b.x + 20, S({ x: 0, y }).y)
    if (s.selection && !this.float) this.antsPath(g, s.selection.outline, new DOMMatrix([v.z, 0, 0, v.z, v.x, v.y]))
    if (this.path.length > 1) { g.beginPath(); this.path.map(S).forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); if (prefs().select.mode === 'rect') g.closePath(); g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke() }
    const t = this.target()
    if (t) this.drawHandles(g, t, S)
    this.drawCursor(g)
  }
  private antsPath(g: CanvasRenderingContext2D, path: Path2D, m: DOMMatrix) {
    const q = new Path2D(); q.addPath(path, m)
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,.85)'; g.setLineDash([]); g.stroke(q)
    g.strokeStyle = '#fff'; g.setLineDash([5, 5]); g.lineDashOffset = -this.ants; g.stroke(q); g.setLineDash([]); g.lineDashOffset = 0
  }
  private antLoop() {
    clearInterval(this.antTimer); this.antTimer = 0
    if (get().selection) this.antTimer = window.setInterval(() => { if (document.hidden || this.job) return; this.ants = (this.ants + 1) % 10; this.overlay() }, 110)
  }
  private drawRuler(g: CanvasRenderingContext2D, S: (p: Pt) => Pt) {
    const r = get().ruler, c = S(r), z = get().view.z
    g.save(); g.translate(c.x, c.y); g.rotate(r.angle)
    g.fillStyle = 'rgba(38,40,43,.82)'; g.strokeStyle = BLUE; g.lineWidth = 1.5
    if (r.kind === 'line') {
      const L = 2000; g.fillRect(-L, 0, 2 * L, 44); g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke()
      g.lineWidth = 1; g.strokeStyle = 'rgba(232,234,237,.5)'; g.beginPath(); for (let i = -120; i <= 120; i++) { g.moveTo(i * 12, 1); g.lineTo(i * 12, i % 5 ? 7 : 13) } g.stroke()
    } else { g.beginPath(); g.ellipse(0, 0, r.rx * z, r.ry * z, 0, 0, 7); g.stroke(); this.dot(g, r.rx * z, 0); this.dot(g, 0, r.ry * z) }
    const h = this.rulerSpin(); g.rotate(-r.angle); g.translate(-c.x, -c.y)
    this.dot(g, c.x, c.y); g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(h.x, h.y); g.strokeStyle = BLUE; g.stroke(); this.dot(g, h.x, h.y, true)
    g.restore()
  }
  private rulerSpin(): Pt { const r = get().ruler, v = get().view; return { x: r.x * v.z + v.x + Math.cos(r.angle) * 90, y: r.y * v.z + v.y + Math.sin(r.angle) * 90 } }
  private dot(g: CanvasRenderingContext2D, x: number, y: number, round = false) {
    g.beginPath(); if (round) g.arc(x, y, 5.5, 0, 7); else g.rect(x - 4.5, y - 4.5, 9, 9)
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#1b6f99'; g.lineWidth = 1.5; g.stroke()
  }
  private drawCursor(g: CanvasRenderingContext2D) {
    const h = this.hover, t = get().tool
    if (!h || h.type === 'touch' || this.space) return
    const size = this.toolSize(t)
    if (!size) return
    const r = Math.max(1.5, size * get().view.z / 2)
    g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.75)'
    if (t === 'brush' && brushById(prefs().brushId).pixel) { const s = Math.round(size), q = { x: Math.floor(h.x - (s - 1) / 2), y: Math.floor(h.y - (s - 1) / 2) }, v = get().view; g.strokeRect(q.x * v.z + v.x, q.y * v.z + v.y, s * v.z, s * v.z); g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeRect(q.x * v.z + v.x + 1, q.y * v.z + v.y + 1, s * v.z - 2, s * v.z - 2); return }
    g.beginPath(); g.arc(h.sx, h.sy, r, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(h.sx, h.sy, Math.max(0.5, r - 1), 0, 7); g.stroke()
  }
  private toolSize(t: Tool) { const p = prefs(); return t === 'brush' ? brushById(p.brushId).size : t === 'pencil' ? brushById(p.pencilId).size : t === 'eraser' ? brushById(p.eraserId).size : t === 'blur' || t === 'smudge' ? p.retouch[t].size : 0 }
  private cursor() {
    const t = get().tool
    this.over.style.cursor = this.space || t === 'hand' ? 'grab' : this.toolSize(t) ? 'none' : t === 'text' ? 'text' : t === 'move' ? 'default' : 'crosshair'
  }

  /* ---------- transform handles ---------- */
  private target(): Target | null {
    const s = get()
    if (this.float) return { rect: this.float.rect, tf: this.float.tf, clip: null }
    if (!['move', 'perspective', 'lasso'].includes(s.tool)) return null
    if (s.selection) return { rect: { x: s.selection.x, y: s.selection.y, w: s.selection.w, h: s.selection.h }, tf: identity(s.selection.x + s.selection.w / 2, s.selection.y + s.selection.h / 2), clip: null }
    if (s.tool === 'lasso') return null
    const f = E.selectedClip()
    if (!f || f.clip.kind === 'audio' || s.frame < f.clip.start || s.frame >= f.clip.start + f.clip.dur) return null
    return { rect: E.renderer.contentRect(E.project(), f.clip), tf: f.clip.tf, clip: f.clip }
  }
  private quad(t: Target): Pt[] { const m = matrixOf(t.tf), v = get().view; return cornersOf(t.rect, t.tf).map(q => apply(m, q)).map(q => ({ x: q.x * v.z + v.x, y: q.y * v.z + v.y })) }
  private spin(q: Pt[]): Pt { const m = { x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 }, c = { x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 }, l = Math.max(1, dist(m, c)); return { x: m.x + (m.x - c.x) / l * 26, y: m.y + (m.y - c.y) / l * 26 } }
  private drawHandles(g: CanvasRenderingContext2D, t: Target, S: (p: Pt) => Pt) {
    const q = this.quad(t)
    g.beginPath(); q.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.stroke(); g.strokeStyle = BLUE; g.lineWidth = 1.5; g.stroke()
    q.forEach(c => this.dot(g, c.x, c.y, get().tool === 'perspective'))
    if (get().tool === 'perspective') return
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; if (dist(a, b) > 46) this.dot(g, (a.x + b.x) / 2, (a.y + b.y) / 2) }
    const s = this.spin(q); g.beginPath(); g.moveTo((q[0].x + q[1].x) / 2, (q[0].y + q[1].y) / 2); g.lineTo(s.x, s.y); g.strokeStyle = BLUE; g.stroke(); this.dot(g, s.x, s.y, true)
    const c = S(apply(matrixOf(t.tf), { x: t.tf.ax, y: t.tf.ay })); g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.moveTo(c.x - 7, c.y); g.lineTo(c.x + 7, c.y); g.moveTo(c.x, c.y - 7); g.lineTo(c.x, c.y + 7); g.stroke(); g.beginPath(); g.arc(c.x, c.y, 4, 0, 7); g.strokeStyle = '#1b6f99'; g.stroke()
  }
  private hitHandle(t: Target, p: Pointer): string | null {
    const q = this.quad(t), R = p.type === 'touch' ? 24 : 11, at = { x: p.sx, y: p.sy }
    for (let i = 0; i < 4; i++) if (dist(q[i], at) < R) return 'c' + i
    if (get().tool !== 'perspective') {
      if (dist(this.spin(q), at) < R) return 'spin'
      for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; if (dist(a, b) > 46 && dist({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, at) < R) return 's' + i }
      const v = get().view, c = apply(matrixOf(t.tf), { x: t.tf.ax, y: t.tf.ay })
      if (get().anchorEdit && dist({ x: c.x * v.z + v.x, y: c.y * v.z + v.y }, at) < R) return 'anchor'
    }
    return inPoly(q, at) ? 'move' : null
  }
  private snapMove(r: Rect): Pt {
    const G = E.project().guides, p = E.project(), tol = 7 / get().view.z
    this.snapLines = { v: [], h: [] }
    if (!prefs().snapping || !G.snap) return { x: 0, y: 0 }
    const best = (vals: number[], lines: number[]) => { let d = Infinity, l = 0; for (const a of vals) for (const b of lines) if (Math.abs(b - a) < Math.abs(d)) { d = b - a; l = b } return Math.abs(d) < tol ? { d, l } : null }
    const grid = (n: number, end: number) => (G.grid ? [Math.round(n / G.gridSize) * G.gridSize, Math.round(end / G.gridSize) * G.gridSize] : [])
    const X = best([r.x, r.x + r.w / 2, r.x + r.w], [0, p.width / 2, p.width, ...G.v, ...grid(r.x, r.x + r.w)]), Y = best([r.y, r.y + r.h / 2, r.y + r.h], [0, p.height / 2, p.height, ...G.h, ...grid(r.y, r.y + r.h)])
    if (X) this.snapLines.v = [X.l]
    if (Y) this.snapLines.h = [Y.l]
    return { x: X?.d ?? 0, y: Y?.d ?? 0 }
  }
  private transformJob(t: Target, kind: string, p0: Pointer): Job {
    const tf0 = t.tf, m0 = matrixOf(tf0), inv0 = m0.inverse(), r = t.rect
    const session = t.clip ? E.drag(kind === 'move' ? 'Move' : kind === 'spin' ? 'Rotate' : kind === 'anchor' ? 'Move anchor' : get().tool === 'perspective' ? 'Perspective' : 'Scale') : null
    const id = t.clip?.id
    const put = (tf: Transform) => { if (session) session.update(c => patchClip(c, id!, { tf })); else { this.float!.tf = tf; this.renderFloat() } }
    if (!t.clip && !this.float && !this.lift()) return this.idle()
    const pts = cornersOf(r), mids = [0, 1, 2, 3].map(i => ({ x: (pts[i].x + pts[(i + 1) % 4].x) / 2, y: (pts[i].y + pts[(i + 1) % 4].y) / 2 }))
    let moved = false
    const calc = (p: Pointer): Transform => {
      if (kind === 'move') {
        let dx = p.x - p0.x, dy = p.y - p0.y
        if (p.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        const s = this.snapMove(boundsOf(cornersOf(r, tf0).map(q => apply(m0, q)).map(q => ({ x: q.x + dx, y: q.y + dy }))))
        dx += s.x; dy += s.y
        const whole = tf0.sx === 1 && tf0.sy === 1 && !tf0.rot
        return { ...tf0, x: whole ? Math.round(tf0.x + dx) : tf0.x + dx, y: whole ? Math.round(tf0.y + dy) : tf0.y + dy }
      }
      if (kind === 'spin') {
        const c = apply(m0, { x: tf0.ax, y: tf0.ay })
        let a = tf0.rot + Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(p0.y - c.y, p0.x - c.x)
        const st = Math.PI / 12
        if (p.shift) a = Math.round(a / st) * st
        else if (prefs().snapping && Math.abs(a - Math.round(a / (st * 3)) * st * 3) < 0.03) a = Math.round(a / (st * 3)) * st * 3
        return { ...tf0, rot: a }
      }
      const q = apply(inv0, p)
      if (kind === 'anchor') { const w = apply(m0, q); return { ...tf0, ax: q.x, ay: q.y, x: w.x - q.x, y: w.y - q.y } }
      const i = +kind[1]
      if (get().tool === 'perspective') { const s = apply(inv0, p0), k = [...(tf0.corners ?? [0, 0, 0, 0, 0, 0, 0, 0])]; k[i * 2] += q.x - s.x; k[i * 2 + 1] += q.y - s.y; return { ...tf0, corners: k as Transform['corners'] } }
      const H = kind[0] === 'c' ? pts[i] : mids[i], F = p.alt ? { x: tf0.ax, y: tf0.ay } : kind[0] === 'c' ? pts[(i + 2) % 4] : mids[(i + 2) % 4]
      const ratio = (a: number, b: number) => { const v = Math.abs(b) < 1e-6 ? 1 : a / b; return Math.abs(v) < 0.01 ? 0.01 * (v < 0 ? -1 : 1) : v }
      let fx = ratio(q.x - F.x, H.x - F.x), fy = ratio(q.y - F.y, H.y - F.y)
      if (kind[0] === 'c' && !p.shift) { const u = ((q.x - F.x) * (H.x - F.x) + (q.y - F.y) * (H.y - F.y)) / ((H.x - F.x) ** 2 + (H.y - F.y) ** 2); fx = fy = Math.abs(u) < 0.01 ? 0.01 : u }
      if (kind[0] === 's') { if (i % 2) fy = 1; else fx = 1 }
      const n = { ...tf0, sx: tf0.sx * fx, sy: tf0.sy * fy }, a = apply(m0, F), b = apply(matrixOf(n), F)
      return { ...n, x: n.x + a.x - b.x, y: n.y + a.y - b.y }
    }
    return {
      move: p => { if (!moved && Math.hypot(p.sx - p0.sx, p.sy - p0.sy) < 2) return; moved = true; put(calc(p)) },
      up: () => { this.snapLines = { v: [], h: [] }; session?.done(); E.repaint() },
      cancel: () => { this.snapLines = { v: [], h: [] }; if (session) session.cancel(); else if (this.float) { this.float.tf = tf0; this.renderFloat() } },
    }
  }
  private idle = (): Job => ({ move() {}, up() {}, cancel() {} })

  /** Cuts the selected pixels loose so they can be transformed without touching the rest. */
  lift(): boolean {
    const s = get().selection, t = E.targetCel(false), src = t && E.cels.peek(t.clip.celId!)
    if (!s || !t || !src) { if (s && !t) E.settle(); return false }
    const inv = matrixOf(t.clip.tf).inverse(), M = matrixOf(t.clip.tf), pixels = makeCanvas(s.w, s.h), g = ctx2d(pixels)
    g.setTransform(new DOMMatrix([1, 0, 0, 1, -s.x, -s.y]).multiply(M)); src.drawTo(g)
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(s.canvas, 0, 0)
    const hole = src.clone()
    if (!hole.empty) { hole.home(); hole.ctx.transform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f); hole.ctx.globalCompositeOperation = 'destination-out'; hole.ctx.drawImage(s.canvas, s.x, s.y); hole.home() }
    const rect = { x: s.x, y: s.y, w: s.w, h: s.h }
    this.float = { celId: t.clip.celId!, before: E.project(), next: null, hole, pixels, rect, tf: identity(s.x + s.w / 2, s.y + s.h / 2), inv, touched: roundOut(outset(mapRect(inv, rect), 1)) }
    set(x => ({ floating: x.floating + 1 })); this.renderFloat()
    return true
  }
  private floatBounds(f: Float) { return roundOut(outset(boundsOf(cornersOf(f.rect, f.tf).map(q => apply(f.inv, apply(matrixOf(f.tf), q)))), 2)) }
  private stampFloat(f: Float, s: Surface) {
    const b = this.floatBounds(f)
    if (!s.ensure(b)) return
    s.home()
    const m = f.inv.multiply(matrixOf(f.tf))
    if (f.tf.corners) {
      const tmp = makeCanvas(b.w, b.h), g = ctx2d(tmp)
      E.renderer.warpInto(g, f.pixels, f.rect, f.tf, new DOMMatrix([1, 0, 0, 1, -b.x, -b.y]).multiply(f.inv))
      s.ctx.drawImage(tmp, b.x, b.y)
    } else { s.ctx.imageSmoothingEnabled = !E.project().pixelArt; s.ctx.imageSmoothingQuality = 'high'; s.ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f); s.ctx.drawImage(f.pixels, f.rect.x, f.rect.y) }
    s.home()
  }
  private renderFloat() {
    const f = this.float
    if (!f) return
    const s = f.hole.clone(); this.stampFloat(f, s)
    E.liveEdit.celId = f.celId; E.liveEdit.surface = s
    E.repaint()
  }
  /** Current placement of the floating pixels, or of the selection before it is lifted. */
  floatTf(): Transform | null { return this.float?.tf ?? null }
  setFloatTf(tf: Transform) { if (!this.float && !this.lift()) return; this.float!.tf = tf; this.renderFloat(); set(x => ({ floating: x.floating + 1 })) }
  cancelFloat() { if (!this.float) return; this.float = null; E.liveEdit.celId = E.liveEdit.surface = null; set({ floating: 0 }); E.repaint() }
  /** Finishes unfinished work: a floating selection or a stroke in progress. */
  settle() {
    if (this.job) { const j = this.job; this.job = null; j.cancel() }
    const f = this.float
    if (!f) return
    this.float = null; E.liveEdit.celId = E.liveEdit.surface = null
    if (!isIdentity(f.tf)) {
      const area = union(f.touched, this.floatBounds(f)), sel = get().selection, a = E.cels.limit ? intersect(area, E.cels.limit) : area, out = f.hole.clone()
      this.stampFloat(f, out)
      if (a) E.paint('Transform selection', f.celId, a, s => s.put(out.crop(a), a))
      if (sel) set({ selection: f.tf.corners ? null : transformSelection(sel, matrixOf(f.tf), E.workArea()) })
    }
    set({ floating: 0 }); E.repaint()
  }

  /* ---------- input ---------- */
  private read(e: PointerEvent | MouseEvent): Pointer {
    const r = this.over.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, pe = e as PointerEvent
    return { ...this.toDoc(sx, sy), sx, sy, p: pe.pointerType === 'pen' ? pe.pressure || 0.01 : 1, type: pe.pointerType ?? 'mouse', shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, t: e.timeStamp }
  }
  private down(e: PointerEvent) {
    if (get().menu) set({ menu: null })
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const p = this.read(e)
    try { this.over.setPointerCapture(e.pointerId) } catch { /* synthetic events have no capture */ }
    this.pointers.set(e.pointerId, p)
    if (get().playing) { E.pause(); this.pointers.delete(e.pointerId); return }
    if (e.pointerType === 'touch') {
      const n = [...this.pointers.values()].filter(q => q.type === 'touch').length
      if (n >= 2) { // a second finger means navigation, never drawing
        if (this.job) { const j = this.job; this.job = null; j.cancel() }
        this.startGesture(n); return
      }
      if (prefs().penOnly && !['move', 'hand', 'text'].includes(get().tool)) { this.job = this.panJob(p); return }
    }
    if (this.space) usedSpace()
    if (e.button === 1 || this.space || (get().tool === 'hand' && e.button === 0)) { this.over.style.cursor = 'grabbing'; this.job = this.panJob(p); return }
    if (e.button !== 0 && e.button !== 5) return
    this.job = this.begin(p, e.button === 5 || (e.buttons & 32) > 0)
  }
  private startGesture(n: number) {
    const [a, b] = [...this.pointers.values()], v = get().view
    this.gesture = { d: Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy)), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2, z: v.z, x: v.x, y: v.y, moved: this.gesture?.moved ?? false, n: Math.max(n, this.gesture?.n ?? 0), t: this.gesture?.t ?? performance.now() }
  }
  private move(e: PointerEvent) {
    const p = this.read(e)
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p)
    if (this.gesture) {
      const q = [...this.pointers.values()]
      if (q.length < 2) return
      const [a, b] = q, w = this.gesture, d = Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy)), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2
      if (Math.abs(d - w.d) > 12 || Math.hypot(cx - w.cx, cy - w.cy) > 10) w.moved = true
      if (w.moved) { const z = clamp(w.z * d / w.d, 0.02, 64), k = z / w.z; set({ view: { z, x: cx - (w.cx - w.x) * k, y: cy - (w.cy - w.y) * k } }) }
      return
    }
    this.hover = p
    if (this.job) { const list = e.getCoalescedEvents?.() ?? []; for (const c of list.length ? list : [e]) this.job.move(this.read(c)) }
    this.overlay()
  }
  private up(e: PointerEvent, cancelled = false) {
    const p = this.read(e)
    this.pointers.delete(e.pointerId)
    if (this.gesture) {
      if (this.pointers.size === 0) {
        const w = this.gesture; this.gesture = null
        if (!w.moved && performance.now() - w.t < 350) void (w.n >= 3 ? E.redo() : E.undo())
      } else if (this.pointers.size >= 2) this.startGesture(this.pointers.size)
      return
    }
    const j = this.job
    this.job = null
    if (j) { if (cancelled) j.cancel(); else j.up(p) }
    this.cursor(); this.overlay()
  }
  private wheel(e: WheelEvent) {
    e.preventDefault()
    if (get().playing) E.pause()
    const r = this.over.getBoundingClientRect(), at = { x: e.clientX - r.left, y: e.clientY - r.top }
    const mouse = e.deltaMode === 1 || (Math.abs(e.deltaY) >= 60 && !e.deltaX && Number.isInteger(e.deltaY))
    if (e.ctrlKey || e.metaKey) this.zoomTo(get().view.z * Math.exp(-e.deltaY * (mouse ? 0.0018 : 0.012)), at)
    else if (mouse && !e.shiftKey) this.zoomTo(get().view.z * Math.exp(-Math.sign(e.deltaY) * 0.16), at)
    else set(s => ({ view: { ...s.view, x: s.view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: s.view.y - (e.shiftKey ? 0 : e.deltaY) } }))
  }
  private panJob(p0: Pointer): Job { const v = get().view; return { move: p => set({ view: { ...v, x: v.x + p.sx - p0.sx, y: v.y + p.sy - p0.sy } }), up() {}, cancel: () => set({ view: v }) } }
  private double(e: MouseEvent) {
    const p = this.read(e)
    if (get().tool !== 'move') return
    const c = this.pick(p)
    if (c?.kind === 'group') E.openGroup(c.id)
    else if (c?.kind === 'text') set({ textEdit: c.id })
  }
  /** Topmost visible thing under the pointer. */
  private pick(q: Pt): Clip | null {
    const p = E.project(), c = E.comp(), f = get().frame, len = compLength(c)
    for (const t of [...c.tracks].reverse()) {
      if (t.kind === 'audio' || !t.visible || t.locked) continue
      const k = shownClip(t, f, len)
      if (!k || k.hidden) continue
      const g = ctx2d(makeCanvas(1, 1))
      E.renderer.comp(g, 1, 1, new DOMMatrix([1, 0, 0, 1, -q.x, -q.y]), p, { id: 'pick', name: '', tracks: [{ ...newTrack('draw', ''), clips: [{ ...k, start: 0, dur: 1e7, offset: k.offset - k.start, opacity: 1 }] }] }, f)
      if (g.getImageData(0, 0, 1, 1).data[3] > 8) return k
    }
    return null
  }

  private begin(p: Pointer, flipped: boolean): Job | null {
    const s = get(), t = s.tool, G = E.project().guides, near = (a: Pt, r = p.type === 'touch' ? 26 : 12) => Math.hypot(a.x * s.view.z + s.view.x - p.sx, a.y * s.view.z + s.view.y - p.sy) < r
    if (s.ruler.on) {
      const spin = this.rulerSpin(), r = s.ruler, c = Math.cos(r.angle), n = Math.sin(r.angle), upd = (f: (q: Pointer) => Partial<typeof r>): Job => ({ move: q => set({ ruler: { ...get().ruler, ...f(q) } }), up() {}, cancel: () => set({ ruler: r }) })
      if (Math.hypot(spin.x - p.sx, spin.y - p.sy) < 16) return upd(q => { let a = Math.atan2(q.y - r.y, q.x - r.x); if (q.shift) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; return { angle: a } })
      if (near(r, 16)) return upd(q => ({ x: r.x + q.x - p.x, y: r.y + q.y - p.y }))
      if (r.kind === 'ellipse') {
        if (near({ x: r.x + r.rx * c, y: r.y + r.rx * n })) return upd(q => ({ rx: Math.max(4, Math.hypot(q.x - r.x, q.y - r.y)), ...(q.shift ? { ry: Math.hypot(q.x - r.x, q.y - r.y) } : {}) }))
        if (near({ x: r.x - r.ry * n, y: r.y + r.ry * c })) return upd(q => ({ ry: Math.max(4, Math.hypot(q.x - r.x, q.y - r.y)), ...(q.shift ? { rx: Math.hypot(q.x - r.x, q.y - r.y) } : {}) }))
      }
    }
    if ((s.mirror.v || s.mirror.h) && near(s.mirror)) { const m = s.mirror; return { move: q => set({ mirror: { ...m, x: Math.round(m.x + q.x - p.x), y: Math.round(m.y + q.y - p.y) } }), up() {}, cancel: () => set({ mirror: m }) } }
    if (G.visible && G.perspective) { const i = G.vanish.slice(0, G.perspective).findIndex(v => near(v)); if (i >= 0) { const v0 = G.vanish[i]; let last = G; return { move: q => { last = { ...G, vanish: G.vanish.map((v, j) => (j === i ? { x: v0.x + q.x - p.x, y: v0.y + q.y - p.y } : v)) }; set(x => ({ project: { ...x.project!, guides: last } })) }, up: () => { set(x => ({ project: { ...x.project!, guides: G } })); E.setProject({ guides: last }, 'Move vanishing point') }, cancel: () => set(x => ({ project: { ...x.project!, guides: G } })) } } }
    switch (t) {
      case 'brush': case 'pencil': case 'eraser':
        if (p.alt && t !== 'eraser') return this.dropper(p)
        return this.strokeJob(p, t === 'eraser' || flipped)
      case 'shape': return this.shapeJob(p)
      case 'blur': case 'smudge': return this.retouchJob(p, t)
      case 'fill': void this.fill(p); return null
      case 'eyedropper': return this.dropper(p)
      case 'text': { const k = this.pick(p); if (k?.kind === 'text') { E.selectClips([k.id], findClip(E.comp(), k.id)!.track.id); set({ textEdit: k.id }); return null } void E.addText(p.x, p.y); return null }
      case 'lasso': return this.lassoJob(p)
      case 'move': case 'perspective': return this.moveJob(p)
      default: return null
    }
  }
  private dropper(p: Pointer): Job {
    const take = (q: Pointer) => {
      const g = ctx2d(makeCanvas(1, 1)), pr = E.project()
      if (pr.background.visible && !pr.background.transparent) { g.fillStyle = pr.background.color; g.fillRect(0, 0, 1, 1) }
      E.renderer.comp(g, 1, 1, new DOMMatrix([1, 0, 0, 1, -Math.floor(q.x), -Math.floor(q.y)]), pr, E.comp(), get().frame)
      const d = g.getImageData(0, 0, 1, 1).data
      if (d[3] > 8) setColor('#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''), q.ctrl)
    }
    take(p)
    return { move: take, up: () => { setColor(prefs().color, false, true) }, cancel() {} }
  }
  private moveJob(p: Pointer): Job | null {
    const t = this.target(), hit = t && this.hitHandle(t, p)
    if (t && hit) { const f = t.clip && findClip(E.comp(), t.clip.id); if (f?.track.locked) { E.targetCel(); return null } if (hit !== 'move' || get().tool !== 'perspective') return this.transformJob(t, hit, p) }
    if (get().selection) { this.settle(); set({ selection: null }); return null }
    const G = E.project().guides, tol = 6 / get().view.z
    if (G.visible && !hit) for (const ax of ['v', 'h'] as const) { const i = G[ax].findIndex(v => Math.abs(v - (ax === 'v' ? p.x : p.y)) < tol); if (i >= 0) return this.guideJob(ax, i) }
    const k = this.pick(p)
    if (!k) { E.selectClips([]); return null }
    E.selectClips([k.id], findClip(E.comp(), k.id)!.track.id)
    const n = this.target()
    return n && get().tool === 'move' ? this.transformJob(n, 'move', p) : null
  }
  private guideJob(ax: 'v' | 'h', i: number): Job {
    const G = E.project().guides, size = ax === 'v' ? E.project().width : E.project().height
    let val = G[ax][i]
    const show = (list: number[]) => set(s => ({ project: { ...s.project!, guides: { ...G, [ax]: list } } }))
    return { move: q => { val = Math.round(ax === 'v' ? q.x : q.y); show(G[ax].map((v, j) => (j === i ? val : v))) }, up: () => { show(G[ax]); const out = val < 0 || val > size; E.setProject({ guides: { ...G, [ax]: out ? G[ax].filter((_, j) => j !== i) : G[ax].map((v, j) => (j === i ? val : v)) } }, out ? 'Remove guide' : 'Move guide') }, cancel: () => show(G[ax]) }
  }
  private lassoJob(p: Pointer): Job {
    const s = get(), t = this.target(), op: SelectOp = p.shift ? 'add' : p.alt ? 'subtract' : this.op
    if (t && op === 'replace') { const h = this.hitHandle(t, p); if (h) return this.transformJob(t, h, p) }
    this.settle()
    const { mode, feather } = prefs().select
    this.path = [p]
    let far = false
    return {
      move: q => { if (Math.hypot(q.sx - p.sx, q.sy - p.sy) > 3) far = true; this.path = mode === 'rect' ? [{ x: p.x, y: p.y }, { x: q.x, y: p.y }, { x: q.x, y: q.y }, { x: p.x, y: q.y }] : [...this.path, { x: q.x, y: q.y }] },
      up: () => { const path = mode === 'rect' ? this.path.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) })) : this.path; this.path = []; set({ selection: far ? selectShape(get().selection, path, op, feather, E.workArea()) : op === 'replace' ? null : s.selection }) },
      cancel: () => { this.path = [] },
    }
  }

  /** Shared life cycle of anything that paints: find the drawing, wait until it is decoded, show it live, commit once. */
  private painting<T extends { live: Surface; bounds: Rect | null; flush(): boolean; end?(): void }>(label: string, first: Pointer, make: (target: Surface, inv: DOMMatrix) => T, feed: (s: T, p: Pointer, prev: Pointer | null) => void, done?: () => void): Job | null {
    this.settle()
    const t = E.targetCel()
    if (!t) return null
    const id = t.clip.celId!, before = E.project(), inv = matrixOf(t.clip.tf).inverse()
    let s: T | null = null, prev: Pointer | null = null, over = false
    const wait: Pointer[] = [first]
    const push = (p: Pointer) => { feed(s!, p, prev); prev = p; if (s!.flush()) { E.liveEdit.surface = s!.live; E.repaint() } }
    const start = (surf: Surface) => { if (over) return; s = make(surf, inv); E.liveEdit.celId = id; if (t.next) set({ project: t.next }); wait.splice(0).forEach(push) }
    const finish = () => {
      over = true
      if (!s) return
      s.end?.(); s.flush()
      E.liveEdit.celId = E.liveEdit.surface = null
      if (t.next) set({ project: before })
      const r = s.bounds && roundOut(s.bounds), live = s.live
      if (r) { E.paint(label, id, r, x => x.put(live.crop(r), r), t.next ?? undefined); done?.() }
      live.release(); E.repaint()
    }
    const now = E.cels.peek(id)
    let late = false
    if (now) start(now); else void E.cels.ensure(id).then(x => { start(x); if (late) finish() })
    return { move: p => { if (s) push(p); else wait.push(p) }, up: () => { if (s) finish(); else late = true }, cancel: () => { over = true; E.liveEdit.celId = E.liveEdit.surface = null; if (s && t.next) set({ project: before }); E.repaint() } }
  }
  private strokeJob(p: Pointer, erase: boolean): Job | null {
    const r = prefs(), s = get(), brush = brushById(erase ? r.eraserId : s.tool === 'pencil' ? r.pencilId : r.brushId), guide = this.constraint(p), sel = s.selection
    const straight = p.shift
    return this.painting(erase ? 'Erase' : brush.name, p, (target, inv) => new Stroke({ brush, color: r.color, mode: erase ? 'erase' : 'paint', target, inv, mirror: s.mirror.v || s.mirror.h ? s.mirror : null, mask: sel, alphaLock: E.activeTrack()?.alphaLock, pressure: p.type === 'pen', limit: E.cels.limit }),
      (st, q, prev) => {
        if (straight) {
          let x = q.x, y = q.y
          if (q.shift) { const a = Math.round(Math.atan2(y - p.y, x - p.x) / (Math.PI / 12)) * Math.PI / 12, d = Math.hypot(x - p.x, y - p.y); x = p.x + Math.cos(a) * d; y = p.y + Math.sin(a) * d }
          st.restart(); st.line({ x: p.x, y: p.y, p: 0.8 }, { x: x + 0.01, y, p: 0.8 }); return
        }
        const c = guide(q); if (c) st.add(c.x, c.y, q.p, prev ? q.t - prev.t : 8)
      }, () => { if (!erase) setColor(prefs().color, false, prefs().recent[0] !== prefs().color) })
  }
  /** Rulers and perspective guides pull the pen onto their edge. */
  private constraint(p0: Pointer): (p: Pointer) => Pt | null {
    const { ruler: r, view } = get(), G = E.project().guides
    if (r.on) {
      const c = Math.cos(r.angle), n = Math.sin(r.angle), local = (p: Pt) => { const x = p.x - r.x, y = p.y - r.y; return { x: x * c + y * n, y: -x * n + y * c } }, world = (q: Pt) => ({ x: r.x + q.x * c - q.y * n, y: r.y + q.x * n + q.y * c })
      const on = (q: Pt) => { if (r.kind === 'line') return { x: q.x, y: 0 }; const a = Math.atan2(q.y / r.ry, q.x / r.rx); return { x: Math.cos(a) * r.rx, y: Math.sin(a) * r.ry } }
      const l = local(p0), e = on(l), size = this.toolSize(get().tool) / 2
      if (dist(l, e) < 46 / view.z + size) return p => world(on(local(p)))
    }
    if (G.visible && G.perspective && G.perspectiveSnap) {
      let dir: Pt | null = null
      return p => {
        if (!dir) {
          const dx = p.x - p0.x, dy = p.y - p0.y, d = Math.hypot(dx, dy)
          if (d * view.z < 7) return null
          let best = -1
          for (const v of [...G.vanish.slice(0, G.perspective).map(v => ({ x: v.x - p0.x, y: v.y - p0.y })), ...(G.perspective < 3 ? [{ x: 0, y: 1 }] : []), ...(G.perspective === 1 ? [{ x: 1, y: 0 }] : [])]) { const l = Math.hypot(v.x, v.y) || 1, k = Math.abs((v.x * dx + v.y * dy) / l / d); if (k > best) { best = k; dir = { x: v.x / l, y: v.y / l } } }
        }
        const k = (p.x - p0.x) * dir!.x + (p.y - p0.y) * dir!.y
        return { x: p0.x + dir!.x * k, y: p0.y + dir!.y * k }
      }
    }
    return p => p
  }
  private retouchJob(p: Pointer, kind: 'blur' | 'smudge'): Job | null {
    const o = prefs().retouch[kind]
    return this.painting(kind === 'blur' ? 'Blur' : 'Smudge', p, (target, inv) => new RetouchStroke({ kind, ...o, target, inv, mask: get().selection, pressure: p.type === 'pen' }), (s, q) => s.add(q.x, q.y, q.p))
  }
  private shapeJob(p0: Pointer): Job | null {
    const o = prefs().shape, s = get(), G = E.project().guides, snap = (p: Pt): Pt => {
      if (!prefs().snapping || !G.visible) return p
      const tol = 8 / s.view.z, near = (v: number, list: number[]) => list.find(x => Math.abs(x - v) < tol) ?? v
      return { x: near(p.x, [...G.v, ...(G.center ? [E.project().width / 2] : []), ...(G.grid ? [Math.round(p.x / G.gridSize) * G.gridSize] : [])]), y: near(p.y, [...G.h, ...(G.center ? [E.project().height / 2] : []), ...(G.grid ? [Math.round(p.y / G.gridSize) * G.gridSize] : [])]) }
    }
    const a = snap(p0), names = { line: 'Line', rect: 'Rectangle', square: 'Square', ellipse: 'Ellipse', circle: 'Circle' }
    return this.painting(names[o.kind], p0, (target, inv) => new Stroke({ brush: { ...brushById('pen'), size: o.width, opacity: o.opacity }, color: prefs().color, mode: 'paint', target, inv, mirror: s.mirror.v || s.mirror.h ? s.mirror : null, mask: s.selection, alphaLock: E.activeTrack()?.alphaLock, pressure: false, limit: E.cels.limit }),
      (st, q) => {
        let b = snap(q)
        const w = o.width
        if (Math.hypot(q.sx - p0.sx, q.sy - p0.sy) < 2) return
        if (o.kind === 'line' && q.shift) { const t = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 12)) * Math.PI / 12, d = dist(a, b); b = { x: a.x + Math.cos(t) * d, y: a.y + Math.sin(t) * d } }
        if (o.kind === 'square' || o.kind === 'circle' || (q.shift && o.kind !== 'line')) { const d = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)); b = { x: a.x + d * Math.sign(b.x - a.x || 1), y: a.y + d * Math.sign(b.y - a.y || 1) } }
        const c = q.alt ? { x: 2 * a.x - b.x, y: 2 * a.y - b.y } : a, r = boundsOf([c, b])
        st.shape(outset(r, w), g => {
          g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = prefs().color; g.fillStyle = o.mode === 'both' ? prefs().color2 : prefs().color; g.beginPath()
          if (o.kind === 'line') { g.moveTo(c.x, c.y); g.lineTo(b.x, b.y); g.stroke(); return }
          if (o.kind === 'rect' || o.kind === 'square') { g.lineJoin = 'miter'; g.rect(r.x, r.y, r.w, r.h) } else g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
          if (o.mode !== 'stroke') g.fill()
          if (o.mode !== 'fill') g.stroke()
        })
      })
  }
  private async fill(p: Pointer) {
    this.settle()
    const t = E.targetCel(), o = prefs().fill, pr = E.project(), sel = get().selection
    if (!t) return
    const surf = await E.cels.ensure(t.clip.celId!), M = matrixOf(t.clip.tf), inv = M.inverse()
    let area: Rect = { x: 0, y: 0, w: pr.width, h: pr.height }
    if (!surf.empty) { const c = intersect(roundOut(mapRect(M, surf.rect)), E.workArea()); if (c && (p.x < 0 || p.y < 0 || p.x >= pr.width || p.y >= pr.height)) area = union(area, c) }
    const x = Math.floor(p.x) - area.x, y = Math.floor(p.y) - area.y
    if (x < 0 || y < 0 || x >= area.w || y >= area.h) return
    const src = makeCanvas(area.w, area.h), g = ctx2d(src, true), V = new DOMMatrix([1, 0, 0, 1, -area.x, -area.y])
    if (o.sample === 'all') { await E.renderer.prepare(pr, E.comp(), get().frame); E.renderer.comp(g, area.w, area.h, V, pr, E.comp(), get().frame) }
    else { g.setTransform(V.multiply(M)); surf.drawTo(g) }
    const px = g.getImageData(0, 0, area.w, area.h).data, cov = floodFill(px, area.w, area.h, x, y, { contiguous: o.contiguous, tolerance: o.tolerance, gap: o.gap, expand: pr.pixelArt ? 0 : o.expand })
    const n = parseInt(prefs().color.slice(1), 16), solid = new ImageData(area.w, area.h), under = new ImageData(area.w, area.h), S = new Uint32Array(solid.data.buffer), U = new Uint32Array(under.data.buffer), c = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
    for (let i = 0; i < cov.length; i++) if (cov[i]) { U[i] = c; if (cov[i] === 255) S[i] = c }
    const lay = (d: ImageData) => { const k = makeCanvas(area.w, area.h), q = ctx2d(k); q.putImageData(d, 0, 0); if (sel) { q.globalCompositeOperation = 'destination-in'; q.drawImage(sel.canvas, sel.x - area.x, sel.y - area.y) } return k }
    const a = lay(solid), b = lay(under), lock = t.track.alphaLock
    E.paint('Fill', t.clip.celId!, roundOut(outset(mapRect(inv, area), 1)), s => {
      s.home(); const k = s.ctx; k.transform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f); k.globalAlpha = o.opacity
      k.globalCompositeOperation = lock ? 'source-atop' : 'source-over'; k.drawImage(a, area.x, area.y)
      if (!lock) { k.globalCompositeOperation = 'destination-over'; k.drawImage(b, area.x, area.y) }
    }, t.next ?? undefined)
    setColor(prefs().color, false, true)
  }
}
export let stage: Stage | null = null
export const setStage = (s: Stage | null) => { stage = s }
