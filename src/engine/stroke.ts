import { Pt, Rect } from './types'
import { Brush, Texture } from './brushes'
import { Ctx, Surface, ctx2d, makeCanvas } from './surface'
import { apply, intersect, mapRect, outset, roundOut, scaleOf, union } from './geom'

/* ---------- tips and paper grain ---------- */
const tips = new Map<string, OffscreenCanvas>()
function tip(color: string, hardness: number, size: number): OffscreenCanvas {
  const d = Math.min(512, Math.max(16, 2 ** Math.ceil(Math.log2(size * 1.1)))), h = Math.round(hardness * 20) / 20, key = `${color}|${h}|${d}`
  let c = tips.get(key)
  if (c) return c
  c = makeCanvas(d, d)
  const g = ctx2d(c), r = d / 2, gr = g.createRadialGradient(r, r, 0, r, r, r)
  const at = (o: number, a: number) => gr.addColorStop(Math.min(1, Math.max(0, o)), withAlpha(color, a))
  if (h >= 0.9) { const e = 1 - Math.max(1.4 / r, (1 - h) * 0.5); at(0, 1); at(e, 1); at(1, 0) }
  else { // gaussian-like shoulder
    const core = h * 0.8
    at(0, 1); at(core, 1)
    for (let i = 1; i <= 8; i++) { const u = i / 8; at(core + (1 - core) * u, Math.pow(1 - u, 2) * (1 + 2 * u)) }
  }
  g.fillStyle = gr; g.fillRect(0, 0, d, d)
  if (h >= 0.9) { g.fillStyle = color; g.beginPath(); g.arc(r, r, r * (1 - Math.max(1.4 / r, (1 - h) * 0.5)), 0, 7); g.fill() } // exact colour in the core
  if (tips.size > 40) tips.delete(tips.keys().next().value!)
  tips.set(key, c)
  return c
}
export function withAlpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1, 7), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}
const papers = new Map<string, OffscreenCanvas>()
/** Tileable value-noise paper. Grain is locked to the page, so overlapping strokes share the same tooth. */
function paper(kind: Texture, amount: number): OffscreenCanvas {
  const key = kind + Math.round(amount * 20)
  let c = papers.get(key)
  if (c) return c
  const N = 256
  c = makeCanvas(N, N)
  const g = ctx2d(c), img = g.createImageData(N, N)
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const octave = (cells: number, stretch = 1) => {
    const cx = cells, cy = Math.max(2, Math.round(cells * stretch)), v = Array.from({ length: cx * cy }, rnd), sm = (t: number) => t * t * (3 - 2 * t)
    return (x: number, y: number) => {
      const u = (x / N) * cx, w = (y / N) * cy, x0 = Math.floor(u) % cx, y0 = Math.floor(w) % cy, x1 = (x0 + 1) % cx, y1 = (y0 + 1) % cy, fx = sm(u % 1), fy = sm(w % 1)
      return (v[y0 * cx + x0] * (1 - fx) + v[y0 * cx + x1] * fx) * (1 - fy) + (v[y1 * cx + x0] * (1 - fx) + v[y1 * cx + x1] * fx) * fy
    }
  }
  const layers = { pencil: [octave(128), octave(64)], chalk: [octave(90), octave(32)], paint: [octave(12, 9), octave(128)], spray: [octave(200), octave(128)], marker: [octave(8, 14), octave(100)], none: [octave(4), octave(4)] }[kind]
  const cut = { pencil: 0.42, chalk: 0.5, paint: 0.36, spray: 0.45, marker: 0.3, none: 0 }[kind], hard = { pencil: 5, chalk: 7, paint: 4, spray: 6, marker: 3, none: 1 }[kind]
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const n = layers[0](x, y) * 0.65 + layers[1](x, y) * 0.35, a = Math.min(1, Math.max(0, 0.5 + (n - cut) * hard))
    img.data[(y * N + x) * 4 + 3] = 255 * (1 - amount + amount * a)
  }
  g.putImageData(img, 0, 0)
  papers.set(key, c)
  return c
}

/* ---------- strokes ---------- */
export interface Mirror { v: boolean; h: boolean; x: number; y: number }
export interface StrokeOptions {
  brush: Brush; color: string; mode: 'paint' | 'erase'
  target: Surface            // the stored drawing
  inv: DOMMatrix             // scene space → drawing space
  mirror?: Mirror | null
  mask?: { canvas: OffscreenCanvas; x: number; y: number } | null
  alphaLock?: boolean
  pressure: boolean          // real pen pressure available
  limit?: Rect
}
interface P { x: number; y: number; p: number }

/** One continuous stroke. Dabs collect in a private buffer and are laid over the drawing once, so opacity stays even. */
export class Stroke {
  live: Surface
  bounds: Rect | null = null
  private buf: Surface
  private dirty: Rect | null = null
  private raw: P | null = null
  private smooth: P | null = null
  private last: P | null = null
  private mid: P | null = null
  private carry = 0
  private speed = 0
  private k: number
  private step: (x: number, y: number, p: number) => void
  private lastPx: Pt | null = null
  constructor(private o: StrokeOptions) {
    this.live = o.target.clone()
    this.buf = new Surface(undefined, o.limit)
    this.k = scaleOf(o.inv)
    this.step = o.brush.pixel ? this.pixelDab : this.dab
  }
  get empty() { return !this.bounds }

  add(x: number, y: number, pressure: number, dt = 8) {
    const b = this.o.brush
    const raw: P = { x, y, p: pressure }
    if (!this.o.pressure) {
      const v = this.raw ? Math.hypot(x - this.raw.x, y - this.raw.y) / Math.max(1, dt) : 0
      this.speed += (v - this.speed) * 0.25
      raw.p = 1 - b.speedThin * Math.min(1, this.speed / 5)
    }
    this.raw = raw
    if (!this.smooth) { this.smooth = { ...raw }; if (b.taper && !this.o.pressure) this.smooth.p = 1 - b.taper * 0.75; this.last = { ...this.smooth }; this.mid = { ...this.smooth }; this.step(x, y, this.smooth.p); return }
    this.advance(1 - b.stabilize * 0.9)
  }
  private advance(a: number) {
    const s = this.smooth!, r = this.raw!
    s.x += (r.x - s.x) * a; s.y += (r.y - s.y) * a; s.p += (r.p - s.p) * Math.min(1, a * 0.5 + 0.12)
    const l = this.last!, m: P = { x: (l.x + s.x) / 2, y: (l.y + s.y) / 2, p: (l.p + s.p) / 2 }
    this.curve(this.mid!, l, m)
    this.mid = m; this.last = { ...s }
  }
  /** Lets the smoothed line catch up with the pointer and finishes the stroke. */
  end() {
    if (!this.smooth || !this.raw) return
    for (let i = 0; i < 24 && Math.hypot(this.raw.x - this.smooth.x, this.raw.y - this.smooth.y) > 0.4; i++) {
      if (this.o.brush.taper && !this.o.pressure) this.raw.p = 1 - this.o.brush.taper * 0.85
      this.advance(Math.max(0.35, 1 - this.o.brush.stabilize * 0.9))
    }
    this.line(this.mid!, { ...this.raw, p: this.smooth.p })
  }
  /** Starts over with the same settings (used while a straight line is being stretched). */
  restart() {
    this.buf.clear(); if (this.bounds) this.dirty = this.bounds
    this.raw = this.smooth = this.last = this.mid = null; this.lastPx = null; this.carry = 0; this.speed = 0
  }
  /** Straight line at constant pressure. */
  line(a: P, b: P) { this.curve(a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 }, b) }

  private sizeAt(p: number) { const b = this.o.brush; return Math.max(0.6, b.size * (1 - b.sizePressure + b.sizePressure * (this.o.pressure ? Math.pow(p, 0.8) * 1.15 : p))) }
  private curve(a: P, c: P, b: P) {
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y)
    if (len < 0.01) return
    const n = Math.max(1, Math.ceil(len / 1.5))
    let px = a.x, py = a.y
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t
      const x = u * u * a.x + 2 * u * t * c.x + t * t * b.x, y = u * u * a.y + 2 * u * t * c.y + t * t * b.y, p = u * u * a.p + 2 * u * t * c.p + t * t * b.p
      const d = Math.hypot(x - px, y - py)
      if (this.o.brush.pixel) { this.pixelDab(x, y); px = x; py = y; continue }
      const br = this.o.brush, gap = Math.max(0.4, this.sizeAt(p) * br.spacing * (br.aspect < 1 ? Math.max(0.3, br.aspect * 1.4) : 1))
      let at = gap - this.carry
      while (at <= d) { const q = at / d; this.dab(px + (x - px) * q, py + (y - py) * q, p); at += gap }
      this.carry = d - (at - gap)
      px = x; py = y
    }
  }
  private *mirrored(x: number, y: number): Generator<[number, number, number, number]> {
    yield [x, y, 1, 1]
    const m = this.o.mirror
    if (!m) return
    if (m.v) yield [2 * m.x - x, y, -1, 1]
    if (m.h) yield [x, 2 * m.y - y, 1, -1]
    if (m.v && m.h) yield [2 * m.x - x, 2 * m.y - y, -1, -1]
  }
  private open(r: Rect): Ctx | null {
    const q = mapRect(this.o.inv, r)
    if (!this.buf.ensure(outset(q, 2))) return null
    this.dirty = union(this.dirty, q)
    this.buf.home()
    this.buf.ctx.transform(this.o.inv.a, this.o.inv.b, this.o.inv.c, this.o.inv.d, this.o.inv.e, this.o.inv.f)
    return this.buf.ctx
  }
  private dab = (x: number, y: number, p: number) => {
    const b = this.o.brush, size = this.sizeAt(p)
    let flow = b.flow * (1 - b.flowPressure + b.flowPressure * p)
    if (size < 1) flow *= size
    const t = tip(this.o.color, b.hardness, size * this.k)
    if (b.scatter) { const a = Math.random() * 6.283, d = Math.random() * b.scatter * size; x += Math.cos(a) * d; y += Math.sin(a) * d }
    const w = Math.max(1, size), h = Math.max(1, size * b.aspect)
    for (const [mx, my, fx, fy] of this.mirrored(x, y)) {
      const g = this.open({ x: mx - w / 2 - 1, y: my - w / 2 - 1, w: w + 2, h: w + 2 })
      if (!g) continue
      g.globalAlpha = flow
      if (b.aspect === 1) g.drawImage(t, mx - w / 2, my - h / 2, w, h)
      else { g.translate(mx, my); g.scale(fx, fy); g.rotate(b.angle); g.drawImage(t, -w / 2, -h / 2, w, h) }
    }
  }
  private pixelDab = (x: number, y: number) => {
    const s = Math.max(1, Math.round(this.o.brush.size)), gx = Math.floor(x - (s - 1) / 2), gy = Math.floor(y - (s - 1) / 2)
    if (this.lastPx && this.lastPx.x === gx && this.lastPx.y === gy) return
    const pts: Pt[] = []
    if (this.lastPx) { // Bresenham keeps the line unbroken
      let { x: cx, y: cy } = this.lastPx
      const dx = Math.abs(gx - cx), dy = -Math.abs(gy - cy), sx = cx < gx ? 1 : -1, sy = cy < gy ? 1 : -1
      let e = dx + dy
      while (cx !== gx || cy !== gy) { const e2 = 2 * e; if (e2 >= dy) { e += dy; cx += sx } if (e2 <= dx) { e += dx; cy += sy } pts.push({ x: cx, y: cy }) }
    } else pts.push({ x: gx, y: gy })
    this.lastPx = { x: gx, y: gy }
    for (const q of pts) for (const [mx, my] of this.mirrored(q.x + s / 2, q.y + s / 2)) {
      const g = this.open({ x: mx - s / 2, y: my - s / 2, w: s, h: s })
      if (!g) continue
      g.globalAlpha = 1; g.fillStyle = this.o.color; g.fillRect(Math.round(mx - s / 2), Math.round(my - s / 2), s, s)
    }
  }
  /** Draws an arbitrary vector shape into the stroke (shape tool). */
  shape(r: Rect, draw: (g: Ctx) => void) {
    this.buf.clear(); if (this.bounds) this.dirty = this.bounds
    for (const [fx, fy] of [[1, 1], ...(this.o.mirror?.v ? [[-1, 1]] : []), ...(this.o.mirror?.h ? [[1, -1]] : []), ...(this.o.mirror?.v && this.o.mirror.h ? [[-1, -1]] : [])]) {
      const m = this.o.mirror, x = fx < 0 ? 2 * m!.x - r.x - r.w : r.x, y = fy < 0 ? 2 * m!.y - r.y - r.h : r.y
      const g = this.open({ x, y, w: r.w, h: r.h })
      if (!g) continue
      if (fx < 0) { g.translate(2 * m!.x, 0); g.scale(-1, 1) }
      if (fy < 0) { g.translate(0, 2 * m!.y); g.scale(1, -1) }
      draw(g)
    }
  }

  /** Recomposites only what changed since the last call. */
  flush(): boolean {
    if (!this.dirty) return false
    const o = this.o, b = o.brush
    let r = roundOut(outset(this.dirty, 2))
    this.dirty = null
    if (o.limit) { const c = intersect(r, o.limit); if (!c) return false; r = c }
    this.bounds = union(this.bounds, r)
    const L = this.live
    L.ensure(r); L.home()
    let src: OffscreenCanvas = this.buf.canvas, sx = this.buf.x, sy = this.buf.y
    if (b.grain > 0 || o.mask) {
      src = this.buf.crop(r); sx = r.x; sy = r.y
      const g = ctx2d(src)
      g.globalCompositeOperation = 'destination-in'
      if (b.grain > 0 && b.texture !== 'none') { g.setTransform(1, 0, 0, 1, -r.x, -r.y); g.fillStyle = g.createPattern(paper(b.texture, b.grain), 'repeat')!; g.fillRect(r.x, r.y, r.w, r.h) }
      if (o.mask) { g.setTransform(new DOMMatrix([1, 0, 0, 1, -r.x, -r.y]).multiply(o.inv)); g.drawImage(o.mask.canvas, o.mask.x, o.mask.y) }
    }
    const g = L.ctx
    g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip()
    g.clearRect(r.x, r.y, r.w, r.h)
    o.target.drawTo(g)
    g.globalAlpha = b.opacity
    g.globalCompositeOperation = o.mode === 'erase' ? 'destination-out' : o.alphaLock ? 'source-atop' : b.dark ? 'multiply' : 'source-over'
    g.drawImage(src, sx, sy)
    g.restore()
    return true
  }
}

/** Smudge and blur act on the pixels already there instead of laying down paint. */
export class RetouchStroke {
  live: Surface
  bounds: Rect | null = null
  private last: Pt | null = null
  private left = 0
  private t: OffscreenCanvas
  constructor(private o: { kind: 'blur' | 'smudge'; size: number; opacity: number; strength: number; hardness: number; target: Surface; inv: DOMMatrix; mask?: StrokeOptions['mask']; pressure: boolean }) {
    this.live = o.target.clone()
    this.t = tip('#000000', o.hardness, o.size)
  }
  get empty() { return !this.bounds }
  add(x: number, y: number, p: number) {
    const k = scaleOf(this.o.inv), q = apply(this.o.inv, { x, y }), size = Math.max(3, this.o.size * k * (this.o.pressure ? 0.4 + 0.6 * p : 1))
    if (!this.last) { this.last = q; if (this.o.kind === 'blur') this.dab(q, q, size); return }
    const gap = Math.max(1, size * (this.o.kind === 'smudge' ? 0.06 : 0.18)), d = Math.hypot(q.x - this.last.x, q.y - this.last.y)
    let at = gap - this.left, prev = this.last
    while (at <= d) { const u = at / d, c = { x: this.last.x + (q.x - this.last.x) * u, y: this.last.y + (q.y - this.last.y) * u }; this.dab(prev, c, size); prev = c; at += gap }
    this.left = d - (at - gap); this.last = q
  }
  private dab(from: Pt, to: Pt, size: number) {
    if (this.live.empty) return
    const n = Math.ceil(size), r: Rect = { x: Math.round(to.x - n / 2), y: Math.round(to.y - n / 2), w: n, h: n }
    this.live.ensure(r); this.live.home()
    const pick = makeCanvas(n, n), g = ctx2d(pick), ox = Math.round(from.x - n / 2), oy = Math.round(from.y - n / 2)
    if (this.o.kind === 'blur') {
      const px = Math.max(0.5, this.o.strength * size * 0.12)
      if ('filter' in g) { g.filter = `blur(${px}px)`; g.drawImage(this.live.canvas, this.live.x - ox, this.live.y - oy); g.filter = 'none' }
      else { const s = Math.max(1, Math.round(n / (px * 1.5))), m = makeCanvas(s, s); ctx2d(m).drawImage(this.live.canvas, ox - this.live.x, oy - this.live.y, n, n, 0, 0, s, s); (g as Ctx).drawImage(m, 0, 0, n, n) }
    } else g.drawImage(this.live.canvas, this.live.x - ox, this.live.y - oy)
    const a = this.o.opacity * (this.o.kind === 'smudge' ? 0.35 + 0.62 * this.o.strength : 0.75)
    // live = live·(1−tip) + picked·tip, so transparency moves along with colour
    g.globalCompositeOperation = 'destination-in'; g.globalAlpha = a; g.drawImage(this.t, 0, 0, n, n)
    const l = this.live.ctx
    l.globalAlpha = a; l.globalCompositeOperation = 'destination-out'; l.drawImage(this.t, r.x, r.y, n, n)
    l.globalAlpha = 1; l.globalCompositeOperation = 'lighter'; l.drawImage(pick, r.x, r.y); l.globalCompositeOperation = 'source-over'
    this.bounds = union(this.bounds, r)
  }
  flush() { return !!this.bounds }
  end() {
    if (!this.o.mask || !this.bounds) return
    const r = roundOut(this.bounds), M = new DOMMatrix([1, 0, 0, 1, -r.x, -r.y]).multiply(this.o.inv)
    const inside = this.live.crop(r), out = this.o.target.crop(r)
    for (const [c, op] of [[inside, 'destination-in'], [out, 'destination-out']] as const) { const g = ctx2d(c); g.setTransform(M); g.globalCompositeOperation = op; g.drawImage(this.o.mask.canvas, this.o.mask.x, this.o.mask.y) }
    const g = ctx2d(out); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'lighter'; g.drawImage(inside, 0, 0)
    this.live.put(out, r)
  }
}
