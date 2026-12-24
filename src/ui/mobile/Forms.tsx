import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { BookMarked, Camera, ChevronLeft, Images, Link2, Link2Off, PaintBucket, Share2, X } from 'lucide-react'
import * as DB from '../../engine/storage'
import * as E from '../../state/editor'
import { newProject, compLength } from '../../engine/doc'
import { ctx2d, makeCanvas } from '../../engine/surface'
import { openDialog, set, toast, useStore } from '../../state/store'
import { prefs } from '../../state/prefs'
import { TEMPLATES, newFromTemplate } from '../../state/templates'
import { Cancelled, ExportOptions, Format, Report, estimate, plan, runExport, runs } from '../../export/exporter'
import { pickFiles, saveFile } from '../../platform'
import { uid } from '../../engine/types'
import { ExportDialog, PRESETS, RATES, newFolder, ratio } from '../Dialogs'
import { Bitmap, Slider, useObjectUrl } from '../kit'
import { Choice, Options, Sheet, Switch } from './parts'
import { PAPERS, drawPaper } from './papers'
import { refreshHome } from '../Home'

const close = () => openDialog(null)
function Screen({ children, foot, onClose, title, back }: { children: ReactNode; foot?: ReactNode; onClose: () => void; title: string; back?: boolean }) {
  return <div className="m-screen" role="dialog" aria-modal="true" aria-label={title}><header><button type="button" className="mb" aria-label={back ? 'Back' : 'Close'} onClick={onClose}>{back ? <ChevronLeft size={26} /> : <X size={26} />}</button>{back && <h2>{title}</h2>}</header><div className="m-form">{children}</div>{foot && <footer>{foot}</footer>}</div>
}
type Bg = { kind: 'color'; color: string } | { kind: 'clear' } | { kind: 'paper'; id: string } | { kind: 'image'; blob: Blob } | { kind: 'keep' }
const sizeName = (w: number, h: number) => PRESETS.find(p => p[1] === w && p[2] === h)?.[0] ?? `${w} × ${h}`
const COLORS = ['#ffffff', '#f7f4ec', '#d9dcdf', '#7f868e', '#24272c', '#000000', '#f0604d', '#f2a24b', '#f4d35e', '#7bb661', '#2f8f83', '#7cc4e8', '#3f7fbf', '#2b3f77', '#7a4fa3', '#e08fb1']

function SizeScreen({ w, h, onDone }: { w: number; h: number; onDone: (w: number, h: number) => void }) {
  const [a, setA] = useState(String(w)), [b, setB] = useState(String(h)), [link, setLink] = useState(false), k = useRef(w / h), n = (s: string) => Math.round(+s) || 0, bad = [n(a), n(b)].some(v => v < 16 || v > 8192)
  const type = (s: string, wide: boolean) => { const v = s.replace(/\D/g, '').slice(0, 4); (wide ? setA : setB)(v); if (link && +v) (wide ? setB : setA)(String(Math.max(1, Math.round(wide ? +v / k.current : +v * k.current)))) }
  return <Screen back title="Canvas size" onClose={() => (bad ? toast('Use sizes between 16 and 8192 pixels.') : onDone(n(a), n(b)))}>
    <div className="m-size"><label><span>Width</span><b><input aria-label="Width" inputMode="numeric" value={a} onFocus={e => e.target.select()} onChange={e => type(e.target.value, true)} />px</b></label><button type="button" className={`mb ${link ? 'hot' : ''}`} aria-label="Keep proportions" aria-pressed={link} onClick={() => { k.current = n(a) / Math.max(1, n(b)); setLink(!link) }}>{link ? <Link2 size={22} /> : <Link2Off size={22} />}</button><label><span>Height</span><b><input aria-label="Height" inputMode="numeric" value={b} onFocus={e => e.target.select()} onChange={e => type(e.target.value, false)} />px</b></label></div>
    <Options value={`${n(a)}x${n(b)}`} list={PRESETS.map(p => ({ id: `${p[1]}x${p[2]}`, label: p[0], note: `${p[1]} × ${p[2]}, ${ratio(p[1], p[2])}` }))} onPick={v => { const [x, y] = v.split('x').map(Number); setA(String(x)); setB(String(y)); onDone(x, y) }} />
  </Screen>
}
/** New project, and the settings of an open one. */
export function ProjectForm({ edit }: { edit?: boolean }) {
  const cur = useStore(s => s.project), p = edit ? cur : null
  const [name, setName] = useState(p?.name ?? ''), [w, setW] = useState(p?.width ?? 1280), [h, setH] = useState(p?.height ?? 720), [fps, setFps] = useState(p?.fps ?? 12), [bg, setBg] = useState<Bg>(p ? { kind: 'keep' } : { kind: 'paper', id: 'cartridge' }), [sub, setSub] = useState<'' | 'size' | 'fps' | 'color' | 'paper' | 'start'>(''), [tpl, setTpl] = useState(''), [busy, setBusy] = useState(false), t = TEMPLATES.find(x => x.id === tpl)
  const url = useObjectUrl(bg.kind === 'image' ? bg.blob : null), k = Math.min(1, 560 / Math.max(w, h)), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k)), shut = () => setSub(''), dirty = !p || name.trim() !== p.name || w !== p.width || h !== p.height || fps !== p.fps || bg.kind !== 'keep'
  const photo = (camera: boolean) => void (async () => { let f: File | undefined; if (camera) f = await shoot(); else [f] = await pickFiles('image/*', false); if (!f) return; try { (await createImageBitmap(f)).close(); setBg({ kind: 'image', blob: f }) } catch { toast('That picture could not be read.', 'error') } })()
  const picture = async (): Promise<Blob | null> => bg.kind === 'image' ? bg.blob : bg.kind === 'paper' ? drawPaper(bg.id, w, h).convertToBlob({ type: 'image/png' }) : null
  const go = async () => {
    const n = name.trim()
    if (busy || !n || !dirty) return
    setBusy(true)
    const base = bg.kind === 'color' ? bg.color : bg.kind === 'paper' ? PAPERS.find(x => x.id === bg.id)!.base : '#ffffff'
    try {
      if (p) {
        if (n !== p.name) E.setProject({ name: n }, 'Rename project')
        if (w !== p.width || h !== p.height) E.resizeCanvas(w, h, true)
        if (fps !== p.fps) E.setFps(fps)
        if (bg.kind !== 'keep') { E.setProject({ background: { color: base, transparent: bg.kind === 'clear', visible: true } }, 'Change background'); await E.setBackdrop(await picture()) }
        close(); setTimeout(() => void import('../stage').then(m => m.stage?.fit()))
      } else {
        if (tpl) await newFromTemplate(tpl, { name: n, width: w, height: h }, newFolder.id)
        else await E.createProject(newProject({ name: n, width: w, height: h, fps, background: { color: base, transparent: bg.kind === 'clear' } }), newFolder.id)
        const pic = await picture()
        if (pic) { await E.setBackdrop(pic); E.history.reset(); set({ undoLabel: null }); await E.save() }
        if (!prefs().toured) set({ tour: 1 })
      }
    } catch (e) { console.error(e); toast(p ? 'The changes could not be saved.' : 'The project could not be created. This device may be out of storage.', 'error'); setBusy(false) }
  }
  if (sub === 'size') return <SizeScreen w={w} h={h} onDone={(a, b) => { setW(a); setH(b); shut() }} />
  return <><Screen title={p ? 'Project settings' : 'New project'} onClose={close} foot={<button type="button" className="m-big" disabled={!name.trim() || !dirty || busy} onClick={() => void go()}>{p ? 'Save changes' : 'Create project'}</button>}>
    <div className="m-cols"><div><label className="m-name"><span className="m-lab">Project name</span><input aria-label="Name" placeholder="Name your animation" maxLength={80} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></label>
      <span className="m-lab">Background</span>
      <div className="m-bg"><div className={bg.kind === 'clear' ? 'checker' : ''} style={{ aspectRatio: `${w}/${h}`, background: bg.kind === 'color' ? bg.color : bg.kind === 'keep' && !p?.background.transparent ? p?.background.color : undefined }}>
        {bg.kind === 'paper' ? <Bitmap w={pw} h={ph} deps={[bg.id, pw, ph]} draw={g => g.drawImage(drawPaper(bg.id, pw, ph), 0, 0)} /> : bg.kind === 'image' && url ? <img src={url} alt="" /> : bg.kind === 'keep' ? <Backdrop /> : null}</div>
        <span className="m-bgbar"><button type="button" aria-label="Papers" onClick={() => setSub('paper')}><BookMarked size={23} strokeWidth={1.6} /></button><button type="button" aria-label="Color" onClick={() => setSub('color')}><PaintBucket size={23} strokeWidth={1.6} /></button><button type="button" aria-label="Picture from this phone" onClick={() => photo(false)}><Images size={23} strokeWidth={1.6} /></button><button type="button" aria-label="Take a photo" onClick={() => photo(true)}><Camera size={23} strokeWidth={1.6} /></button></span></div></div>
      <div><span className="m-lab">Format</span><Choice label="Canvas size" value={sizeName(w, h)} onClick={() => setSub('size')} /><Choice label="Frames per second" value={`${t?.fps ?? fps} fps`} disabled={!!t} onClick={() => setSub('fps')} />{!p && <Choice label="Start from" value={t?.name ?? 'Blank page'} onClick={() => setSub('start')} />}{p && <Choice label="Earlier versions" value="Open" onClick={() => openDialog({ type: 'versions' })} />}</div></div>
  </Screen>
    {sub === 'fps' && <Sheet title="Frames per second" onClose={shut}><p className="hint">Higher is smoother but needs more drawings. 12 is a good start.</p><div className="m-chips">{RATES.map(f => <button type="button" key={f} className={f === fps ? 'on' : ''} onClick={() => { setFps(f); shut() }}>{f}</button>)}</div></Sheet>}
    {sub === 'start' && <Sheet title="Start from" onClose={shut}><Options value={tpl} list={[{ id: '', label: 'Blank page' }, ...TEMPLATES.map(x => ({ id: x.id, label: x.name, note: x.note }))]} onPick={v => { setTpl(v); if (!name.trim() && v) setName(TEMPLATES.find(x => x.id === v)!.name); shut() }} /></Sheet>}
    {sub === 'color' && <Sheet title="Background color" onClose={shut}><div className="m-colors"><button type="button" className="checker" aria-label="Transparent" onClick={() => { setBg({ kind: 'clear' }); shut() }} />{COLORS.map(c => <button type="button" key={c} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => { setBg({ kind: 'color', color: c }); shut() }} />)}<label aria-label="Any color"><input type="color" value={bg.kind === 'color' ? bg.color : '#ffffff'} onChange={e => setBg({ kind: 'color', color: e.target.value })} /></label></div></Sheet>}
    {sub === 'paper' && <Sheet title="Papers" tall onClose={shut}><div className="m-papers">{PAPERS.map(x => <button type="button" key={x.id} className={bg.kind === 'paper' && bg.id === x.id ? 'on' : ''} onClick={() => { setBg({ kind: 'paper', id: x.id }); shut() }}><Bitmap w={320} h={200} deps={[]} draw={g => g.drawImage(drawPaper(x.id, 640, 400), 0, 0, 320, 200)} /><span>{x.label}</span></button>)}</div></Sheet>}</>
}
const shoot = () => new Promise<File | undefined>(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment'); i.style.display = 'none'; document.body.append(i); i.onchange = () => { ok(i.files?.[0]); i.remove() }; (i as any).oncancel = () => { ok(undefined); i.remove() }; i.click() })
function Backdrop() { const t = E.backdrop(), b = t && E.media.get(t.clips[0].mediaId!)?.bitmap; return b ? <Bitmap w={560} h={Math.max(1, Math.round(560 * b.height / b.width))} deps={[b]} draw={(g, w, h) => g.drawImage(b, 0, 0, w, h)} /> : null }

const FORMATS: { id: Format; label: string; note: string }[] = [{ id: 'mp4', label: 'MP4', note: 'Video with sound, plays everywhere' }, { id: 'gif', label: 'GIF', note: 'Short loops without sound' }, { id: 'png', label: 'PNG sequence', note: 'One picture per frame, in a zip' }, { id: 'sprite', label: 'Sprite sheet', note: 'All frames in one image, for games' }, { id: 'webm', label: 'WebM', note: 'Video that can be transparent' }]
/** The last step: turn the animation into a file, keep it under Movies and share it. */
export function MovieForm() {
  const p = useStore(s => s.project)!, comp = p.comps[p.rootId], len = compLength(comp), range = useStore(s => s.range), [all, setAll] = useState(false)
  const sound = useMemo(() => Object.values(p.comps).some(c => c.tracks.some(t => t.clips.some(k => k.kind === 'audio' || (k.kind === 'video' && p.media[k.mediaId!]?.hasAudio)))), [p])
  const [o, setO] = useState<ExportOptions>({ format: 'mp4', name: p.name, width: p.width, height: p.height, fps: p.fps, from: 0, to: len, quality: 0.75, effort: 'balanced', audio: sound, transparent: false, loop: true, colors: 256, columns: Math.min(8, Math.ceil(Math.sqrt(runs(p, comp, plan(p, { from: 0, to: len, fps: p.fps })).length))), padding: 0, order: 'rows', unique: true })
  const [sub, setSub] = useState<'' | 'size' | 'format' | 'quality'>(''), [job, setJob] = useState<Report | null>(null), [size, setSize] = useState(0), abort = useRef<AbortController | null>(null), [done, setDone] = useState<{ blob: Blob; name: string } | null>(null), url = useObjectUrl(done?.blob), up = (x: Partial<ExportOptions>) => setO(s => ({ ...s, ...x })), shut = () => setSub(''), k = +(o.width / p.width).toFixed(3), frames = plan(p, o), secs = frames.length / o.fps, picture = o.format === 'gif' || o.format === 'png' || o.format === 'sprite', video = !picture, key = JSON.stringify(o)
  useEffect(() => { let live = true; const t = setTimeout(() => void estimate(p, comp, o).then(n => live && setSize(n)).catch(() => {}), 400); return () => { live = false; clearTimeout(t) } }, [key])
  const scaled = (f: number) => ({ width: Math.max(2, Math.round(p.width * f)), height: Math.max(2, Math.round(p.height * f)) }), format = (f: Format) => { up({ format: f, ...scaled(f === 'gif' ? Math.min(1, 640 / Math.max(p.width, p.height)) : f === 'sprite' ? Math.min(1, 256 / Math.max(p.width, p.height)) : 1), fps: f === 'gif' ? Math.min(50, p.fps) : p.fps, quality: f === 'sprite' ? 1 : 0.75, transparent: f === 'mp4' ? false : p.background.transparent }); shut() }
  const go = async () => {
    abort.current = new AbortController(); setJob({ done: 0, total: 1, label: 'Preparing' })
    try {
      const r = await runExport(p, comp, o, setJob, abort.current.signal)
      if (o.format === 'mp4' || o.format === 'gif' || o.format === 'webm') {
        const [w, h] = E.thumbSize(p, 420), b = await E.frames.get(p, comp, Math.floor((o.from + o.to) / 2), w, h), c = makeCanvas(w, h); ctx2d(c).drawImage(b, 0, 0)
        await DB.putMovie({ id: uid('mv'), name: o.name, format: o.format, blob: r.blob, thumb: await c.convertToBlob({ type: 'image/webp', quality: 0.8 }), seconds: secs, fps: o.fps, width: o.width, height: o.height, created: Date.now() }).then(refreshHome, () => toast('The movie was made but could not be kept under Movies. This device may be low on storage.', 'error'))
      }
      setDone(r)
    } catch (e) { if (!(e instanceof Cancelled)) { console.error(e); toast(e instanceof Error && /sheet would be/.test(e.message) ? e.message : 'The movie could not be finished. Try a smaller size, or a different format.', 'error') } } finally { setJob(null) }
  }
  if (all) return <ExportDialog />
  if (done) return <Screen title="Movie ready" onClose={close} foot={<button type="button" className="m-big" onClick={() => void saveFile(done.blob, done.name).catch(() => toast('Sharing did not work. Try again.', 'error'))}><Share2 size={19} /> Save or share</button>}><h1 className="m-ready">Your movie is ready</h1><p className="hint">{done.name}{video || o.format === 'gif' ? '. It is also kept under Movies on the home screen.' : ''}</p><div className="m-watch">{url && (video ? <video src={url} controls playsInline loop /> : o.format === 'gif' ? <img src={url} alt="Your animation" /> : null)}</div></Screen>
  return <><Screen title="Make movie" onClose={() => { abort.current?.abort(); close() }} foot={<>{job ? <><div className="m-prog"><div className="progress"><i style={{ width: `${job.done / job.total * 100}%` }} /></div><span aria-live="polite">{job.label}, {Math.round(job.done / job.total * 100)}%</span></div><button type="button" className="m-big ghost" onClick={() => abort.current?.abort()}>Cancel</button></> : <button type="button" className="m-big" disabled={!o.name.trim()} onClick={() => void go()}>Make movie</button>}<div className="m-stats"><span>{o.fps} fps</span><span>{secs < 10 ? +secs.toFixed(1) : Math.round(secs)} seconds</span><span>{frames.length} {frames.length === 1 ? 'frame' : 'frames'}</span><span>{size ? (size > 1e6 ? `${(size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1e3))} KB`) : '...'}</span></div></>}>
    <div className={`m-cols ${job ? 'busy' : ''}`}><div><label className="m-name"><span className="m-lab">Movie name</span><input aria-label="Movie name" value={o.name} maxLength={80} onChange={e => up({ name: e.target.value })} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></label></div>
      <div><span className="m-lab">Details</span><Choice label="Output size" value={k === 1 ? sizeName(o.width, o.height) : `${o.width} × ${o.height}`} onClick={() => setSub('size')} /><Choice label="Format" value={FORMATS.find(f => f.id === o.format)!.label} onClick={() => setSub('format')} />{o.format !== 'png' && o.format !== 'gif' && <Choice label="Quality" value={`${Math.round(o.quality * 100)}%`} onClick={() => setSub('quality')} />}
        <div className="choice flat"><span className={o.format === 'mp4' ? 'off' : ''}>Transparent background</span><Switch label="Transparent background" disabled={o.format === 'mp4'} value={o.transparent} onChange={transparent => up({ transparent })} /></div>
        {video && <div className="choice flat"><span className={sound ? '' : 'off'}>Sound</span><Switch label="Sound" disabled={!sound} value={o.audio && sound} onChange={audio => up({ audio })} /></div>}{o.format === 'gif' && <div className="choice flat"><span>Loop forever</span><Switch label="Loop forever" value={o.loop} onChange={loop => up({ loop })} /></div>}
        {range && <div className="choice flat"><span>Only the marked range</span><Switch label="Only the marked range" value={o.to !== len || o.from !== 0} onChange={v => up(v ? { from: range[0], to: Math.min(len, range[1]) } : { from: 0, to: len })} /></div>}
        <Choice label="All settings" value="Open" onClick={() => setAll(true)} /></div></div></Screen>
    {sub === 'size' && <Sheet title="Output size" onClose={shut}><Options value={k} list={[2, 1.5, 1, 0.5, 0.25].map(f => ({ id: f, label: f === 1 ? 'Same as project' : f > 1 ? (f === 2 ? 'Double' : 'One and a half') : f === 0.5 ? 'Half' : 'Quarter', note: `${scaled(f).width} × ${scaled(f).height}` }))} onPick={f => { up(scaled(f)); shut() }} /></Sheet>}
    {sub === 'format' && <Sheet title="Format" tall onClose={shut}><Options value={o.format} list={FORMATS} onPick={format} /></Sheet>}{sub === 'quality' && <Sheet title="Quality" onClose={shut}><Slider label="Quality" value={o.quality} scale={100} unit="%" min={0.1} onChange={v => up({ quality: v })} /><p className="hint">Higher looks better and makes a larger file.</p></Sheet>}</>
}
