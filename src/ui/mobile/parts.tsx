import { CSSProperties, ComponentType, ReactNode, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, GripHorizontal } from 'lucide-react'

type IconT = ComponentType<{ size?: number; strokeWidth?: number }>
/** Panel that slides up from the bottom. Drag its handle down, tap outside or press back to close it. */
export function Sheet({ title, children, onClose, foot, tall, back }: { title?: string; children: ReactNode; onClose: () => void; foot?: ReactNode; tall?: boolean; back?: () => void }) {
  const [dy, setDy] = useState(0), out = useRef(false), y0 = useRef<number | null>(null), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [onClose])
  const end = () => { if (y0.current === null) return; y0.current = null; if (dy > Math.min(110, (ref.current?.offsetHeight ?? 300) / 3)) onClose(); else setDy(0) }
  return (
    <div className="sheet-veil" onPointerDown={e => { out.current = e.target === e.currentTarget }} onClick={e => out.current && e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${tall ? 'tall' : ''}`} role="dialog" aria-modal="true" aria-label={title ?? 'Options'} ref={ref} style={{ transform: dy ? `translateY(${dy}px)` : undefined }}>
        <div className="sheet-grab" onPointerDown={e => { y0.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={e => y0.current !== null && setDy(Math.max(0, e.clientY - y0.current))} onPointerUp={end} onPointerCancel={end}><i /></div>
        {title && <header>{back && <button type="button" className="mb" aria-label="Back" onClick={back}><ChevronLeft size={22} /></button>}<h2>{title}</h2></header>}
        <div className="sheet-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}
/** Icon above a label, as used in the bottom rows. */
export const Act = ({ icon: I, label, onClick, disabled, on, id }: { icon: IconT; label: string; onClick: () => void; disabled?: boolean; on?: boolean; id?: string }) =>
  <button type="button" id={id} className={`act ${on ? 'on' : ''}`} disabled={disabled} aria-pressed={on} onClick={onClick}><I size={22} strokeWidth={1.6} /><span>{label}</span></button>
export const IconBtn = ({ icon: I, label, onClick, on, hot, id, size = 23 }: { icon: IconT; label: string; onClick: () => void; on?: boolean; hot?: boolean; id?: string; size?: number }) =>
  <button type="button" id={id} className={`mb ${on ? 'on' : ''} ${hot ? 'hot' : ''}`} aria-label={label} aria-pressed={on} onClick={onClick}><I size={size} strokeWidth={1.7} /></button>
export const Row = ({ icon: I, label, note, onClick, right, id }: { icon?: IconT; label: string; note?: string; onClick?: () => void; right?: ReactNode; id?: string }) =>
  <div className="mrow"><button type="button" id={id} onClick={onClick} disabled={!onClick}>{I && <I size={20} strokeWidth={1.6} />}<span>{label}{note && <small>{note}</small>}</span></button>{right}</div>
export const Switch = ({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) =>
  <button type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} className={`switch ${value ? 'on' : ''}`} onClick={() => onChange(!value)}><i /></button>
/** Label on the left, current choice on the right. */
export const Choice = ({ label, value, onClick, disabled }: { label: string; value: string; onClick: () => void; disabled?: boolean }) =>
  <button type="button" className="choice" disabled={disabled} onClick={onClick}><span>{label}</span><b>{value}</b></button>
export const Options = <T extends string | number>({ value, list, onPick }: { value: T; list: { id: T; label: string; note?: string }[]; onPick: (v: T) => void }) =>
  <div className="options" role="listbox">{list.map(o => <button type="button" role="option" aria-selected={o.id === value} key={String(o.id)} onClick={() => onPick(o.id)}><span>{o.label}{o.note && <small>{o.note}</small>}</span><i className={o.id === value ? 'on' : ''}>{o.id === value && <Check size={15} strokeWidth={3} />}</i></button>)}</div>
/** Dragging the dotted handle moves a floating bar; `drop` decides where it lands. */
export function Handle({ label, onMove, onDrop, style }: { label: string; onMove?: (dx: number, dy: number) => void; onDrop: (x: number, y: number) => void; style?: CSSProperties }) {
  const s = useRef<{ x: number; y: number } | null>(null)
  return <div className="handle" role="button" aria-label={label} style={style} onPointerDown={e => { s.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={e => s.current && onMove?.(e.clientX - s.current.x, e.clientY - s.current.y)} onPointerUp={e => { if (!s.current) return; const d = Math.hypot(e.clientX - s.current.x, e.clientY - s.current.y); s.current = null; onMove?.(0, 0); if (d > 12) onDrop(e.clientX, e.clientY) }} onPointerCancel={() => { s.current = null; onMove?.(0, 0) }}><GripHorizontal size={18} /></div>
}
export const useLongPress = (run: (x: number, y: number) => void) => {
  const t = useRef(0), at = useRef({ x: 0, y: 0 }), fired = useRef(false), stop = () => clearTimeout(t.current)
  return { onPointerDown: (e: React.PointerEvent) => { fired.current = false; at.current = { x: e.clientX, y: e.clientY }; stop(); t.current = window.setTimeout(() => { fired.current = true; run(at.current.x, at.current.y) }, 480) }, onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > 8) stop() }, onPointerUp: stop, onPointerCancel: stop, onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); stop(); if (!fired.current) run(e.clientX, e.clientY); fired.current = true }, onClickCapture: (e: React.MouseEvent) => { if (fired.current) { e.preventDefault(); e.stopPropagation(); fired.current = false } } }
}
