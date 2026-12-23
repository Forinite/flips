import { describe, expect, it } from 'vitest'
import { dilate, floodFill } from '../src/engine/fill'
import { gridCut, segment } from '../src/engine/cutout'

const img = (rows: string[]) => { const w = rows[0].length, h = rows.length, d = new Uint8ClampedArray(w * h * 4); rows.join('').split('').forEach((c, i) => { if (c === '#') d[i * 4 + 3] = 255 }); return { d, w, h } }
const show = (m: Uint8Array, w: number) => Array.from({ length: m.length / w }, (_, y) => [...m.slice(y * w, y * w + w)].map(v => (v === 255 ? 'x' : v ? 'o' : '.')).join(''))

describe('flood fill', () => {
  const box = ['.......', '.#####.', '.#...#.', '.#...#.', '.#...#.', '.#####.', '.......'], o = { contiguous: true, tolerance: 10, gap: 0, expand: 0 }
  it('stays inside an outline', () => { const { d, w, h } = img(box); expect(show(floodFill(d, w, h, 3, 3, o), w)).toEqual(['.......', '.......', '..xxx..', '..xxx..', '..xxx..', '.......', '.......']) })
  it('grows underneath the outline', () => { const { d, w, h } = img(box); expect(show(floodFill(d, w, h, 3, 3, { ...o, expand: 1 }), w)[1]).toBe('.ooooo.') })
  it('fills every matching area when asked', () => { const { d, w, h } = img(box); expect(show(floodFill(d, w, h, 3, 3, { ...o, contiguous: false }), w)[0]).toBe('xxxxxxx') })
  it('closes gaps only up to the limit', () => {
    const open = Array.from({ length: 24 }, (_, y) => Array.from({ length: 24 }, (_, x) => ((x === 4 || x === 19) && y >= 4 && y <= 19) || ((y === 4 || y === 19) && x >= 4 && x <= 19 && !(y === 4 && (x === 11 || x === 12))) ? '#' : '.').join('')), { d, w, h } = img(open)
    expect(floodFill(d, w, h, 12, 12, o)[0]).toBe(255); const r = floodFill(d, w, h, 12, 12, { ...o, gap: 2 }); expect(r[0]).toBe(0); expect(r[5 * 24 + 5]).toBe(255); expect(r[18 * 24 + 18]).toBe(255)
  })
  it('dilates evenly', () => { const m = new Uint8Array(25); m[12] = 1; expect([...dilate(m, 5, 5, 1)].reduce((a, b) => a + b)).toBe(9) })
})
describe('subject separation', () => {
  it('finds the true minimum cut', () => {
    // Compare with brute force on small random grids.
    let s = 5; const r = () => (s = (s * 16807) % 2147483647) % 10
    for (let n = 0; n < 60; n++) {
      const w = 3, h = 3, f = () => Float32Array.from({ length: 9 }, r), src = f(), snk = f(), rt = f(), dn = f(), cost = (m: ArrayLike<number>) => { let c = 0; for (let i = 0; i < 9; i++) { c += m[i] ? snk[i] : src[i]; if (i % 3 < 2 && m[i] !== m[i + 1]) c += rt[i]; if (i < 6 && m[i] !== m[i + 3]) c += dn[i] } return c }
      let best = Infinity; for (let b = 0; b < 512; b++) best = Math.min(best, cost(Array.from({ length: 9 }, (_, i) => (b >> i) & 1)))
      expect(cost(gridCut(w, h, src, snk, rt, dn))).toBeCloseTo(best, 3)
    }
  })
  it('cuts a disc from a noisy background', () => {
    const w = 80, h = 60, px = new Uint8ClampedArray(w * h * 4), truth = new Uint8Array(w * h); let s = 3; const n = () => ((s = (s * 16807) % 2147483647) % 30) - 15
    for (let i = 0; i < w * h; i++) { const inside = (i % w - 40) ** 2 + (Math.floor(i / w) - 30) ** 2 < 300; truth[i] = +inside; px.set(inside ? [200 + n(), 80 + n(), 60 + n(), 255] : [90 + n(), 130 + n(), 160 + n(), 255], i * 4) }
    const m = segment(px, w, h, { labels: new Uint8Array(w * h), box: { x: 15, y: 8, w: 50, h: 45 } }); let bad = 0; for (let i = 0; i < m.length; i++) if (m[i] !== truth[i]) bad++; expect(bad / m.length).toBeLessThan(0.01)
  })
})
