import { TextProps } from './types'
import { Ctx, ctx2d, makeCanvas } from './surface'

export const FONTS: { name: string; stack: string }[] = [
  { name: 'Plex Sans', stack: '"IBM Plex Sans Variable", sans-serif' },
  { name: 'Merriweather', stack: 'Merriweather, serif' },
  { name: 'Oswald', stack: 'Oswald, sans-serif' },
  { name: 'Bangers', stack: 'Bangers, cursive' },
  { name: 'Caveat', stack: 'Caveat, cursive' },
  { name: 'Pacifico', stack: 'Pacifico, cursive' },
  { name: 'Special Elite', stack: '"Special Elite", monospace' },
  { name: 'Press Start 2P', stack: '"Press Start 2P", monospace' },
  { name: 'System sans', stack: 'system-ui, sans-serif' },
  { name: 'System serif', stack: 'Georgia, serif' },
]
const css = (t: TextProps) => `${t.italic ? 'italic ' : ''}${t.weight} ${t.size}px ${FONTS.find(f => f.name === t.font)?.stack ?? 'sans-serif'}`
export const loadFont = (t: TextProps) => document.fonts.load(css(t), t.value || 'A').then(() => {}, () => {})

const m = () => (measure ??= ctx2d(makeCanvas(1, 1)))
let measure: Ctx | null = null
export function layoutText(t: TextProps): { w: number; h: number; lines: { s: string; w: number }[] } {
  const g = m()
  g.font = css(t); (g as any).letterSpacing = `${t.spacing}px`
  const lines = t.value.split('\n').map(s => ({ s, w: g.measureText(s || ' ').width }))
  return { w: Math.max(8, ...lines.map(l => l.w)) + t.padding * 2, h: lines.length * t.size * t.lineHeight + t.padding * 2, lines }
}
export function drawText(g: Ctx | CanvasRenderingContext2D, t: TextProps) {
  const { w, h, lines } = layoutText(t)
  if (t.background) { g.fillStyle = t.background; g.beginPath(); g.roundRect(0, 0, w, h, Math.min(t.padding, h / 2)); g.fill() }
  g.font = css(t); (g as any).letterSpacing = `${t.spacing}px`
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = t.color
  lines.forEach((l, i) => {
    const x = t.align === 'left' ? t.padding : t.align === 'right' ? w - t.padding - l.w : (w - l.w) / 2
    g.fillText(l.s, x, t.padding + (i + 0.5) * t.size * t.lineHeight)
  })
}
