import { Pt, Rect, Transform } from './types'

export function matrixOf(t: Transform): DOMMatrix {
  const c = Math.cos(t.rot), s = Math.sin(t.rot)
  const a = c * t.sx, b = s * t.sx, cc = -s * t.sy, d = c * t.sy
  return new DOMMatrix([a, b, cc, d, t.x + t.ax - a * t.ax - cc * t.ay, t.y + t.ay - b * t.ax - d * t.ay])
}
export const apply = (m: DOMMatrix, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f })
export const cornersOf = (r: Rect, t?: Transform): Pt[] => {
  const k = t?.corners ?? [0, 0, 0, 0, 0, 0, 0, 0]
  return [
    { x: r.x + k[0], y: r.y + k[1] }, { x: r.x + r.w + k[2], y: r.y + k[3] },
    { x: r.x + r.w + k[4], y: r.y + r.h + k[5] }, { x: r.x + k[6], y: r.y + r.h + k[7] }]
}
export const boundsOf = (pts: Pt[]): Rect => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
export const mapRect = (m: DOMMatrix, r: Rect) => boundsOf(cornersOf(r).map(p => apply(m, p)))
export const union = (a: Rect | null, b: Rect): Rect => {
  if (!a) return b
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
export const intersect = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}
export const outset = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d })
export const roundOut = (r: Rect): Rect => {
  const x = Math.floor(r.x), y = Math.floor(r.y)
  return { x, y, w: Math.ceil(r.x + r.w) - x, h: Math.ceil(r.y + r.h) - y }
}
export const inRect = (r: Rect, p: Pt) => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h
export function inPoly(poly: Pt[], p: Pt): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const scaleOf = (m: DOMMatrix) => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1e-6

/** Decomposes a matrix back into a Transform around a given anchor (skew is dropped). */
export function decompose(m: DOMMatrix, ax: number, ay: number): Transform {
  const sx = Math.hypot(m.a, m.b) || 1e-6, rot = Math.atan2(m.b, m.a)
  const sy = (m.a * m.d - m.b * m.c) / sx
  const p = apply(m, { x: ax, y: ay })
  return { x: p.x - ax, y: p.y - ay, sx, sy, rot, ax, ay }
}
