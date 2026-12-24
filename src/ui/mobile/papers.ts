/** Page backgrounds drawn by code, so they scale to any canvas and carry no licence. */
import { ctx2d, makeCanvas } from '../../engine/surface'
export const PAPERS: { id: string; label: string; base: string; lines?: 'ruled' | 'grid' | 'dots'; ink?: string; grain: number }[] = [
  { id: 'cartridge', label: 'Drawing paper', base: '#f7f4ec', grain: 9 }, { id: 'kraft', label: 'Kraft', base: '#c9a57a', grain: 22 }, { id: 'slate', label: 'Slate', base: '#30353b', grain: 14 }, { id: 'blue', label: 'Night blue', base: '#1f2c4a', grain: 10 },
  { id: 'ruled', label: 'Notebook', base: '#fbfaf5', lines: 'ruled', ink: '#a9c4dd', grain: 5 }, { id: 'grid', label: 'Squared', base: '#fafaf7', lines: 'grid', ink: '#c5d4df', grain: 4 }, { id: 'dots', label: 'Dotted', base: '#f8f7f2', lines: 'dots', ink: '#9fa8b0', grain: 4 }, { id: 'blueprint', label: 'Blueprint', base: '#21508a', lines: 'grid', ink: '#4a78b0', grain: 8 },
]
export function drawPaper(id: string, w: number, h: number): OffscreenCanvas {
  const p = PAPERS.find(x => x.id === id) ?? PAPERS[0], c = makeCanvas(w, h), g = ctx2d(c), u = Math.min(w, h) / 1080
  g.fillStyle = p.base; g.fillRect(0, 0, w, h)
  const N = 256, n = makeCanvas(N, N), q = ctx2d(n), d = q.createImageData(N, N); let s = 11
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < d.data.length; i += 4) { const v = r(); d.data[i] = d.data[i + 1] = d.data[i + 2] = v > 0.5 ? 255 : 0; d.data[i + 3] = Math.abs(v - 0.5) * 2 * p.grain }
  q.putImageData(d, 0, 0); g.fillStyle = g.createPattern(n, 'repeat')!; g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(90,80,60,.07)'; g.lineWidth = Math.max(0.6, u) // stray fibres
  for (let i = 0; i < 90; i++) { const x = r() * w, y = r() * h, l = (12 + r() * 26) * u, a = r() * 6.28; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.6, y + Math.sin(a + 0.6) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke() }
  if (p.lines) {
    const step = 54 * u; g.strokeStyle = g.fillStyle = p.ink!; g.lineWidth = Math.max(1, 1.6 * u); g.beginPath()
    if (p.lines === 'dots') for (let y = step; y < h; y += step) for (let x = step; x < w; x += step) { g.moveTo(x, y); g.arc(x, y, 2.6 * u, 0, 7) }
    else { for (let y = step * (p.lines === 'ruled' ? 2 : 1); y < h; y += step) { g.moveTo(0, y); g.lineTo(w, y) } if (p.lines === 'grid') for (let x = step; x < w; x += step) { g.moveTo(x, 0); g.lineTo(x, h) } }
    if (p.lines === 'dots') g.fill(); else g.stroke()
    if (p.lines === 'ruled') { g.strokeStyle = '#e3a19a'; g.beginPath(); g.moveTo(step * 2.4, 0); g.lineTo(step * 2.4, h); g.stroke() }
  }
  return c
}
