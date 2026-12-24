import { useEffect, useRef, useState } from 'react'
import { ArrowBigLeft, BoxSelect, Brush, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Copy, Droplet, Eraser, Expand, FileAudio, FileDown, FlipHorizontal2, Fullscreen, Group, Hand, Home, ImagePlus, LassoSelect, Layers2, Library as LibI, Link2, Lock, LockOpen, Maximize, Mic, Minimize, MoreVertical, Move, PaintBucket, PanelBottomOpen, Pause, Pencil, PictureInPicture2, Pipette, Play, Plus, Presentation, Redo2, Repeat, RotateCcw, Ruler, Scissors, Settings, Shapes, SkipBack, SkipForward, SlidersHorizontal, Square, Trash2, Type, Undo2, Volume2, VolumeX, X, ZoomIn, ZoomOut, Magnet, MessageSquareText, Film, Eye, EyeOff, Wind } from 'lucide-react'
import * as E from '../state/editor'
import { Tool, get, openDialog, set, useStore } from '../state/store'
import { setLayout, setPrefs, usePrefs } from '../state/prefs'
import { bindView } from '../state/shortcuts'
import { compLength } from '../engine/doc'
import { Player } from '../engine/player'
import { pickFiles } from '../platform'
import { Stage, setStage, stage } from './stage'
import { TINT, setSkin, skin, TimelineView, rowHeight, rows, setTimeline } from './timelineView'
import { Btn, Button, Logo, Num } from './kit'
import { Dock, OnionProps } from './Panels'
import { frameMenu, layerMenu } from './menus'
import { Library } from './Library'
import { RefBoard } from './RefBoard'

export const MEDIA = 'image/*,video/*,audio/*,.mp3,.wav,.m4a,.aac,.mov,.mkv'
const TOOLS: { id: Tool; icon: any; label: string; gap?: boolean }[] = [
  { id: 'brush', icon: Brush, label: 'Brush' }, { id: 'pencil', icon: Pencil, label: 'Pencil' }, { id: 'eraser', icon: Eraser, label: 'Eraser' }, { id: 'fill', icon: PaintBucket, label: 'Fill' }, { id: 'eyedropper', icon: Pipette, label: 'Eyedropper' },
  { id: 'lasso', icon: LassoSelect, label: 'Select', gap: true }, { id: 'move', icon: Move, label: 'Move' }, { id: 'perspective', icon: BoxSelect, label: 'Perspective' },
  { id: 'blur', icon: Droplet, label: 'Blur', gap: true }, { id: 'smudge', icon: Wind, label: 'Smudge' }, { id: 'shape', icon: Shapes, label: 'Shapes' }, { id: 'text', icon: Type, label: 'Text' }, { id: 'hand', icon: Hand, label: 'Pan', gap: true },
]
export function ToolRail() {
  const t = useStore(s => s.tool), m = useStore(s => s.mirror), r = useStore(s => s.ruler.on), p = usePrefs()
  return (
    <nav className="rail" aria-label="Tools">
      {TOOLS.map(x => <Btn key={x.id} id={`tool-${x.id}`} icon={x.icon} label={x.label} cmd={x.id} on={t === x.id} className={x.gap ? 'gap' : ''} tip="right" onClick={() => { E.settle(); set({ tool: x.id }) }} />)}
      <Btn icon={Ruler} label="Ruler" cmd="ruler" className="gap" tip="right" on={r} onClick={() => set(s => ({ ruler: { ...s.ruler, on: !s.ruler.on } }))} />
      <Btn icon={FlipHorizontal2} label="Mirror drawing" cmd="mirror" tip="right" on={m.v || m.h} onClick={() => set(s => ({ mirror: { ...s.mirror, v: !(s.mirror.v || s.mirror.h), h: false } }))} />
      <button type="button" className="chip" aria-label="Color" onMouseDown={e => e.preventDefault()} onClick={() => { setLayout({ sideOpen: true, closed: p.layout.closed.filter(c => c !== 'color') }); if (!['brush', 'pencil', 'fill', 'shape'].includes(t)) set({ tool: 'brush' }); set({ drawer: 'side' }) }}><i style={{ background: p.color2 }} /><b style={{ background: p.color }} /></button>
    </nav>
  )
}
export function SaveState() {
  const s = useStore(x => x.save), t = s === 'saving' ? 'Saving' : s === 'dirty' ? 'Unsaved changes' : s === 'error' ? 'Not saved' : 'Saved'
  return <button type="button" className={`save ${s}`} aria-live="polite" onMouseDown={e => e.preventDefault()} onClick={() => void E.save(true)} title="Save now"><i /><span>{t}</span></button>
}
export function TopBar() {
  const p = useStore(s => s.project)!, u = useStore(s => s.undoLabel), r = useStore(s => s.redoLabel), w = usePrefs(s => s.workspace)
  return (
    <header className="top">
      <button type="button" className="brand" aria-label="Home" title="Back to your projects" onClick={() => void E.closeProject()}><Logo size={20} /><Home size={16} strokeWidth={1.75} /></button>
      <button type="button" className="pname" onClick={() => openDialog({ type: 'project' })} title="Project settings"><b>{p.name}</b><small>{p.width} × {p.height}, {p.fps} fps</small></button>
      <SaveState />
      <span className="undo"><Btn icon={Undo2} label={u ? `Undo ${u.toLowerCase()}` : 'Nothing to undo'} cmd="undo" disabled={!u} onClick={() => void E.undo()} /><Btn icon={Redo2} label={r ? `Redo ${r.toLowerCase()}` : 'Nothing to redo'} cmd="redo" disabled={!r} onClick={() => void E.redo()} /></span>
      <div className="seg work" role="radiogroup" aria-label="Workspace">{(['classic', 'studio'] as const).map(x => <button type="button" key={x} role="radio" aria-checked={w === x} className={w === x ? 'on' : ''} onMouseDown={e => e.preventDefault()} onClick={() => E.setWorkspace(x)}>{x === 'classic' ? 'Classic' : 'Studio'}</button>)}</div>
      <span className="right">
        <Btn icon={LibI} label="Library" onClick={() => set(s => ({ library: !s.library }))} on={useStore(s => s.library)} /><Btn icon={Presentation} label="Reference board" onClick={() => { E.pause(); set({ board: true }) }} />
        <Btn icon={Settings} label="Settings" onClick={() => openDialog({ type: 'settings' })} /><Btn icon={CircleHelp} label="Help and shortcuts" cmd="help" onClick={() => openDialog({ type: 'shortcuts' })} />
        <button type="button" className="button primary" id="export-btn" onMouseDown={e => e.preventDefault()} onClick={() => { E.pause(); openDialog({ type: 'export' }) }}><FileDown size={16} /> <span>Export</span></button>
        <Btn icon={MoreVertical} label="More" className="only-phone" onClick={e => set({ menu: { x: e.clientX, y: e.clientY, items: [{ label: 'Library', run: () => set({ library: true }) }, { label: 'Reference board', run: () => { E.pause(); set({ board: true }) } }, { label: 'Preview window', run: () => setPrefs(s => ({ layout: { ...s.layout, preview: { ...s.layout.preview, x: 60, y: 70, w: 260, open: true } } })) }, { label: 'Project settings', run: () => openDialog({ type: 'project' }) }, { label: 'Settings', run: () => openDialog({ type: 'settings' }) }, { label: 'Help and shortcuts', run: () => openDialog({ type: 'shortcuts' }) }] } })} />
        <Btn icon={SlidersHorizontal} label="Properties" className="only-small" onClick={() => set(s => ({ drawer: s.drawer === 'side' ? 'none' : 'side' }))} />
      </span>
    </header>
  )
}

export function StageView() {
  const host = useRef<HTMLDivElement>(null), a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null), z = useStore(s => s.view.z), full = useStore(s => s.fullscreen), [over, setOver] = useState(false)
  useEffect(() => { const s = new Stage(host.current!, a.current!, b.current!); setStage(s); bindView(s); return () => { s.destroy(); setStage(null); bindView(null) } }, [])
  const path = useStore(s => s.path), p = useStore(s => s.project)!
  return (
    <div className={`stage ${over ? 'drop' : ''}`} ref={host} onDragOver={e => { if ([...e.dataTransfer.types].some(t => t === 'Files' || t === 'text/asset')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const at = stage!.clientToDoc(e.clientX, e.clientY), id = e.dataTransfer.getData('text/asset'); if (id) void import('../state/assets').then(m => { const x = m.useAssets.getState().list.find(q => q.id === id); if (x) void m.useAsset(x, at) }); else void E.importFiles([...e.dataTransfer.files], at) }}>
      <canvas ref={a} /><canvas ref={b} id="stage" aria-label="Drawing canvas" />
      {path.length > 1 && <div className="crumbs" aria-label="Where you are">{path.map((c, i) => <span key={c.compId + i}>{i > 0 && <ChevronRight size={13} />}<button type="button" disabled={i === path.length - 1} onClick={() => E.closeTo(i)}>{p.comps[c.compId]?.name}</button></span>)}<Button onClick={() => E.closeTo(path.length - 2)}><ArrowBigLeft size={14} /> Close group</Button></div>}
      <div className="zoom"><Btn icon={ZoomOut} label="Zoom out" cmd="zoomOut" size={16} tip="up" onClick={() => stage?.zoomBy(0.8)} /><button type="button" title="Actual size" onMouseDown={e => e.preventDefault()} onClick={() => stage?.actual()}>{Math.round(z * 100)}%</button><Btn icon={ZoomIn} label="Zoom in" cmd="zoomIn" size={16} tip="up" onClick={() => stage?.zoomBy(1.25)} /><Btn icon={Maximize} label="Fit canvas" cmd="fit" size={16} tip="up" onClick={() => stage?.fit()} /><Btn icon={full ? Minimize : Fullscreen} label={full ? 'Leave full screen' : 'Full-screen canvas'} cmd="full" size={16} tip="up" onClick={() => set({ fullscreen: !full })} /></div>
    </div>
  )
}

export const timecode = (f: number, fps: number) => { const s = Math.floor(f / fps); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.floor(f % fps)).padStart(2, '0')}` }
function Transport() {
  const f = useStore(s => s.frame), on = useStore(s => s.playing), p = useStore(s => s.project)!, path = useStore(s => s.path), range = useStore(s => s.range), loop = usePrefs(s => s.loop), rate = usePrefs(s => s.rate), onion = usePrefs(s => s.onion.on), len = compLength(p.comps[path[path.length - 1].compId]), [pop, setPop] = useState(false)
  return (
    <div className="transport">
      <span className="set"><Btn icon={ChevronsLeft} label="First frame" cmd="first" tip="up" onClick={() => E.goTo(0)} /><Btn icon={SkipBack} label="Previous frame" cmd="prevDrawing" tip="up" onClick={() => E.stepDrawing(-1)} />
        <button type="button" id="play" className={`play ${on ? 'on' : ''}`} aria-label={on ? 'Pause' : 'Play'} title={on ? 'Pause' : 'Play'} onMouseDown={e => e.preventDefault()} onClick={E.togglePlay}>{on ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
        <Btn icon={Square} label="Stop and go back" size={15} tip="up" onClick={E.stopPlay} /><Btn icon={SkipForward} label="Next frame" cmd="nextDrawing" tip="up" onClick={() => E.stepDrawing(1)} /><Btn icon={ChevronsRight} label="Last frame" cmd="last" tip="up" onClick={() => E.goTo(len - 1)} /></span>
      <span className="set"><Btn icon={Repeat} label={loop ? 'Looping' : 'Play once'} cmd="loop" on={loop} size={16} tip="up" onClick={() => { setPrefs({ loop: !loop }); E.refreshPlay() }} /><Btn icon={RotateCcw} label="Restart" size={16} tip="up" onClick={() => { E.pause(); E.play(range?.[0] ?? 0) }} />
        <span className="onion"><Btn icon={Layers2} label="Onion skin" cmd="onion" on={onion} size={17} tip="up" onClick={() => setPrefs(s => ({ onion: { ...s.onion, on: !s.onion.on } }))} /><button type="button" className="caret" aria-label="Onion skin settings" aria-expanded={pop} onClick={() => setPop(!pop)}><ChevronRight size={12} /></button>{pop && <div className="pop" onPointerLeave={e => e.pointerType === 'mouse' && setPop(false)}><h4>Onion skin</h4><OnionProps /></div>}</span></span>
      <span className="count" id="counter"><b>{f + 1}</b> / {len}<small>{timecode(f, p.fps)}</small></span>
      <label className="fps"><Num label="Frames per second" value={p.fps} min={1} max={60} onChange={n => E.setFps(Math.round(n))} width={42} />fps</label>
      <span className="select small"><select aria-label="Playback speed" value={rate} onChange={e => { setPrefs({ rate: +e.target.value }); E.refreshPlay(); e.target.blur() }}>{[0.25, 0.5, 0.75, 1, 1.5, 2].map(r => <option key={r} value={r}>{r}×</option>)}</select></span>
      {range && <button type="button" className="tag" onClick={() => set({ range: null })}>Playing {range[0] + 1} to {range[1]} <X size={12} /></button>}
    </div>
  )
}

/* ---------- Classic ---------- */
function Strip() {
  const p = useStore(s => s.project)!, f = useStore(s => s.frame), tick = useStore(s => s.tick), path = useStore(s => s.path), playing = useStore(s => s.playing), box = useRef<HTMLDivElement>(null), [win, setWin] = useState({ x: 0, w: 1200 }), [drag, setDrag] = useState<{ from: number; to: number } | null>(null)
  const c = p.comps[path[path.length - 1].compId], len = compLength(c), empty = !c.tracks.some(t => t.kind !== 'audio' && t.clips.length), segs = E.segs(), [tw, th] = E.thumbSize(p, 132), cell = Math.max(56, Math.min(104, 60 * p.width / p.height)) + 6, cur = segs.findIndex(s => f >= s.start && f < s.end), press = useRef(0)
  useEffect(() => { const el = box.current!, ro = new ResizeObserver(() => setWin(w => ({ ...w, w: el.clientWidth }))); ro.observe(el); return () => ro.disconnect() }, [])
  useEffect(() => { const el = box.current!; if (cur < 0) return; const x = cur * cell; if (x < el.scrollLeft || x + cell > el.scrollLeft + el.clientWidth - 70) el.scrollTo({ left: Math.max(0, x - el.clientWidth / 2 + cell / 2), behavior: playing ? 'auto' : 'smooth' }) }, [cur, cell])
  const i0 = Math.max(0, Math.floor(win.x / cell) - 2), i1 = Math.min(segs.length, Math.ceil((win.x + win.w) / cell) + 2)
  return (
    <div className="strip" ref={box} onScroll={e => setWin({ x: e.currentTarget.scrollLeft, w: e.currentTarget.clientWidth })} onWheel={e => { if (!e.deltaX) box.current!.scrollLeft += e.deltaY }} aria-label="Frames">
      <div className="cells" style={{ width: segs.length * cell + 76 }}>
        {segs.slice(i0, i1).map((s, k) => { const i = i0 + k; return (
          <button type="button" key={s.start} className={`cell ${i === cur ? 'on' : ''} ${drag?.to === i ? 'into' : ''}`} style={{ left: i * cell, width: cell - 6 }} aria-label={`Frame ${s.start + 1}`} aria-current={i === cur} draggable={!empty}
            onDragStart={e => { e.dataTransfer.setData('text/frame', String(i)); setDrag({ from: i, to: -1 }) }} onDragEnd={() => setDrag(null)} onDragOver={e => { if (drag) { e.preventDefault(); if (drag.to !== i) setDrag({ ...drag, to: i }) } }}
            onDrop={e => { e.preventDefault(); if (drag && drag.from !== i) { const a = segs[drag.from]; E.moveFrames(a.start, a.end, i > drag.from ? s.end : s.start) } setDrag(null) }}
            onMouseDown={e => e.currentTarget !== document.activeElement && e.stopPropagation()} onClick={e => { E.goTo(s.start); e.currentTarget.blur() }} onContextMenu={e => { e.preventDefault(); E.goTo(s.start); set({ menu: { x: e.clientX, y: e.clientY, items: frameMenu() } }) }}
            onTouchStart={e => { const t = e.touches[0]; press.current = window.setTimeout(() => { E.goTo(s.start); set({ menu: { x: t.clientX, y: t.clientY, items: frameMenu() } }) }, 550) }} onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}>
            <FrameThumb frame={s.start} w={tw} h={th} tick={playing ? 0 : tick} comp={c} /><em>{s.start + 1}</em>{s.end - s.start > 1 && <i>×{s.end - s.start}</i>}
          </button>) })}
        <button type="button" className="cell add" id="add-frame" style={{ left: segs.length * cell }} aria-label="Add frame at the end" title="Add frame" onMouseDown={e => e.preventDefault()} onClick={() => { E.goTo(len - 1); E.addFrame() }}><Plus size={20} /></button>
      </div>
    </div>
  )
}
export function FrameThumb({ frame, w, h, tick, comp }: { frame: number; w: number; h: number; tick: number; comp: any }) {
  const ref = useRef<HTMLCanvasElement>(null), p = useStore(s => s.project)!
  useEffect(() => {
    if (E.liveEdit.surface) return
    let live = true
    const put = (b: ImageBitmap) => { const c = ref.current; if (!live || !c) return; const g = c.getContext('2d')!; g.clearRect(0, 0, w, h); g.drawImage(b, 0, 0) }
    const hit = E.frames.peek(E.frames.key(p, comp, frame, w, h))
    if (hit) put(hit); else void E.frames.get(p, comp, frame, w, h).then(put).catch(() => {})
    return () => { live = false }
  }, [comp, frame, tick, w, h, p.background])
  return <canvas ref={ref} width={w} height={h} className={p.background.transparent ? 'checker' : ''} />
}
export const addMedia = () => void pickFiles(MEDIA).then(f => E.importFiles(f))
function FrameTools() {
  return <span className="set frame-tools"><Btn icon={Plus} label="Add frame" cmd="addFrame" tip="up" onClick={() => E.addFrame()} /><Btn icon={Copy} label="Duplicate frame" cmd="duplicate" size={16} tip="up" onClick={() => E.duplicateFrames()} /><Btn icon={Trash2} label="Delete frame" size={16} tip="up" onClick={() => { set({ selClips: [] }); E.deleteFrames() }} /><Btn icon={ChevronLeft} label="Shorter hold" cmd="holdLess" size={16} tip="up" onClick={() => E.hold(-1)} /><Btn icon={ChevronRight} label="Longer hold" cmd="holdMore" size={16} tip="up" onClick={() => E.hold(1)} /></span>
}
function ClassicBar() {
  return <footer className="classic"><div className="bar"><FrameTools /><Transport /><span className="set"><Btn icon={ImagePlus} label="Import image, video or sound" tip="up" onClick={addMedia} /><Btn icon={PanelBottomOpen} label="Open full timeline" cmd="workspace" tip="up" onClick={() => E.setWorkspace('studio')} /></span></div><Strip /></footer>
}

/* ---------- Studio ---------- */
function Heads({ y }: { y: number }) {
  const p = useStore(s => s.project), act = useStore(s => s.active), path = useStore(s => s.path), sel = useStore(s => s.selTracks)
  void p; void act; void path
  const c = E.comp(), a = E.activeTrack()
  return <div className="heads"><div style={{ transform: `translateY(${-y}px)` }}>{rows().map(t => { const i = c.tracks.indexOf(t), snd = t.clips.some(k => k.kind === 'audio' || k.kind === 'video' || k.kind === 'group'); return (
    <div key={t.id} className={`head ${t.id === a?.id ? 'on' : ''} ${sel.includes(t.id) && sel.length > 1 ? 'sel' : ''} ${t.collapsed ? 'small' : ''}`} style={{ height: rowHeight(t) }} draggable data-track={t.name}
      onDragStart={e => e.dataTransfer.setData('text/layer', t.id)} onDragOver={e => { if (!e.dataTransfer.types.includes('text/layer')) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.dataset.drop = e.clientY < r.top + r.height / 2 ? 'up' : 'down' }} onDragLeave={e => delete e.currentTarget.dataset.drop}
      onDrop={e => { const id = e.dataTransfer.getData('text/layer'), up = e.currentTarget.dataset.drop === 'up'; delete e.currentTarget.dataset.drop; if (id) E.moveTrack(id, t.kind === 'audio' ? (up ? i : i + 1) : up ? i + 1 : i) }}
      onClick={e => E.setActive(t.id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'one')} onContextMenu={e => { e.preventDefault(); if (!sel.includes(t.id)) E.setActive(t.id); set({ menu: { x: e.clientX, y: e.clientY, items: layerMenu(t) } }) }}>
      <button type="button" className="mini" aria-label={t.collapsed ? `Expand ${t.name}` : `Collapse ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { collapsed: !t.collapsed }, 'Collapse track') }}><ChevronRight size={13} className={t.collapsed ? '' : 'open'} /></button>
      <i className="dot" style={{ background: TINT[t.kind === 'draw' ? 'cel' : t.kind][1] }} /><span>{t.name}</span>
      {snd && <button type="button" className={`mini ${t.muted ? 'lit' : 'faint'}`} aria-label={t.muted ? `Unmute ${t.name}` : `Mute ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { muted: !t.muted }, t.muted ? 'Unmute' : 'Mute') }}>{t.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}</button>}
      {t.kind !== 'audio' && <button type="button" className={`mini ${t.visible ? 'faint' : 'lit'}`} aria-label={t.visible ? `Hide ${t.name}` : `Show ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { visible: !t.visible }, t.visible ? 'Hide layer' : 'Show layer') }}>{t.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>}
      <button type="button" className={`mini ${t.locked ? 'lit' : 'faint'}`} aria-label={t.locked ? `Unlock ${t.name}` : `Lock ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { locked: !t.locked }, t.locked ? 'Unlock layer' : 'Lock layer') }}>{t.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
    </div>) })}</div></div>
}
function Timeline() {
  const l = usePrefs(s => s.layout), sync = usePrefs(s => s.syncLayers), snap = usePrefs(s => s.snapping), host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), [y, setY] = useState(0), [add, setAdd] = useState(false), view = useRef<TimelineView | null>(null), p = useStore(s => s.project)!, path = useStore(s => s.path), none = !p.comps[path[path.length - 1].compId].tracks.some(t => t.clips.length)
  useEffect(() => { setSkin(false); const t = new TimelineView(host.current!, cv.current!); t.onScroll = setY; view.current = t; setTimeline(t); return () => { t.destroy(); setTimeline(null) } }, [])
  const act = (f: () => void) => () => { setAdd(false); f() }
  return (
    <footer className="studio" style={{ height: l.timeline }}>
      <Grip axis="y" value={l.timeline} min={150} max={Math.max(220, innerHeight - 260)} onChange={v => setLayout({ timeline: v })} />
      <div className="bar"><FrameTools /><span className="set"><Btn icon={Scissors} label="Split at playhead" cmd="split" size={16} tip="up" onClick={() => E.splitAt()} /><Btn icon={Group} label="Group" cmd="group" size={16} tip="up" onClick={E.groupSelection} /><Btn icon={Link2} label="Edit all layers together" size={16} on={sync} tip="up" onClick={() => setPrefs({ syncLayers: !sync })} /><Btn icon={Magnet} label="Snapping" size={16} on={snap} tip="up" onClick={() => setPrefs({ snapping: !snap })} /></span>
        <Transport />
        <span className="set"><Btn icon={ZoomOut} label="Show more time" size={16} tip="up" onClick={() => view.current?.zoom(l.ppf / 1.3)} /><Btn icon={ZoomIn} label="Show less time" size={16} tip="up" onClick={() => view.current?.zoom(l.ppf * 1.3)} /><Btn icon={Expand} label="Fit whole animation" size={16} tip="up" onClick={() => view.current?.fit()} /><Btn icon={PictureInPicture2} label="Preview window" cmd="preview" size={16} on={l.preview.open} tip="up" onClick={() => setLayout({ preview: { ...l.preview, open: !l.preview.open } })} /></span></div>
      <div className="tl"><div className="tl-left" style={{ width: l.heads }}><div className="tl-corner" style={{ height: skin.ruler }}><button type="button" className="add-track" id="add-track" aria-expanded={add} onClick={() => setAdd(!add)}><Plus size={14} /> Add</button>
        {add && <><div className="veil" onClick={() => setAdd(false)} /><div className="menu up"><button type="button" onClick={act(() => E.addTrack())}><Pencil size={15} />Drawing layer</button><button type="button" onClick={act(addMedia)}><Film size={15} />Image or video</button><button type="button" onClick={act(() => void pickFiles('audio/*,.mp3,.wav,.m4a,.aac').then(f => E.importFiles(f)))}><FileAudio size={15} />Sound</button><button type="button" onClick={act(() => openDialog({ type: 'record' }))}><Mic size={15} />Record voice</button><button type="button" onClick={act(() => openDialog({ type: 'voice' }))}><MessageSquareText size={15} />Voice Maker</button><button type="button" onClick={act(() => { const c = stage!.docAtCenter(); void E.addText(c.x, c.y) })}><Type size={15} />Text</button></div></>}</div><Heads y={y} /></div>
        <div className="tl-canvas" ref={host} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) { const r = host.current!.getBoundingClientRect(); E.goTo(Math.max(0, Math.floor((e.clientX - r.left + view.current!.sx) / l.ppf))); void E.importFiles([...e.dataTransfer.files]) } }}><canvas ref={cv} id="timeline" aria-label="Timeline" />{none && <p className="empty-note">Draw on the canvas to make your first frame, or press Add to bring in images, video or sound.</p>}</div></div>
    </footer>
  )
}
export function Grip({ axis, value, min, max, onChange, sign = -1 }: { axis: 'x' | 'y'; value: number; min: number; max: number; onChange: (v: number) => void; sign?: number }) {
  return <div className={`grip-${axis}`} role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-label="Resize panel" tabIndex={0} onKeyDown={e => { const d = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? -16 : 0; if (d) { e.stopPropagation(); onChange(Math.min(max, Math.max(min, value - sign * d))) } }}
    onPointerDown={e => { const s = axis === 'x' ? e.clientX : e.clientY, el = e.currentTarget; el.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => onChange(Math.min(max, Math.max(min, value + sign * ((axis === 'x' ? q.clientX : q.clientY) - s)))); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up) }} />
}
/** Plays the whole animation on its own clock while you keep working somewhere else in it. */
function Preview() {
  const l = usePrefs(s => s.layout.preview), p = useStore(s => s.project)!, tick = useStore(s => s.tick), root = p.comps[p.rootId], len = compLength(root), cv = useRef<HTMLCanvasElement>(null), [f, setF] = useState(0), [on, setOn] = useState(false), [loop, setLoop] = useState(true), pl = useRef<Player | null>(null), at = Math.min(f, len - 1), W = Math.min(900, Math.round(l.w * Math.min(2, devicePixelRatio || 1))), H = Math.max(1, Math.round(W * p.height / p.width))
  const show = (b: ImageBitmap) => { const g = cv.current?.getContext('2d'); if (g) { g.clearRect(0, 0, W, H); g.drawImage(b, 0, 0) } }
  useEffect(() => { pl.current = new Player(E.frames, E.media); return () => pl.current?.stop(true) }, [])
  useEffect(() => { if (on) return; let live = true; const t = setTimeout(() => void E.frames.get(p, root, at, W, H).then(b => live && show(b)).catch(() => {}), 120); return () => { live = false; clearTimeout(t) } }, [root, p.comps, tick, at, W, H, on])
  const toggle = () => { if (on) { pl.current!.stop(); setOn(false); return } E.pause(); setOn(true); void pl.current!.play(get().project!, root, { from: at, loop, rate: 1, width: W, height: H, show: (b, n) => { if (b) show(b); setF(n) }, onStop: () => setOn(false) }) }
  const move = (e: React.PointerEvent, size: boolean) => { const el = e.currentTarget as HTMLElement, x = e.clientX, y = e.clientY; if ((e.target as HTMLElement).closest('button')) return; el.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => setLayout({ preview: size ? { ...l, w: Math.max(200, Math.min(innerWidth - 40, l.w + q.clientX - x)) } : { ...l, x: Math.max(0, Math.min(innerWidth - 120, l.x + q.clientX - x)), y: Math.max(0, Math.min(innerHeight - 80, l.y + q.clientY - y)) } }), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up) }
  return <aside className="preview" style={{ left: Math.min(l.x, innerWidth - 120), top: Math.min(l.y, innerHeight - 100), width: l.w }} aria-label="Preview window">
    <header onPointerDown={e => move(e, false)}><b>Preview</b><Btn icon={X} label="Close preview" size={15} onClick={() => setLayout({ preview: { ...l, open: false } })} /></header><canvas ref={cv} width={W} height={H} className={p.background.transparent ? 'checker' : ''} />
    <div className="pbar"><Btn icon={on ? Pause : Play} label={on ? 'Pause preview' : 'Play preview'} size={16} tip="up" onClick={toggle} /><input type="range" aria-label="Preview position" min={0} max={len - 1} value={at} onChange={e => { pl.current?.stop(true); setOn(false); setF(+e.target.value) }} /><Btn icon={Repeat} label="Loop preview" on={loop} size={15} tip="up" onClick={() => { setLoop(!loop); if (on) { pl.current?.stop(true); setOn(false) } }} /><small>{at + 1}/{len}</small></div>
    <i className="corner" onPointerDown={e => move(e, true)} /></aside>
}
export function Editor() {
  const w = usePrefs(s => s.workspace), l = usePrefs(s => s.layout), full = useStore(s => s.fullscreen), lib = useStore(s => s.library), board = useStore(s => s.board), drawer = useStore(s => s.drawer)
  return (
    <div className={`editor ${w} ${full ? 'full' : ''} ${l.swap ? 'swap' : ''} drawer-${drawer}`}>
      {!full && <TopBar />}
      <main className="mid">{!full && <ToolRail />}{!full && lib && <Library />}<StageView />{!full && l.sideOpen && <aside className="dock" style={{ width: l.side }}><Grip axis="x" value={l.side} min={236} max={460} sign={l.swap ? 1 : -1} onChange={v => setLayout({ side: v })} /><Dock /></aside>}{drawer === 'side' && <div className="drawer-veil" onClick={() => set({ drawer: 'none' })} />}</main>
      {!full && (w === 'classic' ? <ClassicBar /> : <Timeline />)}
      {l.preview.open && !full && <Preview />}{board && <RefBoard />}
    </div>
  )
}
