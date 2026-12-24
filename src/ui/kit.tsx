import { CSSProperties, ComponentType, ReactNode, useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { keyLabel } from '../state/shortcuts'

type IconT = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
interface BtnProps { icon: IconT; label: string; cmd?: string; on?: boolean; disabled?: boolean; onClick?: (e: React.MouseEvent) => void; text?: boolean; size?: number; danger?: boolean; className?: string; tip?: 'right' | 'up' | 'down'; id?: string }
/** Icon button with a tooltip. Doesn't take focus on click, so keyboard shortcuts keep going to the canvas. */
export function Btn({ icon: I, label, cmd, on, disabled, onClick, text, size = 18, danger, className = '', tip = 'down', id }: BtnProps) {
  const k = cmd && keyLabel(cmd)
  return (
    <button id={id} type="button" className={`btn ${on ? 'on' : ''} ${danger ? 'danger' : ''} ${text ? 'with-text' : ''} ${className}`} aria-label={label} aria-pressed={on} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick} data-tip={tip}>
      <I size={size} strokeWidth={1.75} />{text && <span>{label}</span>}
      {!text && <span className="tip" role="tooltip">{label}{k && <kbd>{k}</kbd>}</span>}
    </button>
  )
}
export function Num({ value, onChange, min = -1e6, max = 1e6, step = 1, unit, label, width = 62 }: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; unit?: string; label: string; width?: number }) {
  const [t, setT] = useState<string | null>(null), shown = t ?? String(+value.toFixed(step < 1 ? 2 : 0))
  const put = (s: string) => { const n = parseFloat(s); if (isFinite(n)) onChange(Math.min(max, Math.max(min, n))); setT(null) }
  return (
    <span className="num" style={{ width }}>
      <input aria-label={label} inputMode="decimal" value={shown} onFocus={e => e.target.select()} onChange={e => setT(e.target.value)} onBlur={e => t !== null && put(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { put(e.currentTarget.value); e.currentTarget.blur() } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1); onChange(Math.min(max, Math.max(min, value + d))); setT(null) } }} />
      {unit && <i>{unit}</i>}
    </span>
  )
}
export function Slider({ label, value, onChange, min = 0, max = 1, step = 0.01, unit, scale = 1, curve }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; unit?: string; scale?: number; curve?: boolean }) {
  // Sizes use a curve so that small values, where precision matters, get most of the travel.
  const to = (v: number) => (curve ? Math.sqrt((v - min) / (max - min)) * 1000 : v), from = (s: number) => (curve ? Math.round((min + (max - min) * (s / 1000) ** 2) / step) * step : s)
  const pos = curve ? to(value) / 10 : ((value - min) / (max - min)) * 100
  return (
    <label className="slider">
      <span>{label}</span>
      <Num label={label} value={value * scale} min={min * scale} max={max * scale} step={step * scale < 1 ? step * scale : 1} unit={unit} onChange={n => onChange(n / scale)} width={58} />
      <input type="range" aria-label={label} min={curve ? 0 : min} max={curve ? 1000 : max} step={curve ? 1 : step} value={to(value)} style={{ '--p': `${Math.max(0, Math.min(100, pos))}%` } as CSSProperties} onChange={e => onChange(from(+e.target.value))} onPointerUp={e => e.currentTarget.blur()} />
    </label>
  )
}
export function Check({ label, value, onChange, hint, disabled }: { label: string; value: boolean; onChange: (b: boolean) => void; hint?: string; disabled?: boolean }) {
  return <label className={`check ${disabled ? 'off' : ''}`}><input type="checkbox" checked={value} disabled={disabled} onChange={e => { onChange(e.target.checked); e.target.blur() }} /><i /><span>{label}{hint && <small>{hint}</small>}</span></label>
}
export function Pick<T extends string | number>({ label, value, options, onChange, inline }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; inline?: boolean }) {
  return (
    <label className={`pick ${inline ? 'inline' : ''}`}><span>{label}</span>
      <span className="select"><select aria-label={label} value={String(value)} onChange={e => { const o = options.find(x => String(x.id) === e.target.value); if (o) onChange(o.id); e.target.blur() }}>{options.map(o => <option key={String(o.id)} value={String(o.id)}>{o.label}</option>)}</select><ChevronDown size={14} /></span>
    </label>
  )
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; icon?: IconT }[]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(o => <button type="button" key={o.id} role="radio" aria-checked={value === o.id} aria-label={o.label} title={o.icon ? o.label : undefined} className={value === o.id ? 'on' : ''} onMouseDown={e => e.preventDefault()} onClick={() => onChange(o.id)}>{o.icon ? <o.icon size={16} strokeWidth={1.75} /> : o.label}</button>)}</div>
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label> }

export function Modal({ title, children, onClose, foot, wide, className = '' }: { title: string; children: ReactNode; onClose: () => void; foot?: ReactNode; wide?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null), out = useRef(false)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null, el = ref.current!
    const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('input,select,textarea,.modal-foot button') ; first?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'Tab') { const f = [...el.querySelectorAll<HTMLElement>('button,input,select,textarea,[tabindex="0"]')].filter(x => !x.hasAttribute('disabled') && x.offsetParent); if (!f.length) return; const i = f.indexOf(document.activeElement as HTMLElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus() } }
    }
    el.addEventListener('keydown', key)
    return () => { el.removeEventListener('keydown', key); back?.focus?.() }
  }, [])
  return (
    <div className="scrim" onPointerDown={e => { out.current = e.target === e.currentTarget }} onClick={e => out.current && e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header><h2>{title}</h2><button type="button" className="btn" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        <div className="modal-body">{children}</div>
        {foot && <footer className="modal-foot">{foot}</footer>}
      </div>
    </div>
  )
}
export const Button = ({ children, onClick, primary, danger, disabled, type = 'button', auto }: { children: ReactNode; onClick?: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; type?: 'button' | 'submit'; auto?: boolean }) => <button type={type} className={`button ${primary ? 'primary' : ''} ${danger ? 'danger' : ''}`} disabled={disabled} onClick={onClick} data-autofocus={auto || undefined}>{children}</button>

/** Peg bar: the registration pins animators clip paper to. */
export const Logo = ({ size = 26 }: { size?: number }) => (
  <svg width={size * 1.5} height={size} viewBox="0 0 36 24" aria-hidden="true"><rect x="0" y="0" width="36" height="24" rx="6" fill="#f0604d" /><rect x="4.5" y="9.5" width="8" height="5" rx="2.5" fill="#17181b" /><circle cx="18" cy="12" r="3.6" fill="#17181b" /><rect x="23.5" y="9.5" width="8" height="5" rx="2.5" fill="#17181b" /></svg>
)
/** Paints a canvas bitmap into the page. */
export function Bitmap({ draw, deps, className, w, h }: { draw: (g: CanvasRenderingContext2D, w: number, h: number) => void; deps: any[]; className?: string; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { const c = ref.current!, g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); draw(g, c.width, c.height) }, deps)
  return <canvas ref={ref} width={w} height={h} className={className} />
}
export const useObjectUrl = (b: Blob | null | undefined) => { const [u, set] = useState<string | null>(null); useEffect(() => { if (!b) { set(null); return } const x = URL.createObjectURL(b); set(x); return () => URL.revokeObjectURL(x) }, [b]); return u }
