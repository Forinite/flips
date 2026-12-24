import { useEffect, useMemo, useRef, useState } from 'react'
import { Mic, Pause, Play, Square, Search } from 'lucide-react'
import * as DB from '../engine/storage'
import * as E from '../state/editor'
import { compLength, newProject } from '../engine/doc'
import { Dialog, State, openDialog, set, toast, useStore } from '../state/store'
import { defaultLayout, prefs, setPrefs, usePrefs } from '../state/prefs'
import { COMMANDS, chord, keysOf, pretty } from '../state/shortcuts'
import { Cancelled, ExportOptions, Format, Report, estimate, plan, runExport, runs, sheetSize } from '../export/exporter'
import { canSpeak, platformName, saveFile, speak, voices } from '../platform'
import { TEMPLATES, newFromTemplate } from '../state/templates'
import { audioCtx } from '../engine/media'
import { Player } from '../engine/player'
import { Button, Check, Field, Modal, Num, Pick, Seg, Slider } from './kit'
import { useMobile } from './mobile/useMobile'
import { MovieForm, ProjectForm } from './mobile/Forms'
import { Cutout } from './Cutout'
import { timecode } from './Editor'

const close = () => openDialog(null)
export const PRESETS: [string, number, number][] = [['Full HD', 1920, 1080], ['HD', 1280, 720], ['Vertical', 1080, 1920], ['Square', 1080, 1080], ['Large square', 2048, 2048], ['Sprite 512', 512, 512], ['Sprite 256', 256, 256]]
export const RATES = [6, 8, 10, 12, 15, 24, 25, 30, 60]
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
export const ratio = (w: number, h: number) => { const g = gcd(w, h) || 1, a = w / g, b = h / g; return a > 40 || b > 40 ? `${(w / h).toFixed(2)}:1` : `${a}:${b}` }

export const newFolder: { id: string | null } = { id: null }
function NewProject() {
  const [name, setName] = useState('Untitled animation'), [w, setW] = useState(1920), [h, setH] = useState(1080), [fps, setFps] = useState(12), [bg, setBg] = useState('#ffffff'), [clear, setClear] = useState(false), [lock, setLock] = useState(false), [tpl, setTpl] = useState(''), [busy, setBusy] = useState(false), r = w / h
  const size = (nw: number, nh: number) => { setW(nw); setH(nh) }, bad = w < 16 || h < 16 || w > 8192 || h > 8192, t = TEMPLATES.find(x => x.id === tpl)
  const go = async () => { if (bad || busy) return; setBusy(true); try { if (tpl) await newFromTemplate(tpl, { name: name.trim() || 'Untitled animation', width: w, height: h }, newFolder.id); else await E.createProject(newProject({ name: name.trim() || 'Untitled animation', width: w, height: h, fps, background: { color: bg, transparent: clear } }), newFolder.id); if (!prefs().toured) set({ tour: 1 }) } catch (e) { console.error(e); toast('The project could not be created. This device may be out of storage.', 'error'); setBusy(false) } }
  const k = 150 / Math.max(w, h)
  return <Modal title="New project" wide onClose={close} foot={<><span className="sum">{w} × {h} px, {ratio(w, h)}, {t?.fps ?? fps} fps</span><Button onClick={close}>Cancel</Button><Button primary disabled={bad || busy} onClick={() => void go()}>Create project</Button></>}>
    <form className="two" onSubmit={e => { e.preventDefault(); void go() }}><div>
      <Field label="Name"><input value={name} maxLength={80} onChange={e => setName(e.target.value)} onFocus={e => e.target.select()} data-autofocus /></Field>
      <div className="presets" role="listbox" aria-label="Canvas presets">{PRESETS.map(([n, a, b]) => <button type="button" role="option" aria-selected={a === w && b === h} className={a === w && b === h ? 'on' : ''} key={n} onClick={() => size(a, b)}><i style={{ width: a / Math.max(a, b) * 26, height: b / Math.max(a, b) * 26 }} /><span>{n}<small>{a} × {b}</small></span></button>)}</div>
      <div className="row"><span>Width and height</span><span><Num label="Width" value={w} min={1} max={8192} onChange={n => { const v = Math.round(n); size(v, lock ? Math.max(1, Math.round(v / r)) : h) }} width={74} /> × <Num label="Height" value={h} min={1} max={8192} onChange={n => { const v = Math.round(n); size(lock ? Math.max(1, Math.round(v * r)) : w, v) }} width={74} /></span></div>
      <Check label="Keep aspect ratio" value={lock} onChange={setLock} />{bad && <p className="warn">Use sizes between 16 and 8192 pixels.</p>}
      {w !== h && <Seg label="Orientation" value={w > h ? 'land' : 'port'} options={[{ id: 'land', label: 'Landscape' }, { id: 'port', label: 'Portrait' }]} onChange={v => (v === 'land') !== (w > h) && size(h, w)} />}
    </div><div>
      <div className="canvas-prev"><div className={clear ? 'checker' : ''} style={{ width: w * k, height: h * k, background: clear ? undefined : bg }}><span>{ratio(w, h)}</span></div></div>
      <Field label="Frames per second"><div className="chips">{RATES.map(f => <button type="button" key={f} disabled={!!t} className={(t?.fps ?? fps) === f ? 'on' : ''} onClick={() => setFps(f)}>{f}</button>)}</div></Field>
      <div className="row"><span>Background</span><input type="color" aria-label="Background color" value={bg} disabled={clear || !!t} onChange={e => setBg(e.target.value)} /></div><Check label="Transparent background" value={clear} disabled={!!t} onChange={setClear} />
      <Pick label="Start from" value={tpl} options={[{ id: '', label: 'A blank page' }, ...TEMPLATES.map(x => ({ id: x.id, label: x.name }))]} onChange={setTpl} />{t && <p className="hint">{t.note}</p>}
    </div><button type="submit" hidden /></form></Modal>
}

function ProjectSettings() {
  const p = useStore(s => s.project)!, [name, setName] = useState(p.name), [desc, setDesc] = useState(p.description), [w, setW] = useState(p.width), [h, setH] = useState(p.height), [fps, setFps] = useState(p.fps), [scale, setScale] = useState(true), sized = w !== p.width || h !== p.height
  const go = () => { if (name.trim() !== p.name || desc !== p.description) E.setProject({ name: name.trim() || p.name, description: desc }, 'Rename project'); if (sized) E.resizeCanvas(w, h, scale); if (fps !== p.fps) E.setFps(fps); close(); if (sized) setTimeout(() => void import('./stage').then(m => m.stage?.fit())) }
  return <Modal title="Project settings" onClose={close} foot={<><Button onClick={() => openDialog({ type: 'versions' })}>Earlier versions</Button><span className="sp" /><Button onClick={close}>Cancel</Button><Button primary onClick={go}>Apply</Button></>}>
    <Field label="Name"><input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></Field><Field label="Description"><textarea rows={2} value={desc} onChange={e => setDesc(e.target.value)} /></Field>
    <div className="row"><span>Canvas</span><span><Num label="Width" value={w} min={16} max={8192} onChange={n => setW(Math.round(n))} width={74} /> × <Num label="Height" value={h} min={16} max={8192} onChange={n => setH(Math.round(n))} width={74} /></span></div>{sized && <Seg label="Resize method" value={scale ? 's' : 'c'} options={[{ id: 's', label: 'Scale artwork' }, { id: 'c', label: 'Keep artwork size' }]} onChange={v => setScale(v === 's')} />}
    <Field label="Frames per second"><div className="chips">{RATES.map(f => <button type="button" key={f} className={fps === f ? 'on' : ''} onClick={() => setFps(f)}>{f}</button>)}</div></Field>{fps !== p.fps && <p className="hint">Drawings keep their frame numbers. Sound and video keep their real length.</p>}
    <Check label="Crisp pixels" hint="Turns off smoothing for pixel art" value={p.pixelArt} onChange={v => E.setProject({ pixelArt: v }, 'Change smoothing')} />
  </Modal>
}
function Versions() {
  const p = useStore(s => s.project)!, [list, setList] = useState<DB.Snapshot[] | null>(null)
  useEffect(() => { void DB.listSnapshots(p.id).then(setList) }, [p.id])
  return <Modal title="Earlier versions" onClose={close}><p className="hint">A version is kept each time you save, and now and then while you work. Restoring one keeps your current version in this list.</p>{list?.length === 0 && <p className="empty">No versions yet. Press Save to keep one.</p>}<ul className="list">{list?.map(s => <li key={s.id}><span><b>{new Date(s.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</b><small>{s.label}, {compLength(s.doc.comps[s.doc.rootId])} frames</small></span><Button onClick={() => void E.restoreVersion(s)}>Restore</Button></li>)}</ul></Modal>
}
function SettingsDialog() {
  const p = usePrefs(), [used, setUsed] = useState('')
  useEffect(() => { void navigator.storage?.estimate?.().then(e => setUsed(`${((e.usage ?? 0) / 1e6).toFixed(0)} MB used on this device`)) }, [])
  return <Modal title="Settings" onClose={close}><h4>Saving</h4><Pick label="Autosave" value={p.autosave} options={[{ id: 0, label: 'Off' }, { id: 10, label: '10 seconds after a change' }, { id: 20, label: '20 seconds after a change' }, { id: 60, label: '1 minute after a change' }]} onChange={v => setPrefs({ autosave: v })} />{used && <p className="hint">{used}. Projects stay on this device; export a project file to back one up or move it.</p>}
    <h4>Drawing</h4><Check label="Pen draws, fingers move the canvas" hint="Stops your palm from leaving marks" value={p.penOnly} onChange={v => setPrefs({ penOnly: v })} /><Check label="Snapping" value={p.snapping} onChange={v => setPrefs({ snapping: v })} /><Check label="Play sound while scrubbing" value={p.scrubAudio} onChange={v => setPrefs({ scrubAudio: v })} />
    <h4>Interface</h4><Pick label="Text and control size" value={p.uiScale} options={[{ id: 0.9, label: 'Small' }, { id: 1, label: 'Normal' }, { id: 1.15, label: 'Large' }, { id: 1.3, label: 'Extra large' }]} onChange={v => setPrefs({ uiScale: v })} /><Check label="Tools on the right, properties on the left" value={p.layout.swap} onChange={v => setPrefs({ layout: { ...p.layout, swap: v } })} /><Check label="Show properties panel" value={p.layout.sideOpen} onChange={v => setPrefs({ layout: { ...p.layout, sideOpen: v } })} />
    <div className="grid2"><Button onClick={() => { setPrefs({ layout: defaultLayout }); toast('Default layout restored') }}>Restore default layout</Button><Button onClick={() => openDialog({ type: 'shortcuts' })}>Keyboard shortcuts</Button></div></Modal>
}
function Shortcuts() {
  const p = usePrefs(s => s.shortcuts), [q, setQ] = useState(''), [rec, setRec] = useState<string | null>(null), editor = useStore(s => s.screen === 'editor'), list = COMMANDS.filter(c => c.label.toLowerCase().includes(q.toLowerCase())), groups = [...new Set(list.map(c => c.group))]
  useEffect(() => { if (!rec) return; const f = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; if (e.key === 'Escape') { setRec(null); return } const k = chord(e), other = COMMANDS.find(c => c.id !== rec && keysOf(c.id) === k); setPrefs(s => ({ shortcuts: { ...s.shortcuts, [rec]: k, ...(other ? { [other.id]: '' } : {}) } })); if (other) toast(`${pretty(k)} was taken from "${other.label}"`); setRec(null) }; window.addEventListener('keydown', f, true); return () => window.removeEventListener('keydown', f, true) }, [rec])
  return <Modal title="Help and shortcuts" wide onClose={close} foot={<><Button onClick={() => setPrefs({ shortcuts: {} })}>Reset all shortcuts</Button>{editor && <Button onClick={() => { close(); set({ tour: 1 }) }}>Show the introduction</Button>}<span className="sp" /><Button primary onClick={close}>Done</Button></>}>
    <label className="search"><Search size={15} /><input aria-label="Search shortcuts" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></label><p className="hint">Click a shortcut to change it. On a touch screen: two fingers move and zoom, a two-finger tap undoes, a three-finger tap redoes, and holding a frame opens its menu.</p>
    <div className="keys">{groups.map(g => <section key={g}><h4>{g}</h4>{list.filter(c => c.group === g).map(c => <div key={c.id}><span>{c.label}</span><button type="button" className={`${rec === c.id ? 'rec' : ''} ${p[c.id] !== undefined ? 'own' : ''}`} onClick={() => setRec(c.id)}>{rec === c.id ? 'Press keys' : pretty(keysOf(c.id)) || 'None'}</button></div>)}</section>)}</div></Modal>
}
function Confirm({ d }: { d: Extract<Dialog, { type: 'confirm' }> }) { return <Modal title={d.title} onClose={close} foot={<><Button onClick={close} auto>Cancel</Button><Button primary={!d.danger} danger={d.danger} onClick={() => { close(); d.run() }}>{d.ok}</Button></>}><p>{d.body}</p></Modal> }
function Prompt({ d }: { d: Extract<Dialog, { type: 'prompt' }> }) { const [v, setV] = useState(d.value), go = () => { close(); d.run(v) }; return <Modal title={d.title} onClose={close} foot={<><Button onClick={close}>Cancel</Button><Button primary onClick={go}>{d.ok}</Button></>}><form onSubmit={e => { e.preventDefault(); go() }}><Field label={d.label}><input value={v} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} data-autofocus /></Field></form></Modal> }
function Info({ id }: { id: string }) {
  const [c, setC] = useState<DB.ProjectCard | null>(null), [desc, setDesc] = useState('')
  useEffect(() => { void DB.listCards().then(l => { const x = l.find(q => q.id === id) ?? null; setC(x); setDesc(x?.description ?? '') }) }, [id])
  if (!c) return null
  const day = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  return <Modal title={c.name} onClose={close} foot={<><Button onClick={close}>Close</Button><Button primary onClick={() => void (async () => { const s = await DB.loadProject(id); if (s) { const d = await DB.db(); await d.put('docs', { ...s, doc: { ...s.doc, description: desc } }); await DB.putCard({ ...c, description: desc }) } close(); window.dispatchEvent(new Event('projects')) })()}>Save description</Button></>}><dl className="facts"><dt>Canvas</dt><dd>{c.width} × {c.height} ({ratio(c.width, c.height)})</dd><dt>Frame rate</dt><dd>{c.fps} fps</dd><dt>Length</dt><dd>{c.frames} frames, {(c.frames / c.fps).toFixed(1)} s</dd><dt>Created</dt><dd>{day(c.created)}</dd><dt>Changed</dt><dd>{day(c.modified)}</dd></dl><Field label="Description"><textarea rows={3} value={desc} onChange={e => setDesc(e.target.value)} /></Field></Modal>
}

/* ---------- export ---------- */
const bytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
export function ExportDialog() {
  const p = useStore(s => s.project)!, path = useStore(s => s.path), range = useStore(s => s.range), inGroup = path.length > 1, [whole, setWhole] = useState(!range), comp = p.comps[p.rootId], len = compLength(comp), hasSound = useMemo(() => Object.values(p.comps).some(c => c.tracks.some(t => t.clips.some(k => k.kind === 'audio' || (k.kind === 'video' && p.media[k.mediaId!]?.hasAudio)))), [p])
  const [o, setO] = useState<ExportOptions>(() => ({ format: 'mp4', name: p.name, width: p.width, height: p.height, fps: p.fps, from: 0, to: len, quality: 0.75, effort: 'balanced', audio: hasSound, transparent: p.background.transparent, loop: true, colors: 256, columns: Math.min(8, Math.ceil(Math.sqrt(runs(p, comp, plan(p, { from: 0, to: len, fps: p.fps })).length))), padding: 0, order: 'rows', unique: true }))
  const up = (x: Partial<ExportOptions>) => setO(s => ({ ...s, ...x })), k = o.width / p.width, eff = { ...o, from: whole ? 0 : o.from, to: whole ? len : o.to }, frames = plan(p, eff), [size, setSize] = useState<number | null>(null), [job, setJob] = useState<Report | null>(null), abort = useRef<AbortController | null>(null), [done, setDone] = useState<{ name: string; blob: Blob } | null>(null)
  useEffect(() => { if (!whole && range && !inGroup) up({ from: range[0], to: Math.min(len, range[1]) }) }, [])
  const key = JSON.stringify(eff)
  useEffect(() => { if (job) return; let live = true; const t = setTimeout(() => void estimate(p, comp, eff).then(n => live && setSize(n)).catch(() => live && setSize(null)), 350); return () => { live = false; clearTimeout(t) } }, [key, p])
  const setFormat = (f: Format) => { const small = f === 'gif' ? Math.min(1, 640 / Math.max(p.width, p.height)) : f === 'sprite' ? Math.min(1, 256 / Math.max(p.width, p.height)) : 1; up({ format: f, width: Math.round(p.width * small), height: Math.round(p.height * small), fps: f === 'gif' && p.fps > 50 ? 25 : p.fps, quality: f === 'sprite' ? 1 : 0.75, transparent: p.background.transparent }); setDone(null) }
  const go = async () => { abort.current = new AbortController(); setDone(null); setJob({ done: 0, total: 1, label: 'Preparing' }); try { const r = await runExport(p, comp, eff, setJob, abort.current.signal); setDone(r); if (await saveFile(r.blob, r.name)) toast(`${r.name} is ready`) } catch (e) { if (!(e instanceof Cancelled)) { console.error(e); toast(e instanceof Error && /sheet would be/.test(e.message) ? e.message : 'The export did not finish. Try a smaller size, or a different format.', 'error') } } finally { setJob(null) } }
  const sheet = o.format === 'sprite' ? sheetSize(o.unique ? runs(p, comp, frames).length : frames.length, o.width, o.height, o) : null, video = o.format === 'mp4' || o.format === 'webm'
  return <Modal title="Export" wide className="export" onClose={() => { if (job) abort.current?.abort(); close() }} foot={job ? <><div className="progress"><i style={{ width: `${job.done / job.total * 100}%` }} /></div><span className="sum" aria-live="polite">{job.label}, {Math.round(job.done / job.total * 100)}%</span><Button onClick={() => abort.current?.abort()}>Cancel export</Button></> : <><span className="sum">{done ? `${done.name}, ${bytes(done.blob.size)}` : size ? `About ${bytes(size)}` : 'Estimating size'}</span><Button onClick={close}>Close</Button>{done && <Button onClick={() => void saveFile(done.blob, done.name)}>Save again</Button>}<Button primary onClick={() => void go()}>Export {o.format === 'png' ? 'PNG sequence' : o.format === 'sprite' ? 'sprite sheet' : o.format.toUpperCase()}</Button></>}>
    <div className={`two ${job ? 'busy' : ''}`}><div>
      <Seg label="Format" value={o.format} options={[{ id: 'mp4', label: 'MP4' }, { id: 'gif', label: 'GIF' }, { id: 'png', label: 'PNG frames' }, { id: 'sprite', label: 'Sprite sheet' }, { id: 'webm', label: 'WebM' }]} onChange={setFormat} />
      <Field label="File name"><input value={o.name} onChange={e => up({ name: e.target.value })} /></Field>
      {o.format !== 'sprite' ? <><Pick label="Resolution" value={[0.25, 0.5, 1, 2].includes(+k.toFixed(3)) ? +k.toFixed(3) : -1} options={[{ id: 2, label: `Double (${p.width * 2} × ${p.height * 2})` }, { id: 1, label: `Full (${p.width} × ${p.height})` }, { id: 0.5, label: `Half (${Math.round(p.width / 2)} × ${Math.round(p.height / 2)})` }, { id: 0.25, label: `Quarter (${Math.round(p.width / 4)} × ${Math.round(p.height / 4)})` }, { id: -1, label: 'Custom' }]} onChange={v => v > 0 && up({ width: Math.round(p.width * v), height: Math.round(p.height * v) })} />
        <div className="row"><span>Width and height</span><span><Num label="Width" value={o.width} min={2} max={7680} onChange={n => up({ width: Math.round(n), height: Math.max(2, Math.round(n * p.height / p.width)) })} width={70} /> × <Num label="Height" value={o.height} min={2} max={7680} onChange={n => up({ height: Math.round(n), width: Math.max(2, Math.round(n * p.width / p.height)) })} width={70} /></span></div>
        <Pick label="Frame rate" value={o.fps} options={[...new Set([p.fps, ...RATES])].filter(f => o.format !== 'gif' || f <= 50).sort((a, b) => a - b).map(f => ({ id: f, label: f === p.fps ? `${f} fps (same as project)` : `${f} fps` }))} onChange={v => up({ fps: v })} /></> : null}
      {video && <><Slider label="Quality" value={o.quality} scale={100} unit="%" min={0.1} onChange={v => up({ quality: v })} /><Pick label="Compression" value={o.effort} options={[{ id: 'fast', label: 'Fast, larger file' }, { id: 'balanced', label: 'Balanced' }, { id: 'small', label: 'Smaller file, slower' }]} onChange={v => up({ effort: v })} /><Check label="Include sound" value={o.audio && hasSound} disabled={!hasSound} hint={hasSound ? undefined : 'This animation has no sound'} onChange={v => up({ audio: v })} /></>}
      {o.format === 'gif' && <><Check label="Loop forever" value={o.loop} onChange={v => up({ loop: v })} /><Pick label="Colors" value={o.colors} options={[256, 128, 64, 32, 16].map(n => ({ id: n, label: `${n} colors` }))} onChange={v => up({ colors: v })} /></>}
      {o.format === 'sprite' && <><div className="row"><span>Cell size</span><span><Num label="Cell width" value={o.width} min={1} max={4096} onChange={n => up({ width: Math.round(n) })} width={64} /> × <Num label="Cell height" value={o.height} min={1} max={4096} onChange={n => up({ height: Math.round(n) })} width={64} /></span></div><div className="row"><span>Columns</span><Num label="Columns" value={o.columns} min={1} max={200} onChange={n => up({ columns: Math.round(n) })} /></div><div className="row"><span>Padding</span><Num label="Padding" unit="px" value={o.padding} min={0} max={200} onChange={n => up({ padding: Math.round(n) })} /></div><Pick label="Order" value={o.order} options={[{ id: 'rows', label: 'Left to right' }, { id: 'columns', label: 'Top to bottom' }]} onChange={v => up({ order: v })} /><Check label="Skip repeated frames" hint="Timing is kept in the JSON file" value={o.unique} onChange={v => up({ unique: v })} /><Slider label="Quality" value={o.quality} scale={100} unit="%" min={0.1} onChange={v => up({ quality: v })} /><p className="hint">{o.quality >= 0.99 ? 'Saved as PNG without loss.' : 'Below 99% the sheet is saved as WebP.'}</p></>}
      {o.format !== 'mp4' && <Check label="Transparent background" value={o.transparent} onChange={v => up({ transparent: v })} />}
      <Check label="Whole animation" value={whole} onChange={setWhole} />{!whole && <div className="row"><span>Frames</span><span><Num label="First frame" value={eff.from + 1} min={1} max={eff.to} onChange={n => up({ from: Math.round(n) - 1 })} width={60} /> to <Num label="Last frame" value={eff.to} min={eff.from + 1} max={len} onChange={n => up({ to: Math.round(n) })} width={60} /></span></div>}
    </div><div><ExportPreview eff={eff} /><dl className="facts"><dt>Duration</dt><dd>{(frames.length / o.fps).toFixed(2)} s</dd><dt>Frames</dt><dd>{frames.length} at {o.fps} fps</dd><dt>Size</dt><dd>{sheet ? `${sheet.W} × ${sheet.H} (${sheet.cols} × ${sheet.rows} cells)` : `${o.width} × ${o.height}`}</dd></dl>{inGroup && <p className="hint">Exports always contain the main animation, not only the open group.</p>}</div></div></Modal>
}
function ExportPreview({ eff }: { eff: ExportOptions }) {
  const p = useStore(s => s.project)!, comp = p.comps[p.rootId], cv = useRef<HTMLCanvasElement>(null), pl = useRef<Player | null>(null), [on, setOn] = useState(false), [f, setF] = useState(eff.from), [w, h] = E.thumbSize(p, 420), view = useMemo(() => ({ ...p, background: { ...p.background, transparent: eff.transparent && eff.format !== 'mp4' } }), [p, eff.transparent, eff.format]), at = Math.min(Math.max(f, eff.from), eff.to - 1)
  const show = (b: ImageBitmap | null) => { const g = cv.current?.getContext('2d'); if (g && b) { g.clearRect(0, 0, w, h); g.drawImage(b, 0, 0) } }
  useEffect(() => { pl.current = new Player(E.frames, E.media); return () => pl.current?.stop(true) }, [])
  useEffect(() => { pl.current?.stop(true); setOn(false) }, [eff.from, eff.to, view])
  useEffect(() => { if (!on) void E.frames.get(view, comp, at, w, h).then(show).catch(() => {}) }, [at, on, view])
  return <div className="xprev"><canvas ref={cv} width={w} height={h} className="checker" /><div className="pbar"><button type="button" className="play" aria-label={on ? 'Pause preview' : 'Play preview'} onClick={() => { if (on) { pl.current!.stop(); return } setOn(true); void pl.current!.play(view, comp, { from: at, loop: true, rate: 1, range: [eff.from, eff.to], width: w, height: h, show: (b, n) => { show(b); setF(n) }, onStop: () => setOn(false) }) }}>{on ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button><input type="range" aria-label="Preview position" min={eff.from} max={eff.to - 1} value={at} onChange={e => { pl.current?.stop(true); setOn(false); setF(+e.target.value) }} /><small>{timecode(at, p.fps)}</small></div></div>
}

/* ---------- voice ---------- */
function Recorder() {
  const [state, setState] = useState<'idle' | 'rec' | 'done'>('idle'), [secs, setSecs] = useState(0), [blob, setBlob] = useState<Blob | null>(null), [err, setErr] = useState(''), [along, setAlong] = useState(true), rec = useRef<MediaRecorder | null>(null), at = useRef(0), meter = useRef<HTMLElement>(null), url = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob])
  const start = async () => {
    setErr('')
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !along, noiseSuppression: true, autoGainControl: true } }), chunks: Blob[] = [], r = new MediaRecorder(st), an = audioCtx().createAnalyser(), src = audioCtx().createMediaStreamSource(st), buf = new Float32Array(512), t0 = performance.now()
      void audioCtx().resume(); src.connect(an); an.fftSize = 512
      let raf = 0
      const tick = () => { an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); if (meter.current) meter.current.style.width = `${Math.min(100, m * 140)}%`; setSecs((performance.now() - t0) / 1000); raf = requestAnimationFrame(tick) }
      tick(); at.current = E.comp() ? useStore.getState().frame : 0
      r.ondataavailable = e => e.data.size && chunks.push(e.data); r.onstop = () => { cancelAnimationFrame(raf); src.disconnect(); st.getTracks().forEach(t => t.stop()); E.pause(); setBlob(new Blob(chunks, { type: r.mimeType })); setState('done') }
      r.start(250); rec.current = r; setState('rec'); if (along) { const l = prefs().loop; setPrefs({ loop: false }); E.play(at.current); setPrefs({ loop: l }) }
    } catch (e) { setErr(e instanceof DOMException && e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for FlipBClip in your device settings, then try again.' : 'No microphone was found.') }
  }
  useEffect(() => () => { if (rec.current?.state === 'recording') { rec.current.onstop = null; rec.current.stop(); rec.current.stream.getTracks().forEach(t => t.stop()); E.pause() } }, [])
  return <Modal title="Record voice" onClose={close} foot={state === 'done' ? <><Button onClick={() => { setBlob(null); setState('idle'); setSecs(0) }}>Record again</Button><Button primary onClick={() => void E.addAudio(blob!, `Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, at.current).then(close).catch(e => setErr(e.message))}>Add to timeline</Button></> : <Button onClick={close}>Cancel</Button>}>
    <div className="recorder"><b>{Math.floor(secs / 60)}:{String(Math.floor(secs % 60)).padStart(2, '0')}</b><div className="meter"><i ref={meter} /></div>{state === 'idle' && <><button type="button" className="rec" onClick={() => void start()}><Mic size={22} /> Start recording</button><Check label="Play the animation while recording" value={along} onChange={setAlong} /><p className="hint">The recording is placed at the playhead.</p></>}{state === 'rec' && <button type="button" className="rec live" onClick={() => rec.current?.stop()}><Square size={18} fill="currentColor" /> Stop</button>}{state === 'done' && <audio controls src={url} />}{err && <p className="warn">{err}</p>}</div></Modal>
}
function VoiceMaker() {
  const ok = canSpeak(), [text, setText] = useState(''), [list, setList] = useState<{ id: string; name: string }[] | null>(null), [voice, setVoice] = useState(''), [rate, setRate] = useState(1), [pitch, setPitch] = useState(1), [busy, setBusy] = useState(false), [take, setTake] = useState<Blob | null>(null), [err, setErr] = useState(''), url = useMemo(() => (take ? URL.createObjectURL(take) : ''), [take])
  useEffect(() => { if (ok) void voices().then(v => { setList(v); setVoice(v[0]?.id ?? '') }).catch(() => setList([])) }, [])
  const make = async () => { setBusy(true); setErr(''); try { setTake(await speak(text, voice, rate, pitch)) } catch { setErr(platformName === 'desktop' ? 'This computer has no speech voices installed. On Linux, install espeak-ng.' : 'The voice could not be created. Check that a text-to-speech engine is installed.') } finally { setBusy(false) } }
  if (!ok) return <Modal title="Voice Maker" onClose={close} foot={<Button primary onClick={() => openDialog({ type: 'record' })}>Record voice instead</Button>}><p>Voice Maker uses the voices built into your device. It works in the desktop and Android apps, but not in this version. You can record a voice or import a sound file instead.</p></Modal>
  return <Modal title="Voice Maker" onClose={close} foot={<><Button onClick={close}>Cancel</Button><Button disabled={!text.trim() || busy} onClick={() => void make()}>{busy ? 'Creating' : take ? 'Create again' : 'Create voice'}</Button><Button primary disabled={!take} onClick={() => void E.addAudio(take!, text.trim().slice(0, 32)).then(close).catch(e => setErr(e.message))}>Add to timeline</Button></>}><Field label="Dialogue"><textarea rows={4} value={text} maxLength={2000} onChange={e => { setText(e.target.value); setTake(null) }} placeholder="What should they say?" /></Field>{list && list.length > 0 && <Pick label="Voice" value={voice} options={list.map(v => ({ id: v.id, label: v.name }))} onChange={v => { setVoice(v); setTake(null) }} />}<Slider label="Speed" value={rate} min={0.5} max={2} scale={100} unit="%" onChange={v => { setRate(v); setTake(null) }} /><Slider label="Pitch" value={pitch} min={0.5} max={2} scale={100} unit="%" onChange={v => { setPitch(v); setTake(null) }} />{take && <audio controls src={url} />}{err && <p className="warn">{err}</p>}</Modal>
}
export function Dialogs() {
  const d = useStore((s: State) => s.dialog)
  const mobile = useMobile()
  if (mobile && d?.type === 'new') return <ProjectForm />
  if (mobile && d?.type === 'project') return <ProjectForm edit />
  if (mobile && d?.type === 'export') return <MovieForm />
  switch (d?.type) {
    case 'new': return <NewProject />
    case 'project': return <ProjectSettings />
    case 'versions': return <Versions />
    case 'settings': return <SettingsDialog />
    case 'shortcuts': return <Shortcuts />
    case 'export': return <ExportDialog />
    case 'confirm': return <Confirm d={d} />
    case 'prompt': return <Prompt d={d} />
    case 'info': return <Info id={d.id} />
    case 'record': return <Recorder />
    case 'voice': return <VoiceMaker />
    case 'cutout': return <Cutout mediaId={d.mediaId} />
    default: return null
  }
}
