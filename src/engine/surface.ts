import { Rect } from './types'
import { intersect, roundOut } from './geom'

export type Ctx = OffscreenCanvasRenderingContext2D
export const makeCanvas = (w: number, h: number) => new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)))
export const ctx2d = (c: OffscreenCanvas, read = false): Ctx => c.getContext('2d', read ? { willReadFrequently: true } : undefined) as Ctx

const GRID = 128
/** A bitmap positioned in an unbounded plane. It grows as artwork reaches past its edges, so drawing outside the canvas costs nothing until it happens. */
export class Surface {
  x = 0; y = 0; w = 0; h = 0
  canvas!: OffscreenCanvas
  ctx!: Ctx
  constructor(r?: Rect, private limit?: Rect) { if (r) this.alloc(r) }

  private alloc(r: Rect) {
    this.x = r.x; this.y = r.y; this.w = r.w; this.h = r.h
    this.canvas = makeCanvas(r.w, r.h)
    this.ctx = ctx2d(this.canvas)
    this.home()
  }
  /** Resets the context so that drawing happens in plane coordinates. */
  home() {
    const c = this.ctx
    c.setTransform(1, 0, 0, 1, -this.x, -this.y)
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'
  }
  get empty() { return !this.canvas }
  get rect(): Rect { return { x: this.x, y: this.y, w: this.w, h: this.h } }
  get bytes() { return this.w * this.h * 4 }

  /** Makes sure r is backed by pixels. Returns false if r lies entirely outside the working surface. */
  ensure(r0: Rect): boolean {
    let r: Rect | null = r0
    if (this.limit) r = intersect(r0, this.limit)
    if (!r) return !this.empty
    if (!this.empty && r.x >= this.x && r.y >= this.y && r.x + r.w <= this.x + this.w && r.y + r.h <= this.y + this.h) return true
    let x0 = Math.floor(r.x / GRID) * GRID, y0 = Math.floor(r.y / GRID) * GRID
    let x1 = Math.ceil((r.x + r.w) / GRID) * GRID, y1 = Math.ceil((r.y + r.h) / GRID) * GRID
    if (!this.empty) { x0 = Math.min(x0, this.x); y0 = Math.min(y0, this.y); x1 = Math.max(x1, this.x + this.w); y1 = Math.max(y1, this.y + this.h) }
    const old = this.empty ? null : { c: this.canvas, x: this.x, y: this.y }
    this.alloc({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
    if (old) this.ctx.drawImage(old.c, old.x, old.y)
    return true
  }
  clear(r?: Rect) { if (!this.empty) { const q = r ?? this.rect; this.ctx.clearRect(q.x, q.y, q.w, q.h) } }
  clone(): Surface {
    const s = new Surface(undefined, this.limit)
    if (!this.empty) { s.alloc(this.rect); s.ctx.drawImage(this.canvas, this.x, this.y) }
    return s
  }
  /** Copies a region out as its own canvas. */
  crop(r0: Rect): OffscreenCanvas {
    const r = roundOut(r0), c = makeCanvas(r.w, r.h)
    if (!this.empty) ctx2d(c).drawImage(this.canvas, this.x - r.x, this.y - r.y)
    return c
  }
  /** Replaces a region with the given pixels, including transparent ones. */
  put(src: CanvasImageSource, r: Rect) {
    this.ensure(r)
    this.home()
    this.ctx.clearRect(r.x, r.y, r.w, r.h)
    this.ctx.drawImage(src, r.x, r.y)
  }
  drawTo(ctx: Ctx | CanvasRenderingContext2D) { if (!this.empty) ctx.drawImage(this.canvas, this.x, this.y) }
  release() { if (this.canvas) { this.canvas.width = this.canvas.height = 1 } }
}
