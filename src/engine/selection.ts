import { Pt, Rect } from './types'
import { boundsOf, intersect, roundOut, union } from './geom'
import { ctx2d, makeCanvas } from './surface'

/** A soft-edged region of the scene. Mask pixels hold alpha only. */
export interface Selection { canvas: OffscreenCanvas; x: number; y: number; w: number; h: number; outline: Path2D }
export type SelectOp = 'replace' | 'add' | 'subtract' | 'intersect'

function finish(c: OffscreenCanvas, r: Rect): Selection | null {
  const g = ctx2d(c), d = g.getImageData(0, 0, c.width, c.height).data, w = c.width, h = c.height
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 127
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) return null
  // Outline: merge pixel edges into horizontal and vertical runs.
  const p = new Path2D()
  for (let y = y0; y <= y1 + 1; y++) { let s = -1; for (let x = x0; x <= x1 + 1; x++) { const e = on(x, y) !== on(x, y - 1); if (e && s < 0) s = x; if (!e && s >= 0) { p.moveTo(r.x + s, r.y + y); p.lineTo(r.x + x, r.y + y); s = -1 } } }
  for (let x = x0; x <= x1 + 1; x++) { let s = -1; for (let y = y0; y <= y1 + 1; y++) { const e = on(x, y) !== on(x - 1, y); if (e && s < 0) s = y; if (!e && s >= 0) { p.moveTo(r.x + x, r.y + s); p.lineTo(r.x + x, r.y + y); s = -1 } } }
  const out = makeCanvas(x1 - x0 + 1, y1 - y0 + 1)
  ctx2d(out).drawImage(c, -x0, -y0)
  return { canvas: out, x: r.x + x0, y: r.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, outline: p }
}

export function selectShape(prev: Selection | null, path: Pt[], op: SelectOp, feather: number, limit: Rect): Selection | null {
  const b0 = boundsOf(path), pad = feather * 2 + 1
  const b = intersect(roundOut({ x: b0.x - pad, y: b0.y - pad, w: b0.w + pad * 2, h: b0.h + pad * 2 }), limit)
  if (!b || b0.w < 1 || b0.h < 1) return op === 'replace' ? null : prev
  const add = makeCanvas(b.w, b.h), g = ctx2d(add)
  if (feather && 'filter' in g) g.filter = `blur(${feather / 2}px)`
  g.translate(-b.x, -b.y); g.beginPath(); path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill()
  if (op === 'replace' || !prev) return op === 'subtract' || op === 'intersect' ? prev : finish(add, b)
  const r = union(prev, b), c = makeCanvas(r.w, r.h), q = ctx2d(c)
  q.drawImage(prev.canvas, prev.x - r.x, prev.y - r.y)
  q.globalCompositeOperation = op === 'add' ? 'source-over' : op === 'subtract' ? 'destination-out' : 'destination-in'
  q.drawImage(add, b.x - r.x, b.y - r.y)
  return finish(c, r)
}
export function selectRect(r: Rect): Selection {
  const c = makeCanvas(r.w, r.h); ctx2d(c).fillRect(0, 0, r.w, r.h)
  const outline = new Path2D(); outline.rect(r.x, r.y, r.w, r.h)
  return { canvas: c, ...r, outline }
}
export function invertSelection(s: Selection | null, area: Rect): Selection | null {
  if (!s) return selectRect(area)
  const c = makeCanvas(area.w, area.h), g = ctx2d(c)
  g.fillRect(0, 0, area.w, area.h); g.globalCompositeOperation = 'destination-out'; g.drawImage(s.canvas, s.x - area.x, s.y - area.y)
  return finish(c, area)
}

/** Moves a selection along with the artwork it was used on. */
export function transformSelection(s: Selection, m: DOMMatrix, limit: Rect): Selection | null {
  const r = intersect(roundOut(boundsOf([[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map(([x, y]) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f })))), limit)
  if (!r) return null
  const c = makeCanvas(r.w, r.h), g = ctx2d(c)
  g.setTransform(new DOMMatrix([1, 0, 0, 1, -r.x, -r.y]).multiply(m)); g.drawImage(s.canvas, s.x, s.y)
  return finish(c, r)
}
