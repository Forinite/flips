import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Plus, Save, Trash2 } from 'lucide-react'
import { PRESET_PALETTES, setColor, setPrefs, usePrefs } from '../state/prefs'
import { openDialog } from '../state/store'
import { uid } from '../engine/types'
import { savePaletteAsset } from '../state/assets'
import { Btn, Num, Pick, Seg } from './kit'

export const hexToRgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }
export const rgbToHex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] { r /= 255; g /= 255; b /= 255; const m = Math.max(r, g, b), d = m - Math.min(r, g, b); const h = !d ? 0 : m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, m ? d / m : 0, m] }
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] { const f = (n: number) => { const k = (n + h / 60) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255 }; return [f(5), f(3), f(1)] }
export const hsvToHsl = (h: number, s: number, v: number): [number, number, number] => { const l = v * (1 - s / 2); return [h, l && l < 1 ? (v - l) / Math.min(l, 1 - l) : 0, l] }
export const hslToHsv = (h: number, s: number, l: number): [number, number, number] => { const v = l + s * Math.min(l, 1 - l); return [h, v ? 2 * (1 - l / v) : 0, v] }

/** Hue ring with a saturation/brightness square. */
function Wheel({ hsv, onChange, onDone }: { hsv: [number, number, number]; onChange: (c: [number, number, number]) => void; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null), mode = useRef<'ring' | 'sq' | null>(null), N = 340, R = N / 2, T = 28, S = (R - T - 8) * Math.SQRT2
  useEffect(() => {
    const g = ref.current!.getContext('2d')!
    g.clearRect(0, 0, N, N)
    const c = g.createConicGradient(-Math.PI / 2, R, R)
    for (let i = 0; i <= 12; i++) c.addColorStop(i / 12, `hsl(${i * 30} 100% 50%)`)
    g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.closePath(); g.moveTo(R + R - T, R); g.arc(R, R, R - T, 0, Math.PI * 2); g.fillStyle = c; g.fill('evenodd')
    const x = R - S / 2, a = g.createLinearGradient(x, 0, x + S, 0), b = g.createLinearGradient(0, x, 0, x + S)
    a.addColorStop(0, '#fff'); a.addColorStop(1, `hsl(${hsv[0]} 100% 50%)`); g.fillStyle = a; g.beginPath(); g.roundRect(x, x, S, S, 6); g.fill()
    b.addColorStop(0, 'rgba(0,0,0,0)'); b.addColorStop(1, '#000'); g.fillStyle = b; g.fill()
    const dot = (px: number, py: number, r: number) => { g.beginPath(); g.arc(px, py, r, 0, 7); g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.6)'; g.stroke(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke() }
    const t = (hsv[0] - 90) * Math.PI / 180; dot(R + Math.cos(t) * (R - T / 2), R + Math.sin(t) * (R - T / 2), T / 2 - 4); dot(x + hsv[1] * S, x + (1 - hsv[2]) * S, 9)
  }, [hsv])
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * N, y = (e.clientY - r.top) / r.height * N
    if (!mode.current) mode.current = Math.hypot(x - R, y - R) > R - T - 3 ? 'ring' : 'sq'
    if (mode.current === 'ring') onChange([(Math.atan2(y - R, x - R) * 180 / Math.PI + 450) % 360, hsv[1], hsv[2]])
    else { const o = R - S / 2, c = (v: number) => Math.max(0, Math.min(1, v)); onChange([hsv[0], c((x - o) / S), 1 - c((y - o) / S)]) }
  }
  return <canvas ref={ref} width={N} height={N} className="wheel" role="img" aria-label="Color wheel" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); mode.current = null; at(e) }} onPointerMove={e => e.buttons && at(e)} onPointerUp={onDone} />
}

export function ColorPicker() {
  const p = usePrefs(), [slot, setSlot] = useState<0 | 1>(0), color = slot ? p.color2 : p.color
  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...hexToRgb(color)))
  // Keep hue while dragging through grays, where it can't be read back from the color itself.
  useEffect(() => { if (rgbToHex(...hsvToRgb(...hsv)) !== color) setHsv(o => { const n = rgbToHsv(...hexToRgb(color)); return n[1] ? n : [o[0], n[1], n[2]] }) }, [color])
  const put = (c: [number, number, number]) => { setHsv(c); setColor(rgbToHex(...hsvToRgb(...c)), !!slot) }, done = () => setColor(slot ? p.color2 : p.color, !!slot, true)
  const [hex, setHex] = useState<string | null>(null), rgb = hexToRgb(color), hsl = hsvToHsl(...hsv)
  const commitHex = (s: string) => { let m = s.trim().replace(/^#/, ''); if (/^[0-9a-f]{3}$/i.test(m)) m = [...m].map(c => c + c).join(''); if (/^[0-9a-f]{6}$/i.test(m)) setColor('#' + m.toLowerCase(), !!slot, true); setHex(null) }
  const pals = [...p.palettes, ...PRESET_PALETTES], pal = pals.find(x => x.id === p.paletteId) ?? PRESET_PALETTES[0], mine = p.palettes.some(x => x.id === pal.id)
  const edit = (colors: string[]) => setPrefs(s => ({ palettes: s.palettes.map(x => (x.id === pal.id ? { ...x, colors } : x)) }))
  const ch = p.colorModel === 'rgb' ? (['R', 'G', 'B'] as const).map((l, i) => ({ l, v: rgb[i], max: 255, set: (n: number) => { const c = [...rgb] as [number, number, number]; c[i] = n; put(rgbToHsv(...c)) } }))
    : p.colorModel === 'hsv' ? (['H', 'S', 'V'] as const).map((l, i) => ({ l, v: i ? hsv[i] * 100 : hsv[0], max: i ? 100 : 360, set: (n: number) => { const c = [...hsv] as [number, number, number]; c[i] = i ? n / 100 : n; put(c) } }))
    : (['H', 'S', 'L'] as const).map((l, i) => ({ l, v: i ? hsl[i] * 100 : hsl[0], max: i ? 100 : 360, set: (n: number) => { const c = [...hsl] as [number, number, number]; c[i] = i ? n / 100 : n; put(hslToHsv(...c)) } }))
  const sw = (c: string, i: number, del?: () => void) => <button type="button" key={c + i} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} title={c} onMouseDown={e => e.preventDefault()} onClick={e => (e.altKey && del ? del() : setColor(c, !!slot, true))} onContextMenu={e => { e.preventDefault(); del?.() }} />
  return (
    <div className="color">
      <Wheel hsv={hsv} onChange={put} onDone={done} />
      <div className="color-row">
        <div className="slots"><button type="button" className={slot ? '' : 'on'} style={{ background: p.color }} aria-label="Primary color" onClick={() => setSlot(0)} /><button type="button" className={slot ? 'on' : ''} style={{ background: p.color2 }} aria-label="Secondary color" onClick={() => setSlot(1)} /></div>
        <Btn icon={ArrowLeftRight} label="Swap colors" cmd="swap" size={15} onClick={() => setPrefs({ color: p.color2, color2: p.color })} />
        <input className="hex" aria-label="Hex color" value={hex ?? color} onFocus={e => e.target.select()} onChange={e => setHex(e.target.value)} onBlur={e => hex !== null && commitHex(e.target.value)} onKeyDown={e => e.key === 'Enter' && (commitHex(e.currentTarget.value), e.currentTarget.blur())} />
      </div>
      <Seg label="Color model" value={p.colorModel} options={[{ id: 'hsv', label: 'HSV' }, { id: 'hsl', label: 'HSL' }, { id: 'rgb', label: 'RGB' }]} onChange={v => setPrefs({ colorModel: v })} />
      <div className="channels">{ch.map(c => <label key={c.l}><span>{c.l}</span><Num label={c.l} value={c.v} min={0} max={c.max} onChange={c.set} width={62} /></label>)}</div>
      {p.recent.length > 0 && <><h4>Recent</h4><div className="swatches">{p.recent.map((c, i) => sw(c, i))}</div></>}
      <div className="pal-head"><Pick label="Palette" inline value={pal.id} options={pals.map(x => ({ id: x.id, label: x.name }))} onChange={v => setPrefs({ paletteId: v })} />
        <Btn icon={Plus} label={mine ? 'Add this color' : 'New palette from this one'} size={15} onClick={() => mine ? edit([...pal.colors, color]) : openDialog({ type: 'prompt', title: 'New palette', label: 'Name', value: `${pal.name} copy`, ok: 'Create', run: n => { const id = uid('pal'); setPrefs(s => ({ palettes: [...s.palettes, { id, name: n || 'My palette', colors: [...pal.colors] }], paletteId: id })) } })} />
        {mine && <><Btn icon={Save} label="Save palette to library" size={15} onClick={() => void savePaletteAsset()} /><Btn icon={Trash2} label="Delete palette" size={15} onClick={() => setPrefs(s => ({ palettes: s.palettes.filter(x => x.id !== pal.id), paletteId: 'studio' }))} /></>}
      </div>
      <div className="swatches">{pal.colors.map((c, i) => sw(c, i, mine ? () => edit(pal.colors.filter((_, j) => j !== i)) : undefined))}</div>
      {mine && <small className="hint">Right-click a color to remove it.</small>}
    </div>
  )
}
