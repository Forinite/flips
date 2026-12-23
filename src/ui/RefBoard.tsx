import { useEffect, useRef, useState } from 'react'
import { ImagePlus, StickyNote, Trash2, X, BringToFront, Maximize } from 'lucide-react'
import { RefItem, uid } from '../engine/types'
import * as DB from '../engine/storage'
import * as E from '../state/editor'
import { set, toast, useStore } from '../state/store'
import { pickFiles } from '../platform'
import { Btn, Button } from './kit'

function Pic({ id }: { id: string }) {
  const [u, setU] = useState('')
  useEffect(() => { let x = ''; void E.media.fetchBlob(id).then(b => { if (b) { x = URL.createObjectURL(b); setU(x) } }); return () => URL.revokeObjectURL(x) }, [id])
  return u ? <img src={u} alt="Reference" draggable={false} /> : null
}
/** Pinned inspiration, separate from the animation. Saved with the project, never exported. */
export function RefBoard() {
  const p = useStore(s => s.project)!, [v, setV] = useState({ x: 60, y: 80, z: 1 }), [sel, setSel] = useState<string | null>(null), box = useRef<HTMLDivElement>(null), [live, setLive] = useState<RefItem | null>(null), fingers = useRef(new Map<number, { x: number; y: number }>())
  const save = (refs: RefItem[], label: string) => E.setProject({ refs }, label), items = p.refs.map(r => (live?.id === r.id ? live : r))
  const add = async (files: File[], at?: { x: number; y: number }) => {
    const out = [...E.project().refs], metas = { ...E.project().media }
    let n = 0
    for (const f of files) try { const m = await E.media.add(f, f.name, 'image'); await DB.putMedia(m.id, f); metas[m.id] = m; const k = Math.min(1, 320 / Math.max(m.width!, m.height!)); out.push({ id: uid('f'), kind: 'image', mediaId: m.id, x: (at?.x ?? (120 - v.x) / v.z) + n * 28, y: (at?.y ?? (140 - v.y) / v.z) + n * 28, w: m.width! * k, h: m.height! * k }); n++ } catch (e) { toast(e instanceof Error ? e.message : 'That picture could not be added.', 'error') }
    if (n) E.setProject({ refs: out, media: metas }, 'Add reference')
  }
  const drag = (e: React.PointerEvent, r: RefItem, size: boolean) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') return; e.stopPropagation(); setSel(r.id); const el = e.currentTarget as HTMLElement, x = e.clientX, y = e.clientY; el.setPointerCapture(e.pointerId); let cur = r; const mv = (q: PointerEvent) => { const dx = (q.clientX - x) / v.z, dy = (q.clientY - y) / v.z; cur = size ? { ...r, w: Math.max(60, r.w + dx), h: r.kind === 'image' ? Math.max(60, r.w + dx) * r.h / r.w : Math.max(50, r.h + dy) } : { ...r, x: r.x + dx, y: r.y + dy }; setLive(cur) }, up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); setLive(null); if (cur !== r) save(E.project().refs.map(i => (i.id === r.id ? cur : i)), size ? 'Resize reference' : 'Move reference') }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up) }
  return <div className="board" ref={box} onWheel={e => { const k = Math.exp(-e.deltaY * (Math.abs(e.deltaY) > 40 ? 0.0016 : 0.01)), z = Math.max(0.1, Math.min(4, v.z * k)); setV({ z, x: e.clientX - (e.clientX - v.x) * z / v.z, y: e.clientY - (e.clientY - v.y) * z / v.z }) }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void add([...e.dataTransfer.files], { x: (e.clientX - v.x) / v.z, y: (e.clientY - v.y) / v.z }) }}
    onPointerDown={e => { if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('plane')) return; setSel(null); const el = e.currentTarget, m = fingers.current; m.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (m.size > 1) return; let last = { x: e.clientX, y: e.clientY, d: 0 }; const mv = (q: PointerEvent) => { if (!m.has(q.pointerId)) return; m.set(q.pointerId, { x: q.clientX, y: q.clientY }); const a = [...m.values()], c = a.length > 1 ? { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) } : { ...a[0], d: 0 }, prev = last; last = c; if (!!prev.d !== !!c.d) return; const k = c.d && prev.d ? c.d / prev.d : 1; setV(o => ({ z: Math.max(0.1, Math.min(4, o.z * k)), x: c.x - (prev.x - o.x) * k, y: c.y - (prev.y - o.y) * k })) }, up = (q: PointerEvent) => { m.delete(q.pointerId); if (!m.size) { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) } }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up) }}>
    <div className="plane" style={{ transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` }}>{items.map(r => <div key={r.id} className={`ref ${r.kind} ${sel === r.id ? 'on' : ''}`} style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: r.kind === 'note' ? r.color : undefined }} onPointerDown={e => drag(e, r, false)}>
      {r.kind === 'image' ? <Pic id={r.mediaId!} /> : <textarea aria-label="Note" defaultValue={r.text} placeholder="Write a note" onFocus={() => setSel(r.id)} onBlur={e => e.target.value !== r.text && save(E.project().refs.map(i => (i.id === r.id ? { ...i, text: e.target.value } : i)), 'Edit note')} />}
      {sel === r.id && <><span className="ref-tools" style={{ transform: `scale(${1 / v.z})` }}><Btn icon={BringToFront} label="Bring to front" size={15} onClick={() => save([...p.refs.filter(i => i.id !== r.id), r], 'Arrange reference')} />{r.mediaId && <Btn icon={ImagePlus} label="Place on canvas" size={15} onClick={() => { E.placeMedia(E.project().media[r.mediaId!]); set({ board: false }) }} />}<Btn icon={Trash2} label="Remove" size={15} onClick={() => save(p.refs.filter(i => i.id !== r.id), 'Remove reference')} /></span><i className="corner" onPointerDown={e => drag(e, r, true)} /></>}</div>)}</div>
    <header className="board-bar"><b>Reference board</b><Button onClick={() => void pickFiles('image/*').then(add)}><ImagePlus size={15} /> Add pictures</Button><Button onClick={() => save([...p.refs, { id: uid('f'), kind: 'note', text: '', color: '#f1d98a', x: (160 - v.x) / v.z, y: (180 - v.y) / v.z, w: 200, h: 130 }], 'Add note')}><StickyNote size={15} /> Add note</Button><Btn icon={Maximize} label="Reset view" size={16} onClick={() => setV({ x: 60, y: 80, z: 1 })} /><Btn icon={X} label="Close board" onClick={() => set({ board: false })} /></header>
    {!p.refs.length && <p className="empty center">Collect character sheets, photos and notes here. Drop pictures anywhere, or add them from the bar above. The board is saved with this project and never appears in exports.</p>}</div>
}
