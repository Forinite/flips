import { ReactNode, useEffect, useRef, useState } from 'react'
import { BoxSelect, Brush, ChartGantt, CircleHelp, Clapperboard, ClipboardPaste, Copy, CopyPlus, Droplet, Ellipsis, EllipsisVertical, Eraser, FlipHorizontal2, FlipVertical2, Grid3x3, Hand, ImagePlus, LassoSelect, Layers2, Layers as LayersI, LibraryBig, Lightbulb, Maximize, MessageSquareText, Mic, Minus, Move, Music, PaintBucket, Pause, Pencil, Pipette, Play, Plus, Presentation, Redo2, RotateCcw, Ruler, Scaling, Settings, Settings2, Shapes, SquareDashed, Trash2, Type, Undo2, Wand2, Wind, X } from 'lucide-react'
import * as E from '../../state/editor'
import { Tool, get, openDialog, set, useStore } from '../../state/store'
import { brushById, editBrush, prefs, setLayout, setPrefs, usePrefs } from '../../state/prefs'
import { compLength } from '../../engine/doc'
import { FONTS } from '../../engine/text'
import { pickFiles } from '../../platform'
import { FrameThumb, MEDIA, SaveState, StageView } from '../Editor'
import { stage } from '../stage'
import { BrushProps, Layers, OnionProps, SelectProps, Selected, Thumb, ToolProps, sample } from '../Panels'
import { ColorPicker } from '../ColorPicker'
import { Library } from '../Library'
import { RefBoard } from '../RefBoard'
import { frameMenu } from '../menus'
import { Bitmap, Check, Seg, Slider } from '../kit'
import { Act, Handle, IconBtn, Options, Row, Sheet, Switch, useLongPress } from './parts'
import { useLandscape } from './useMobile'
import { MobileStudio } from './MobileStudio'

export const openSheet = (sheet: string | null) => set({ sheet, pop: null })
const pick = (t: Tool) => { E.settle(); set({ tool: t, pop: null }) }
const phone = () => prefs().layout.phone
export const setPhone = (p: Partial<ReturnType<typeof phone>>) => setLayout({ phone: { ...phone(), ...p } })

/* ---------- top bar ---------- */
export function MobileTop({ studio }: { studio?: boolean }) {
  const view = useStore(s => s.view), [fit, setFit] = useState(true)
  useEffect(() => { const t = setTimeout(() => setFit(stage?.isFit() ?? true)); return () => clearTimeout(t) }, [view])
  return (
    <header className="m-top">
      <IconBtn icon={X} label="Close project" size={26} onClick={() => void E.closeProject()} /><SaveState />
      <button type="button" className="m-mode" id="m-studio" onClick={() => { openSheet(null); E.setWorkspace(studio ? 'classic' : 'studio') }}>{studio ? <Pencil size={21} strokeWidth={1.7} /> : <ChartGantt size={21} strokeWidth={1.7} />}<span>{studio ? 'Draw' : 'Studio'}</span></button>
      {!studio && !fit ? <IconBtn icon={Maximize} label="Fit canvas" onClick={() => stage?.fit()} /> : <span className="m-gap" />}
      <IconBtn icon={Clapperboard} label="Make movie" hot id="m-movie" onClick={() => { E.pause(); openDialog({ type: 'export' }) }} />
      <IconBtn icon={EllipsisVertical} label="More options" id="m-more" onClick={() => openSheet('menu')} />
    </header>
  )
}

/* ---------- tools ---------- */
const MAIN: [Tool, any, string][] = [['brush', Brush, 'Brush'], ['move', Move, 'Move'], ['eraser', Eraser, 'Eraser'], ['lasso', LassoSelect, 'Select'], ['fill', PaintBucket, 'Fill'], ['text', Type, 'Text']]
const EXTRA: [Tool, any, string][] = [['pencil', Pencil, 'Pencil'], ['smudge', Wind, 'Smudge'], ['blur', Droplet, 'Blur'], ['shape', Shapes, 'Shapes'], ['eyedropper', Pipette, 'Pick color'], ['perspective', BoxSelect, 'Perspective'], ['hand', Hand, 'Pan']]
function Tools({ land }: { land: boolean }) {
  const t = useStore(s => s.tool), open = useStore(s => s.pop === 'tools'), side = usePrefs(s => s.layout.phone.strip), m = useStore(s => s.mirror), extra = EXTRA.find(x => x[0] === t), [d, setD] = useState([0, 0])
  const X = extra?.[1] ?? Ellipsis
  return <>
    <nav className="m-tools" id="m-tools" aria-label="Tools" style={d[0] || d[1] ? { transform: `translate(${d[0]}px,${d[1]}px)` } : undefined}>
      <Handle label="Move the toolbar" onMove={(x, y) => setD(land ? [x, 0] : [0, y])} onDrop={(x, y) => setPhone({ strip: land ? (x < innerWidth / 2 ? 'end' : 'start') : y > innerHeight / 2 ? 'end' : 'start' })} />
      <div className="m-scroll">{MAIN.map(([id, I, label]) => <button type="button" key={id} id={`tool-${id}`} className={t === id ? 'on' : ''} aria-label={label} aria-pressed={t === id} onClick={() => pick(id)}><I size={22} strokeWidth={1.7} /></button>)}
        <button type="button" className={`${extra ? 'on' : 'alt'}`} aria-label={extra ? `${extra[2]}, more tools` : 'More tools'} aria-expanded={open} onClick={() => set({ pop: open ? null : 'tools' })}><X size={22} strokeWidth={1.7} /></button></div>
    </nav>
    {open && <div className={`m-extra ${side}`}>{EXTRA.map(([id, I, label]) => <Act key={id} icon={I} label={label} on={t === id} onClick={() => pick(id)} />)}<Act icon={FlipHorizontal2} label="Mirror" on={m.v || m.h} onClick={() => set({ mirror: { ...m, v: !(m.v || m.h), h: false }, pop: null })} /></div>}
  </>
}

/* ---------- options palette ---------- */
const Dot = ({ k }: { k: number }) => <i className="p-dot"><b style={{ width: `${Math.max(9, Math.min(1, k) * 72)}%` }} /></i>
const Fade = ({ k }: { k: number }) => <i className="p-dot"><b style={{ width: '64%', opacity: 0.18 + 0.82 * k }} /></i>
const Swatch = ({ c }: { c: string }) => <i className="p-sw"><b style={{ background: c }} /></i>
interface Opt { id: string; label: string; face: ReactNode; run?: () => void; pop?: ReactNode; off?: boolean; on?: boolean; gap?: boolean }
function Palette() {
  const p = usePrefs(), s = useStore(), ph = p.layout.phone, box = useRef<HTMLDivElement>(null), [d, setD] = useState([0, 0]), t = s.tool, sel = E.selectedClip(), clip = sel?.clip, ico = (I: any) => <I size={23} strokeWidth={1.6} />
  const color: Opt = { id: 'color', label: 'Color', face: <Swatch c={clip?.text && t !== 'brush' ? clip.text.color : p.color} />, run: () => openSheet('color') }, ruler: Opt = { id: 'ruler', label: 'Ruler', face: ico(Ruler), on: s.ruler.on, gap: true, run: () => { set({ ruler: { ...s.ruler, on: !s.ruler.on } }); if (!s.ruler.on) openSheet('ruler') } }
  const list: Opt[] = []
  if (t === 'brush' || t === 'pencil' || t === 'eraser') {
    const id = t === 'brush' ? p.brushId : t === 'pencil' ? p.pencilId : p.eraserId, b = brushById(id, p), up = (x: any) => editBrush(id, x)
    list.push({ id: 'brush', label: 'Brush', face: <Bitmap w={66} h={40} deps={[id, p.brushEdits[id]]} className="p-brush" draw={g => g.drawImage(sample({ ...b, opacity: 1 }), 20, 0, 176, 40, 0, 0, 66, 40)} />, run: () => openSheet('brush') },
      { id: 'size', label: 'Size', face: <Dot k={Math.sqrt(b.size / 300)} />, pop: <Slider label="Size" value={b.size} min={1} max={600} step={1} curve unit="px" onChange={v => up({ size: v })} /> })
    if (t === 'eraser') list.push({ id: 'fade', label: 'Softness', face: <i className="p-dot"><b style={{ width: '70%', filter: `blur(${(1 - b.hardness) * 4}px)` }} /></i>, pop: <Slider label="Softness" value={1 - b.hardness} scale={100} unit="%" onChange={v => up({ hardness: 1 - v })} /> })
    list.push({ id: 'alpha', label: 'Opacity', face: <Fade k={b.opacity} />, pop: <Slider label="Opacity" value={b.opacity} scale={100} unit="%" min={0.01} onChange={v => up({ opacity: v })} /> })
    if (t !== 'eraser') list.push(color)
    list.push(ruler)
  } else if (t === 'blur' || t === 'smudge') {
    const r = p.retouch[t], up = (x: any) => setPrefs({ retouch: { ...p.retouch, [t]: { ...r, ...x } } })
    list.push({ id: 'size', label: 'Size', face: <Dot k={Math.sqrt(r.size / 300)} />, pop: <Slider label="Size" value={r.size} min={4} max={400} step={1} curve unit="px" onChange={v => up({ size: v })} /> }, { id: 'str', label: 'Strength', face: <Fade k={r.strength} />, pop: <Slider label="Strength" value={r.strength} scale={100} unit="%" onChange={v => up({ strength: v })} /> }, { id: 'more', label: 'More', face: ico(Settings2), gap: true, run: () => openSheet('tool') })
  } else if (t === 'fill') {
    const f = p.fill, up = (x: any) => setPrefs({ fill: { ...f, ...x } })
    list.push({ id: 'tol', label: 'Tolerance', face: <Fade k={f.tolerance / 100} />, pop: <Slider label="Tolerance" value={f.tolerance} min={0} max={100} step={1} unit="%" onChange={v => up({ tolerance: v })} /> }, { id: 'gap', label: 'Gaps', face: <i className="p-gap"><b style={{ width: 3 + f.gap / 3 }} /></i>, pop: <Slider label="Close gaps up to" value={f.gap} min={0} max={40} step={1} unit="px" onChange={v => up({ gap: v })} /> }, color, { id: 'more', label: 'More', face: ico(Settings2), gap: true, run: () => openSheet('tool') })
  } else if (t === 'text' || clip?.text) {
    const x = clip?.text, up = (q: any) => { if (x) E.setText(clip!.id, q); setPrefs({ text: { ...p.text, ...q } }) }, size = x?.size ?? p.text.size
    list.push({ id: 'add', label: 'Add', face: ico(Type), run: () => { const c = stage!.docAtCenter(); void E.addText(c.x, c.y).then(() => openSheet('clip')) } }, { id: 'font', label: 'Font', face: <span style={{ font: `18px ${FONTS.find(f => f.name === (x?.font ?? p.text.font))?.stack}` }}>Aa</span>, gap: true, run: () => openSheet('font') }, { id: 'size', label: 'Size', face: <Dot k={Math.sqrt(size / 400)} />, pop: <Slider label="Size" value={size} min={6} max={600} step={1} curve unit="px" onChange={v => up({ size: v })} /> }, color)
    if (x) list.push({ id: 'edit', label: 'Edit', face: ico(Pencil), gap: true, run: () => openSheet('clip') })
  } else if (t === 'move' || t === 'perspective') {
    const flip = (k: 'sx' | 'sy') => () => { if (clip) E.setTf(clip.id, { ...clip.tf, [k]: -clip.tf[k] }, 'Flip'); else { const f = stage?.floatTf(), q = s.selection; if (f) stage!.setFloatTf({ ...f, [k]: -f[k] }); else if (q) stage!.setFloatTf({ x: 0, y: 0, sx: k === 'sx' ? -1 : 1, sy: k === 'sy' ? -1 : 1, rot: 0, ax: q.x + q.w / 2, ay: q.y + q.h / 2 }) } }, off = !clip && !s.selection
    list.push({ id: 'fh', label: 'Flip', face: ico(FlipHorizontal2), off, run: flip('sx') }, { id: 'fv', label: 'Flip up', face: ico(FlipVertical2), off, run: flip('sy') }, { id: 'ex', label: 'Exact', face: ico(Scaling), off: !clip, run: () => openSheet('clip') }, { id: 'del', label: 'Delete', face: ico(Trash2), off, gap: true, run: () => void (s.selection ? E.deletePixels() : import('../menus').then(m => m.deleteSelection())) })
  } else if (t === 'lasso') {
    const off = !s.selection
    list.push({ id: 'mode', label: p.select.mode === 'rect' ? 'Box' : 'Freeform', face: ico(p.select.mode === 'rect' ? SquareDashed : LassoSelect), run: () => setPrefs({ select: { ...p.select, mode: p.select.mode === 'rect' ? 'lasso' : 'rect' } }) }, { id: 'copy', label: 'Copy', face: ico(Copy), off, run: () => void E.copy() }, { id: 'del', label: 'Delete', face: ico(Trash2), off, run: () => void E.deletePixels() }, { id: 'none', label: 'Done', face: ico(X), off, run: () => { E.settle(); set({ selection: null }) } }, { id: 'more', label: 'More', face: ico(Settings2), gap: true, run: () => openSheet('select') })
  } else if (t === 'shape') {
    const q = p.shape
    list.push({ id: 'kind', label: { line: 'Line', rect: 'Rectangle', square: 'Square', ellipse: 'Ellipse', circle: 'Circle' }[q.kind], face: ico(q.kind === 'line' ? Minus : Shapes), run: () => openSheet('tool') }, { id: 'w', label: 'Width', face: <Dot k={Math.sqrt(q.width / 120)} />, pop: <Slider label="Line width" value={q.width} min={1} max={200} step={1} curve unit="px" onChange={v => setPrefs({ shape: { ...q, width: v } })} /> }, color)
  } else if (t === 'eyedropper') list.push(color)
  else list.push({ id: 'fit', label: 'Fit', face: ico(Maximize), run: () => stage?.fit() })
  const popped = list.find(o => o.pop && o.id === s.pop)
  return (
    <aside className={`m-pal ${ph.pal}`} id="m-pal" aria-label="Tool options" ref={box} style={{ top: `${ph.palY * 100}%`, transform: `translate(${d[0]}px, calc(-${ph.palY * 100}% + ${d[1]}px))` }}>
      <Handle label="Move the options" onMove={(x, y) => setD([x, y])} onDrop={(x, y) => { const r = box.current!.parentElement!.getBoundingClientRect(), h = box.current!.offsetHeight, room = Math.max(1, r.height - h); setPhone({ pal: x < r.left + r.width / 2 ? 'start' : 'end', palY: Math.max(0, Math.min(1, (y - 14 - r.top) / room)) }) }} />
      <div className="m-scroll">{list.map(o => <button type="button" key={o.id} data-opt={o.id} disabled={o.off} aria-pressed={o.on} aria-expanded={o.pop ? popped === o : undefined} className={`${o.gap ? 'gap' : ''} ${o.on || popped === o ? 'on' : ''}`} onClick={() => (o.pop ? set({ pop: s.pop === o.id ? null : o.id }) : (set({ pop: null }), o.run?.()))}>{o.face}<span>{o.label}</span></button>)}</div>
      {popped && <div className="m-pop">{popped.pop}</div>}
    </aside>
  )
}

/* ---------- frames ---------- */
function FrameCell({ i, start, dur, cell, on, w, h, tick, comp, onPick }: any) {
  const press = useLongPress((x, y) => { E.goTo(start); set({ menu: { x, y, items: frameMenu() } }) })
  return <button type="button" className={`m-cell ${on ? 'on' : ''}`} style={{ left: i * cell }} aria-label={`Frame ${start + 1}`} aria-current={on} {...press} onClick={onPick}><FrameThumb frame={start} w={w} h={h} tick={tick} comp={comp} /><em>{start + 1}</em>{dur > 1 && <i>×{dur}</i>}</button>
}
function FrameDock() {
  const p = useStore(s => s.project)!, f = useStore(s => s.frame), tick = useStore(s => s.tick), path = useStore(s => s.path), playing = useStore(s => s.playing), box = useRef<HTMLDivElement>(null), [win, setWin] = useState({ x: 0, w: 300 }), CELL = 62, touched = useRef(false), rest = useRef(0), pull = useRef(0)
  useStore(s => s.active)
  const c = p.comps[path[path.length - 1].compId], segs = E.segs(), cur = Math.max(0, segs.findIndex(s => f >= s.start && f < s.end)), [w, h] = E.thumbSize(p, 116), t = E.activeTrack(), past = f >= compLength(c)
  useEffect(() => { const el = box.current!, ro = new ResizeObserver(() => setWin(q => ({ ...q, w: el.clientWidth }))); ro.observe(el); return () => ro.disconnect() }, [])
  // Jumps rather than glides: a tap on a strip that is still moving would be swallowed by the browser.
  // The strip follows the playhead, and scrubs it when it is the finger doing the scrolling.
  useEffect(() => { if (!touched.current) box.current?.scrollTo({ left: cur * CELL, behavior: 'auto' }) }, [cur, win.w, segs.length])
  const scrolled = () => { const el = box.current!; setWin({ x: el.scrollLeft, w: el.clientWidth }); if (!touched.current) return; const s = segs[Math.max(0, Math.min(segs.length - 1, Math.round(el.scrollLeft / CELL)))]; if (s && (f < s.start || f >= s.end)) E.goTo(s.start, { sound: true }); clearTimeout(rest.current); rest.current = window.setTimeout(() => { touched.current = false }, 180) }
  const i0 = Math.max(0, Math.floor((win.x - win.w / 2) / CELL) - 1), i1 = Math.min(segs.length, Math.ceil((win.x + win.w / 2) / CELL) + 2)
  return (
    <div className="m-dock" id="m-dock">
      <div className="m-pull" role="button" aria-label="Open Studio timeline" onPointerDown={e => { pull.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerUp={e => { if (pull.current - e.clientY > 18 || Math.abs(pull.current - e.clientY) < 5) E.setWorkspace('studio') }}><i /></div>
      <button type="button" className="m-layer" id="m-layers" aria-label={`Layers. ${t?.name} is selected`} onClick={() => openSheet('layers')}>{t && t.kind !== 'audio' ? <Thumb t={t} /> : <LayersI size={18} />}<span>{t?.name}</span></button>
      <div className="m-strip" ref={box} onScroll={scrolled} onPointerDown={() => { touched.current = true; clearTimeout(rest.current); if (get().playing) E.pause() }} onPointerUp={() => { rest.current = window.setTimeout(() => { touched.current = false }, 400) }} aria-label="Frames">
        <div style={{ width: win.w + (segs.length - 1) * CELL, paddingLeft: win.w / 2 - 28 }}><div className="m-cells">{segs.slice(i0, i1).map((s, k) => <FrameCell key={s.start} i={i0 + k} start={s.start} dur={s.end - s.start} cell={CELL} on={!past && i0 + k === cur} w={w} h={h} tick={playing ? 0 : tick} comp={c} onPick={() => { touched.current = false; E.goTo(s.start) }} />)}
          <button type="button" className="m-cell add" id="add-frame" aria-label="Add frame at the end" style={{ left: segs.length * CELL }} onClick={() => { touched.current = false; E.goTo(compLength(c) - 1); E.addFrame() }}><Plus size={20} /></button></div></div></div>
      <button type="button" className="m-play" id="m-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { touched.current = false; E.togglePlay() }}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
    </div>
  )
}
export const importMedia = () => void pickFiles(MEDIA).then(f => E.importFiles(f))
export const Undo = () => { const u = useStore(s => s.undoLabel), r = useStore(s => s.redoLabel); return <><Act icon={Undo2} label="Undo" disabled={!u} onClick={() => void E.undo()} /><Act icon={Redo2} label="Redo" disabled={!r} onClick={() => void E.redo()} /></> }
export const CopyPaste = () => <><Act icon={Copy} label="Copy" onClick={() => void E.copy()} /><Act icon={ClipboardPaste} label="Paste" onClick={() => void E.paste()} /></>
function Bottom({ land }: { land: boolean }) {
  const media = <><Act icon={ImagePlus} label="Image/Video" onClick={importMedia} /><Act icon={Music} label="Audio" onClick={() => openSheet('audio')} /></>
  const more = <><Act icon={CopyPlus} label="Duplicate" onClick={() => E.duplicateFrames()} /><Act icon={Minus} label="Shorter" onClick={() => E.hold(-1)} /><Act icon={Plus} label="Longer" onClick={() => E.hold(1)} /><Act icon={Eraser} label="Clear" onClick={() => void E.clearFrame()} /><Act icon={Trash2} label="Delete" onClick={() => { set({ selClips: [] }); E.deleteFrames() }} /></>
  return land ? <footer className="m-foot land"><span className="m-card"><Undo /></span><FrameDock /><span className="m-card m-scroll">{media}<CopyPaste />{more}</span></footer>
    : <footer className="m-foot"><FrameDock /><div className="m-acts"><Undo /><CopyPaste />{media}{more}</div></footer>
}
function ZoomNote() { const z = useStore(s => s.view.z), [on, setOn] = useState(false), first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return } setOn(true); const t = setTimeout(() => setOn(false), 900); return () => clearTimeout(t) }, [z]); return on ? <div className="m-note" aria-live="polite">{Math.round(z * 100)}%</div> : null }

/* ---------- sheets ---------- */
function MenuSheet() {
  const p = useStore(s => s.project)!, onion = usePrefs(s => s.onion), studio = usePrefs(s => s.workspace === 'studio'), mini = usePrefs(s => s.layout.phone.mini), G = p.guides, go = (f: () => void) => () => { openSheet(null); f() }
  return <Sheet tall onClose={() => openSheet(null)} foot={<button type="button" className="m-big" onClick={go(() => { E.pause(); openDialog({ type: 'export' }) })}>Make movie</button>}>
    <Row icon={Lightbulb} label="Take the tour" note="Where everything is" onClick={go(() => set({ tour: 1 }))} /><hr />
    <Row icon={Pencil} label="Project settings" onClick={go(() => openDialog({ type: 'project' }))} />
    <Row icon={Layers2} label="Onion skin" onClick={() => openSheet('onion')} right={<><button type="button" className="m-edit" onClick={() => openSheet('onion')}>Edit</button><Switch label="Onion skin" value={onion.on} onChange={on => setPrefs({ onion: { ...onion, on } })} /></>} />
    <Row icon={Grid3x3} label="Grid" onClick={() => openSheet('grid')} right={<><button type="button" className="m-edit" onClick={() => openSheet('grid')}>Edit</button><Switch label="Grid" value={G.grid && G.visible} onChange={v => E.setProject({ guides: { ...G, grid: v, visible: v || G.visible } }, 'Change grid')} /></>} />
    <Row icon={Wand2} label="Magic Cut" onClick={go(() => openDialog({ type: 'cutout', mediaId: '' }))} />
    {studio && <Row icon={Play} label="Preview window" right={<Switch label="Preview window" value={mini} onChange={v => setPhone({ mini: v })} />} />}<hr />
    <Row icon={LibraryBig} label="Library" note="Saved drawings, sounds and motion" onClick={go(() => set({ library: true }))} />
    <Row icon={Presentation} label="Reference board" onClick={go(() => { E.pause(); set({ board: true }) })} />
    <Row icon={RotateCcw} label="Earlier versions" onClick={go(() => openDialog({ type: 'versions' }))} />
    <Row icon={Settings} label="Settings" onClick={go(() => openDialog({ type: 'settings' }))} /><Row icon={CircleHelp} label="Help" onClick={go(() => openDialog({ type: 'shortcuts' }))} />
  </Sheet>
}
export function Sheets() {
  const s = useStore(q => q.sheet), t = useStore(q => q.tool), p = useStore(q => q.project)!, clip = useStore(q => q.selClips), pr = usePrefs(), shut = () => openSheet(null), G = p.guides, up = (g: Partial<typeof G>) => E.setProject({ guides: { ...G, ...g } }, 'Change guides', 'guides')
  const r = useStore(q => q.ruler)
  switch (s) {
    case 'menu': return <MenuSheet />
    case 'brush': return <Sheet title={t === 'eraser' ? 'Eraser' : 'Brushes'} tall onClose={shut}><BrushProps kind={t === 'eraser' ? 'eraser' : t === 'pencil' ? 'pencil' : 'brush'} /></Sheet>
    case 'color': { const x = E.selectedClip()?.clip; return x?.text ? <Sheet title="Text color" tall onClose={shut}><TextColor /></Sheet> : <Sheet title="Color" tall onClose={shut}><ColorPicker /></Sheet> }
    case 'font': { const x = E.selectedClip()?.clip; return <Sheet title="Font" tall onClose={shut}><Options value={x?.text?.font ?? pr.text.font} list={FONTS.map(f => ({ id: f.name, label: f.name }))} onPick={font => { if (x?.text) E.setText(x.id, { font }); setPrefs({ text: { ...pr.text, font } }); shut() }} /></Sheet> }
    case 'tool': return <Sheet title="Tool options" onClose={shut}><ToolProps /></Sheet>
    case 'select': return <Sheet title="Selection" onClose={shut}><SelectProps has={!!get().selection} /></Sheet>
    case 'ruler': return <Sheet title="Ruler" onClose={shut}><Seg label="Ruler shape" value={r.kind} options={[{ id: 'line', label: 'Straight' }, { id: 'ellipse', label: 'Ellipse' }]} onChange={kind => set({ ruler: { ...r, kind } })} /><Slider label="Angle" value={Math.round(r.angle * 180 / Math.PI)} min={-180} max={180} step={1} unit="°" onChange={a => set({ ruler: { ...r, angle: a * Math.PI / 180 } })} /><p className="hint">Draw close to the edge and the line follows it. On the canvas, drag the square to move the ruler and the round handle to turn it.</p></Sheet>
    case 'clip': return <Sheet title="Selected item" tall onClose={shut}>{clip.length ? <Selected /> : <p className="empty">Nothing is selected.</p>}</Sheet>
    case 'layers': return <Sheet title="Layers" tall onClose={shut}><Layers /></Sheet>
    case 'onion': return <Sheet title="Onion skin" tall onClose={shut} back={() => openSheet('menu')}><OnionProps /></Sheet>
    case 'grid': return <Sheet title="Grid and guides" tall onClose={shut} back={() => openSheet('menu')}><Check label="Show guides and grid" value={G.visible} onChange={v => up({ visible: v })} /><Check label="Grid" value={G.grid} onChange={v => up({ grid: v, visible: true })} /><Slider label="Spacing" value={G.gridSize} min={2} max={400} step={1} curve unit="px" onChange={v => up({ gridSize: v })} /><Slider label="Grid opacity" value={G.gridOpacity} scale={100} unit="%" min={0.05} onChange={v => up({ gridOpacity: v })} /><Check label="Center lines" value={G.center} onChange={v => up({ center: v, visible: true })} /><Check label="Snap to guides" value={pr.snapping} onChange={v => setPrefs({ snapping: v })} /><Seg label="Perspective" value={String(G.perspective)} options={[{ id: '0', label: 'No perspective' }, { id: '1', label: '1 point' }, { id: '2', label: '2' }, { id: '3', label: '3' }]} onChange={v => up({ perspective: +v as 0, visible: true })} />{G.perspective > 0 && <Check label="Snap strokes to perspective" value={G.perspectiveSnap} onChange={v => up({ perspectiveSnap: v })} />}</Sheet>
    case 'audio': return <Sheet title="Add audio" onClose={shut}><Row icon={Music} label="Sound file" onClick={() => { shut(); void pickFiles('audio/*,.mp3,.wav,.m4a,.aac').then(f => E.importFiles(f)) }} /><Row icon={Mic} label="Record your voice" onClick={() => { shut(); openDialog({ type: 'record' }) }} /><Row icon={MessageSquareText} label="Voice Maker" note="Turn typed words into speech" onClick={() => { shut(); openDialog({ type: 'voice' }) }} /><Row icon={LibraryBig} label="From your library" onClick={() => { shut(); set({ library: true }) }} /></Sheet>
    case 'track': return <Sheet title="Add" onClose={shut}><Row icon={LayersI} label="Drawing layer" onClick={() => { shut(); E.addTrack() }} /><Row icon={ImagePlus} label="Image or video" onClick={() => { shut(); importMedia() }} /><Row icon={Music} label="Audio" onClick={() => openSheet('audio')} /><Row icon={Type} label="Text" onClick={() => { shut(); void E.addText(p.width * 0.3, p.height / 2).then(() => openSheet('clip')) }} /></Sheet>
    default: return null
  }
}
function TextColor() { const c = E.selectedClip()?.clip, color = usePrefs(s => s.color), first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return } if (c?.text) E.setText(c.id, { color }) }, [color]); return <ColorPicker /> }

export function MobileEditor() {
  const studio = usePrefs(s => s.workspace === 'studio'), ph = usePrefs(s => s.layout.phone), land = useLandscape(), full = useStore(s => s.fullscreen), lib = useStore(s => s.library), board = useStore(s => s.board), pop = useStore(s => s.pop), covered = useStore(s => !!s.dialog)
  // Touching the canvas puts any open popover away.
  useEffect(() => { if (!pop) return; const f = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.m-pal,.m-tools,.m-extra')) set({ pop: null }) }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true) }, [pop])
  return (
    <div inert={covered} className={`mob ${land ? 'land' : 'port'} strip-${ph.strip} ${full ? 'full' : ''}`}>
      {studio ? <MobileStudio land={land} /> : <>{!full && <MobileTop />}<main className="m-main"><div className="m-stage"><StageView />{!full && <Palette />}<ZoomNote /></div>{!full && <Tools land={land} />}</main>{!full && <Bottom land={land} />}</>}
      {lib && <div className="m-lib"><Library /></div>}{board && <RefBoard />}<Sheets />
    </div>
  )
}
