import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, CopyPlus, Ellipsis, Eraser, Eye, EyeOff, Group, ImagePlus, Lock, Pause, PictureInPicture2, Play, Plus, Scissors, SquareDashed, SquareX, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import * as E from '../../state/editor'
import { set, useStore } from '../../state/store'
import { prefs, setLayout, usePrefs } from '../../state/prefs'
import { findClip } from '../../engine/doc'
import { TINT, TimelineView, rowHeight, rows, setSkin, setTimeline, skin } from '../timelineView'
import { timecode } from '../Editor'
import { clipMenu, deleteSelection, emptyMenu, layerMenu } from '../menus'
import { Act, useLongPress } from './parts'
import { CopyPaste, MobileTop, Undo, importMedia, openSheet, setPhone } from './MobileEditor'

function Head({ id }: { id: string }) {
  useStore(s => s.project)
  const act = useStore(s => s.active), sel = useStore(s => s.selTracks), multi = useStore(s => s.multi), t = E.comp().tracks.find(x => x.id === id), press = useLongPress((x, y) => { E.setActive(id); if (t) set({ menu: { x, y, items: layerMenu(t) } }) })
  void act
  if (!t) return null
  const on = E.activeTrack()?.id === id, picked = sel.includes(id), snd = t.kind === 'audio'
  return <div className={`m-head ${on ? 'on' : ''} ${t.visible ? '' : 'hid'}`} style={{ height: rowHeight(t) }} data-track={t.name}>
    {multi && <button type="button" className={`m-tick ${picked ? 'on' : ''}`} aria-label={`Select ${t.name}`} aria-pressed={picked} onClick={() => set(s => ({ selTracks: picked ? s.selTracks.filter(x => x !== id) : [...s.selTracks.filter(x => s.multi && x !== id), id], focus: 'track' }))}>{picked && <Check size={15} strokeWidth={3} />}</button>}
    <button type="button" className="m-card-l" {...press} onClick={() => (on && !multi ? openSheet('layers') : E.setActive(id))}><i style={{ background: TINT[t.kind === 'draw' ? 'cel' : t.kind][1] }} /><span>{t.name}</span>{t.locked && <Lock size={11} />}{!multi && !t.visible && <EyeOff size={12} />}{!multi && t.muted && <VolumeX size={12} />}</button>
    {multi && <button type="button" className="m-eye" aria-label={snd ? (t.muted ? `Unmute ${t.name}` : `Mute ${t.name}`) : t.visible ? `Hide ${t.name}` : `Show ${t.name}`} onClick={() => (snd ? E.setTrack(id, { muted: !t.muted }, 'Mute') : E.setTrack(id, { visible: !t.visible }, 'Change visibility'))}>{snd ? (t.muted ? <VolumeX size={17} /> : <Volume2 size={17} />) : t.visible ? <Eye size={17} /> : <EyeOff size={17} />}</button>}
  </div>
}
/** Small live picture of the current frame that floats over the timeline and plays with it. */
function Mini() {
  const p = useStore(s => s.project)!, f = useStore(s => s.frame), tick = useStore(s => s.tick), on = useStore(s => s.playing), path = useStore(s => s.path), ph = usePrefs(s => s.layout.phone), cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLElement>(null), [d, setD] = useState([0, 0]), from = useRef<{ x: number; y: number } | null>(null), [w, h] = E.thumbSize(p, 420), c = p.comps[path[path.length - 1].compId], k = Math.min(178 / w, 150 / h)
  const show = (b: ImageBitmap | null) => { const g = cv.current?.getContext('2d'); if (g && b) { g.clearRect(0, 0, w, h); g.drawImage(b, 0, 0, w, h) } }
  useEffect(() => { E.playSink.show = show; E.playSink.size = () => [w, h]; return () => { E.playSink.show = null } }, [w, h])
  useEffect(() => { if (on) return; let live = true; void E.frames.get(p, c, f, w, h).then(b => live && show(b)).catch(() => {}); return () => { live = false } }, [c, p, f, tick, on, w, h])
  const drop = (e: React.PointerEvent) => { if (!from.current) return; const r = box.current!.parentElement!.getBoundingClientRect(), q = box.current!.getBoundingClientRect(); from.current = null; setD([0, 0]); setPhone({ miniX: Math.max(0, Math.min(1, (q.left - r.left) / Math.max(1, r.width - q.width))), miniY: Math.max(0, Math.min(1, (q.top - r.top) / Math.max(1, r.height - q.height))) }); void e }
  const at = { left: `calc(8px + ${ph.miniX} * (100% - 16px))`, top: `calc(8px + ${ph.miniY} * (100% - 16px))`, transform: `translate(calc(-${ph.miniX * 100}% + ${d[0]}px), calc(-${ph.miniY * 100}% + ${d[1]}px))` }
  if (!ph.mini) return <button type="button" className="m-mini-off" aria-label="Show preview" onClick={() => setPhone({ mini: true })}><PictureInPicture2 size={20} /></button>
  return <aside className="m-mini" ref={box} aria-label="Preview" style={{ ...at, width: Math.max(150, w * k) }} onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) return; from.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={e => from.current && setD([e.clientX - from.current.x, e.clientY - from.current.y])} onPointerUp={drop} onPointerCancel={drop}>
    <canvas ref={cv} width={w} height={h} className={p.background.transparent ? 'checker' : ''} style={{ aspectRatio: `${w}/${h}`, maxHeight: 150 }} /><button type="button" id="m-play" aria-label={on ? 'Pause' : 'Play'} onClick={E.togglePlay}>{on ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button><button type="button" aria-label="Hide preview" onClick={() => { E.pause(); setPhone({ mini: false }) }}><X size={20} /></button><time>{timecode(f, p.fps)}</time></aside>
}
export function MobileStudio({ land }: { land: boolean }) {
  const host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), [y, setY] = useState(0), p = useStore(s => s.project)!, path = useStore(s => s.path), clips = useStore(s => s.selClips), tracks = useStore(s => s.selTracks), multi = useStore(s => s.multi), focus = useStore(s => s.focus)
  useState(() => setSkin(true)) // before the first paint: the layer cards take their height from it
  useEffect(() => { setSkin(true); if (prefs().layout.ppf === 22) setLayout({ ppf: 58 }); const t = new TimelineView(host.current!, cv.current!); t.onScroll = setY; setTimeline(t); return () => { t.destroy(); setTimeline(null); setSkin(false); set({ multi: false }) } }, [])
  const byTrack = multi && focus === 'track' && !clips.length && tracks.length > 0, n = byTrack ? tracks.length : clips.length, one = clips.length === 1 ? findClip(E.comp(), clips[0])?.clip : null
  const stop = () => { set({ multi: false, selClips: [], selTracks: [], focus: 'none' }); E.repaint() }
  const del = () => { if (byTrack) { E.removeTracks(tracks); set({ multi: false }) } else deleteSelection() }
  return <>
    {multi ? <header className="m-top m-picked"><span><b>{n}</b> selected</span><button type="button" aria-label="Stop selecting" onClick={stop}><X size={18} /></button></header> : <MobileTop studio />}
    {path.length > 1 && <nav className="m-crumbs" aria-label="Where you are">{path.map((c, i) => <span key={c.compId + i}>{i > 0 && <ChevronRight size={14} />}<button type="button" disabled={i === path.length - 1} onClick={() => E.closeTo(i)}>{p.comps[c.compId]?.name}</button></span>)}</nav>}
    <main className="m-tl"><div className={`m-heads ${multi ? 'wide' : ''}`}><div style={{ height: skin.ruler }}><button type="button" className="m-add" aria-label="Add a layer, image or sound" id="m-add" onClick={() => openSheet('track')}><Plus size={19} /></button></div><div className="m-heads-in" onWheel={e => setY(y + e.deltaY)}><div style={{ transform: `translateY(${-y}px)` }}>{rows().map(t => <Head key={t.id} id={t.id} />)}</div></div></div>
      <div className="m-tl-canvas" ref={host}><canvas ref={cv} id="timeline" aria-label="Timeline" /></div><Mini /></main>
    <footer className={`m-acts split ${land ? 'land' : ''}`}><span><Undo /></span><span className="mid-acts"><Act icon={ImagePlus} label="Image/Video" onClick={importMedia} /><Act icon={multi ? SquareX : SquareDashed} label={multi ? 'Deselect' : 'Select'} on={multi} onClick={() => (multi ? stop() : set({ multi: true }))} /><Act icon={Eraser} label="Clear" disabled={multi || (!!one && one.kind !== 'cel')} onClick={() => void E.clearFrame()} /><Act icon={Trash2} label="Delete" onClick={del} /><Act icon={CopyPlus} label="Duplicate" onClick={() => (byTrack ? E.duplicateTracks(tracks) : E.duplicateFrames())} /><Act icon={Scissors} label="Split" onClick={() => E.splitAt()} /><Act icon={Group} label="Group" onClick={() => { E.groupSelection(); set({ multi: false }) }} /><Act icon={Ellipsis} label="More" onClick={() => { if (one && one.kind !== 'cel') openSheet('clip'); else set({ menu: { x: 0, y: innerHeight, items: one ? clipMenu(one) : emptyMenu() } }) }} /></span><span><CopyPaste /></span></footer>
  </>
}
