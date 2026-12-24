import { ReactNode, useEffect, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Blend, ChevronDown, Circle, Contrast, Copy, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Folder, GripVertical, Image as ImageI, LassoSelect, Lock, LockOpen, Merge, Minus, MoreHorizontal, Pencil, Plus, RotateCcw, Save, Scissors, Sparkles, Square, SquareDashed, SquareMinus, SquarePlus, SquaresIntersect, Trash2, Type, Video, Volume2, VolumeX, Wand2, Workflow } from 'lucide-react'
import { BLENDS, Clip, Effects, Track, Transform, identity, uid } from '../engine/types'
import { BRUSHES, Brush } from '../engine/brushes'
import { Stroke } from '../engine/stroke'
import { Surface } from '../engine/surface'
import { FONTS } from '../engine/text'
import { compLength, findClip, shownClip } from '../engine/doc'
import { invertSelection, selectRect } from '../engine/selection'
import * as E from '../state/editor'
import { get, openDialog, set, useStore } from '../state/store'
import { SectionId, allBrushes, brushById, editBrush, setLayout, setPrefs, usePrefs } from '../state/prefs'
import { saveBrushAsset, saveClipAsset } from '../state/assets'
import { sized } from '../state/shortcuts'
import { Bitmap, Btn, Button, Check, Num, Pick, Seg, Slider } from './kit'
import { ColorPicker } from './ColorPicker'
import { layerMenu } from './menus'
import { stage } from './stage'

/* ---------- brush ---------- */
const samples = new Map<string, OffscreenCanvas>()
export function sample(b: Brush): OffscreenCanvas {
  const key = JSON.stringify({ ...b, size: 0 })
  let c = samples.get(key)
  if (!c) {
    const size = b.pixel ? 4 : Math.min(b.group === 'effect' ? 16 : 22, Math.max(6, b.size * 0.5)), s = new Stroke({ brush: { ...b, size, stabilize: 0, dark: false }, color: '#e8eaed', mode: 'paint', target: new Surface({ x: 0, y: 0, w: 216, h: 40 }), inv: new DOMMatrix(), pressure: true })
    for (let i = 0; i <= 40; i++) { const t = i / 40; s.add(14 + t * 188, 20 + Math.sin(t * Math.PI * 2) * 8, 0.15 + 0.85 * Math.sin(t * Math.PI), 8) }
    s.end(); s.flush(); c = s.live.crop({ x: 0, y: 0, w: 216, h: 40 }); samples.set(key, c)
  }
  return c
}
export function BrushList({ value, onPick, list }: { value: string; onPick: (id: string) => void; list: Brush[] }) {
  return <div className="brushes" role="listbox" aria-label="Brushes">{list.map(b => <button type="button" role="option" aria-selected={b.id === value} key={b.id} className={b.id === value ? 'on' : ''} onMouseDown={e => e.preventDefault()} onClick={() => onPick(b.id)}><Bitmap w={216} h={40} deps={[b]} draw={g => g.drawImage(sample(b), 0, 0)} /><span>{b.name}</span></button>)}</div>
}
export function BrushProps({ kind }: { kind: 'brush' | 'pencil' | 'eraser' }) {
  const p = usePrefs(), id = kind === 'brush' ? p.brushId : kind === 'pencil' ? p.pencilId : p.eraserId, b = brushById(id, p), [more, setMore] = useState(false)
  const up = (x: Partial<Brush>) => editBrush(id, x), custom = p.customBrushes.some(x => x.id === id)
  const list = (kind === 'pencil' ? BRUSHES.filter(x => ['pencil', 'sketch', 'pixel'].includes(x.id)) : [...BRUSHES, ...p.customBrushes]).map(x => brushById(x.id, p))
  return <>
    {kind === 'eraser' ? <Seg label="Eraser" value={id} options={[{ id: 'eraser-hard', label: 'Hard' }, { id: 'eraser-soft', label: 'Soft' }]} onChange={v => setPrefs({ eraserId: v })} />
      : <BrushList value={id} list={list} onPick={v => setPrefs(kind === 'pencil' ? { pencilId: v } : { brushId: v })} />}
    <Slider label="Size" value={b.size} min={1} max={600} step={1} curve unit="px" onChange={v => up({ size: v })} />
    <Slider label="Opacity" value={b.opacity} scale={100} unit="%" min={0.01} onChange={v => up({ opacity: v })} />
    {!b.pixel && <><Slider label="Stabilization" value={b.stabilize} scale={100} unit="%" onChange={v => up({ stabilize: v })} />
      <Slider label="Pressure to size" value={b.sizePressure} scale={100} unit="%" onChange={v => up({ sizePressure: v })} />
      <button type="button" className="more" aria-expanded={more} onClick={() => setMore(!more)}><ChevronDown size={14} className={more ? '' : 'turn'} />Stroke character</button>
      {more && <><Slider label="Flow" value={b.flow} scale={100} unit="%" min={0.01} onChange={v => up({ flow: v })} /><Slider label="Hardness" value={b.hardness} scale={100} unit="%" onChange={v => up({ hardness: v })} />
        <Slider label="Pressure to flow" value={b.flowPressure} scale={100} unit="%" onChange={v => up({ flowPressure: v })} /><Slider label="Spacing" value={b.spacing} scale={100} unit="%" min={0.02} max={2} onChange={v => up({ spacing: v })} />
        {kind !== 'eraser' && <><Slider label="Grain" value={b.grain} scale={100} unit="%" onChange={v => up({ grain: v, ...(b.texture === 'none' && v ? { texture: 'pencil' as const } : {}) })} />
          <Pick label="Texture" value={b.texture} options={[{ id: 'none', label: 'Smooth' }, { id: 'pencil', label: 'Pencil' }, { id: 'chalk', label: 'Chalk' }, { id: 'paint', label: 'Bristle' }, { id: 'spray', label: 'Spray' }, { id: 'marker', label: 'Marker' }]} onChange={v => up({ texture: v, ...(v !== 'none' && !b.grain ? { grain: 0.6 } : {}) })} />
          <Slider label="Tip shape" value={b.aspect} scale={100} unit="%" min={0.08} onChange={v => up({ aspect: v })} /><Slider label="Tip angle" value={b.angle * 180 / Math.PI} min={-90} max={90} step={1} unit="°" onChange={v => up({ angle: v * Math.PI / 180 })} />
          <Slider label="Scatter" value={b.scatter} scale={100} unit="%" max={2} onChange={v => up({ scatter: v })} /><Slider label="Thin when fast" value={b.speedThin} scale={100} unit="%" onChange={v => up({ speedThin: v })} /></>}</>}</>}
    <div className="actions">
      <Btn icon={RotateCcw} label="Reset brush" size={16} onClick={() => setPrefs(s => { const e = { ...s.brushEdits }; delete e[id]; return { brushEdits: e } })} />
      {kind === 'brush' && <Btn icon={Plus} label="Save as new brush" size={16} onClick={() => openDialog({ type: 'prompt', title: 'Save as new brush', label: 'Name', value: `${b.name} 2`, ok: 'Save', run: n => { const nid = uid('br'); setPrefs(s => ({ customBrushes: [...s.customBrushes, { ...b, id: nid, name: n || b.name, group: 'custom' }], brushId: nid })) } })} />}
      {custom && <><Btn icon={Save} label="Save brush to library" size={16} onClick={() => void saveBrushAsset(b)} /><Btn icon={Trash2} label="Delete brush" size={16} onClick={() => setPrefs(s => ({ customBrushes: s.customBrushes.filter(x => x.id !== id), brushId: 'pen' }))} /></>}
    </div>
  </>
}

/* ---------- other tools ---------- */
function MirrorRuler() {
  const m = useStore(s => s.mirror), r = useStore(s => s.ruler)
  if (!m.v && !m.h && !r.on) return null
  return <div className="sub">
    {(m.v || m.h) && <><h4>Mirror drawing</h4><Check label="Left and right" value={m.v} onChange={v => set({ mirror: { ...m, v } })} /><Check label="Top and bottom" value={m.h} onChange={h => set({ mirror: { ...m, h } })} /><Button onClick={() => { const p = E.project(); set({ mirror: { ...m, x: p.width / 2, y: p.height / 2 } }) }}>Center the mirror</Button></>}
    {r.on && <><h4>Ruler</h4><Seg label="Ruler shape" value={r.kind} options={[{ id: 'line', label: 'Straight' }, { id: 'ellipse', label: 'Ellipse' }]} onChange={kind => set({ ruler: { ...r, kind } })} /><Slider label="Angle" value={Math.round(r.angle * 180 / Math.PI)} min={-180} max={180} step={1} unit="°" onChange={a => set({ ruler: { ...r, angle: a * Math.PI / 180 } })} /><p className="hint">Draw close to the edge and the line follows it. Drag the square to move it and the round handle to turn it.</p></>}
  </div>
}
export function ToolProps() {
  const t = useStore(s => s.tool), p = usePrefs(), sel = useStore(s => s.selection)
  let body: ReactNode = null
  if (t === 'brush' || t === 'pencil' || t === 'eraser') body = <BrushProps kind={t} />
  else if (t === 'fill') { const f = p.fill, up = (x: Partial<typeof f>) => setPrefs({ fill: { ...f, ...x } }); body = <><Slider label="Tolerance" value={f.tolerance} min={0} max={100} step={1} unit="%" onChange={v => up({ tolerance: v })} /><Slider label="Close gaps up to" value={f.gap} min={0} max={40} step={1} unit="px" onChange={v => up({ gap: v })} /><Slider label="Grow under outlines" value={f.expand} min={0} max={12} step={1} unit="px" onChange={v => up({ expand: v })} /><Slider label="Opacity" value={f.opacity} scale={100} unit="%" min={0.01} onChange={v => up({ opacity: v })} /><Check label="Connected areas only" value={f.contiguous} onChange={v => up({ contiguous: v })} /><Check label="Look at all layers" hint="Paint still goes on the selected layer" value={f.sample === 'all'} onChange={v => up({ sample: v ? 'all' : 'layer' })} /></> }
  else if (t === 'blur' || t === 'smudge') { const r = p.retouch[t], up = (x: Partial<typeof r>) => setPrefs({ retouch: { ...p.retouch, [t]: { ...r, ...x } } }); body = <><Slider label="Size" value={r.size} min={4} max={400} step={1} curve unit="px" onChange={v => up({ size: v })} /><Slider label="Strength" value={r.strength} scale={100} unit="%" onChange={v => up({ strength: v })} /><Slider label="Opacity" value={r.opacity} scale={100} unit="%" min={0.01} onChange={v => up({ opacity: v })} /><Slider label="Hardness" value={r.hardness} scale={100} unit="%" onChange={v => up({ hardness: v })} /></> }
  else if (t === 'shape') { const s = p.shape, up = (x: Partial<typeof s>) => setPrefs({ shape: { ...s, ...x } }); body = <><Seg label="Shape" value={s.kind} options={[{ id: 'line', label: 'Line', icon: Minus }, { id: 'rect', label: 'Rectangle', icon: RectIcon }, { id: 'square', label: 'Square', icon: Square }, { id: 'ellipse', label: 'Ellipse', icon: EllipseIcon }, { id: 'circle', label: 'Circle', icon: Circle }]} onChange={v => up({ kind: v })} />{s.kind !== 'line' && <Seg label="Style" value={s.mode} options={[{ id: 'stroke', label: 'Outline' }, { id: 'fill', label: 'Filled' }, { id: 'both', label: 'Both' }]} onChange={v => up({ mode: v })} />}<Slider label="Line width" value={s.width} min={1} max={200} step={1} curve unit="px" onChange={v => up({ width: v })} /><Slider label="Opacity" value={s.opacity} scale={100} unit="%" min={0.01} onChange={v => up({ opacity: v })} />{s.mode === 'both' && s.kind !== 'line' && <p className="hint">The fill uses your secondary color.</p>}</> }
  else if (t === 'lasso') body = <SelectProps has={!!sel} />
  else if (t === 'text') body = <p className="hint">Click the canvas to place text. Click existing text to edit it.</p>
  else if (t === 'move') body = <p className="hint">Click anything on the canvas to select it, then drag it or its handles. Double-click a group to open it.</p>
  else if (t === 'perspective') body = <p className="hint">Select something, then drag its four corners independently.</p>
  else if (t === 'eyedropper') body = <p className="hint">Click a color on the canvas to pick it up. Hold Alt with a brush to do the same.</p>
  else body = <p className="hint">Drag to move around the canvas. You can also hold Space with any tool.</p>
  return <>{body}<MirrorRuler /></>
}
const RectIcon = ({ size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><rect x="2" y="6" width="20" height="12" rx="1.5" /></svg>
const EllipseIcon = ({ size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><ellipse cx="12" cy="12" rx="10" ry="6" /></svg>
const toolNames: Record<string, string> = { brush: 'Brush', pencil: 'Pencil', eraser: 'Eraser', fill: 'Fill', lasso: 'Select', move: 'Move', perspective: 'Perspective', text: 'Text', eyedropper: 'Eyedropper', blur: 'Blur', smudge: 'Smudge', shape: 'Shapes', hand: 'Pan' }

export function SelectProps({ has }: { has: boolean }) {
  const p = usePrefs(), [op, setOp] = useState(stage?.op ?? 'replace')
  useStore(s => s.floating)
  return <>
    <Seg label="Selection shape" value={p.select.mode} options={[{ id: 'lasso', label: 'Freeform', icon: LassoSelect }, { id: 'rect', label: 'Rectangle', icon: SquareDashed }]} onChange={v => setPrefs({ select: { ...p.select, mode: v } })} />
    <Seg label="Selection operation" value={op} options={[{ id: 'replace', label: 'New selection', icon: SquareDashed }, { id: 'add', label: 'Add to selection', icon: SquarePlus }, { id: 'subtract', label: 'Remove from selection', icon: SquareMinus }, { id: 'intersect', label: 'Keep the overlap', icon: SquaresIntersect }]} onChange={v => { setOp(v); if (stage) stage.op = v }} />
    <Slider label="Feather" value={p.select.feather} min={0} max={80} step={1} unit="px" onChange={v => setPrefs({ select: { ...p.select, feather: v } })} />
    <div className="grid2">
      <Button onClick={() => { const q = E.project(); E.settle(); set({ selection: selectRect({ x: 0, y: 0, w: q.width, h: q.height }) }) }}>Select all</Button><Button disabled={!has} onClick={() => { E.settle(); set({ selection: null }) }}>Clear</Button>
      <Button disabled={!has} onClick={() => { const q = E.project(); E.settle(); set({ selection: invertSelection(get().selection, { x: 0, y: 0, w: q.width, h: q.height }) }) }}>Invert</Button><Button disabled={!has} onClick={() => void E.deletePixels()}>Delete</Button>
      <Button disabled={!has} onClick={() => void E.copy()}>Copy</Button><Button disabled={!has} onClick={() => void (async () => { const px = await E.selectedPixels(); if (px) { await E.pastePixels(px.canvas, px.x + 20, px.y + 20, 'Duplicate selection'); const s = get().selection; if (s) set({ selection: { ...s, x: s.x + 20, y: s.y + 20, outline: (() => { const o = new Path2D(); o.addPath(s.outline, new DOMMatrix([1, 0, 0, 1, 20, 20])); return o })() } }) } })()}>Duplicate</Button>
    </div>
    {has && <TransformFields tf={stage?.floatTf() ?? null} onChange={t => stage?.setFloatTf(t)} />}
    <p className="hint">Drag inside the selection to move it, or use its handles to scale and turn it.</p>
  </>
}
function TransformFields({ tf, onChange }: { tf: Transform | null; onChange: (t: Transform) => void }) {
  const s = get().selection, t = tf ?? identity(s ? s.x + s.w / 2 : 0, s ? s.y + s.h / 2 : 0), up = (x: Partial<Transform>) => onChange({ ...t, ...x })
  const [link, setLink] = useState(true), anchor = useStore(q => q.anchorEdit)
  return <div className="sub">
    <div className="nums">
      <label><span>X</span><Num label="Horizontal position" value={t.x} onChange={x => up({ x })} /></label><label><span>Y</span><Num label="Vertical position" value={t.y} onChange={y => up({ y })} /></label>
      <label><span>W</span><Num label="Horizontal scale" unit="%" value={t.sx * 100} step={1} onChange={v => up({ sx: v / 100 || 0.01, ...(link ? { sy: Math.sign(t.sy) * Math.abs(v / 100) || 0.01 } : {}) })} /></label><label><span>H</span><Num label="Vertical scale" unit="%" value={t.sy * 100} onChange={v => up({ sy: v / 100 || 0.01, ...(link ? { sx: Math.sign(t.sx) * Math.abs(v / 100) || 0.01 } : {}) })} /></label>
      <label><span>Turn</span><Num label="Rotation" unit="°" value={t.rot * 180 / Math.PI} onChange={v => up({ rot: v * Math.PI / 180 })} /></label>
    </div>
    <Check label="Keep proportions" value={link} onChange={setLink} /><Check label="Drag the anchor point" hint="Turning and scaling happen around it" value={anchor} onChange={v => set({ anchorEdit: v })} />
    <div className="actions"><Btn icon={FlipHorizontal2} label="Flip horizontally" size={16} onClick={() => up({ sx: -t.sx })} /><Btn icon={FlipVertical2} label="Flip vertically" size={16} onClick={() => up({ sy: -t.sy })} /><Btn icon={RotateCcw} label="Reset transform" size={16} onClick={() => onChange(identity(t.ax, t.ay))} /></div>
  </div>
}

/* ---------- selected item ---------- */
function ClipProps({ clip, track }: { clip: Clip; track: Track }) {
  const p = useStore(s => s.project)!, up = (x: Partial<Clip>, label: string, key?: string) => E.setClip(clip.id, x, label, key), sound = clip.kind === 'audio' || clip.kind === 'video' || clip.kind === 'group', secs = (n: number) => (n / p.fps).toFixed(2)
  const sub = clip.compId ? p.comps[clip.compId] : null, max = E.sourceLeft(clip)
  const names = { cel: 'Drawing', image: 'Image', video: 'Video', audio: 'Audio', group: 'Group', text: 'Text' }, area = useRef<HTMLTextAreaElement>(null), edit = useStore(s => s.textEdit)
  useEffect(() => { if (edit !== clip.id) return; const t = setTimeout(() => { area.current?.focus(); area.current?.select(); set({ textEdit: null }) }, 60); return () => clearTimeout(t) }, [edit, clip.id])
  return <>
    <div className="item-head"><b>{sub?.name ?? clip.name ?? names[clip.kind]}</b><small>{names[clip.kind]}, {clip.dur} {clip.dur === 1 ? 'frame' : 'frames'} ({secs(clip.dur)} s)</small></div>
    {clip.text && <>
      <textarea ref={area} aria-label="Text" rows={3} value={clip.text.value} onChange={e => E.setText(clip.id, { value: e.target.value })} />
      <Pick label="Font" value={clip.text.font} options={FONTS.map(f => ({ id: f.name, label: f.name }))} onChange={font => { E.setText(clip.id, { font }); setPrefs(s => ({ text: { ...s.text, font } })) }} />
      <Slider label="Size" value={clip.text.size} min={6} max={600} step={1} curve unit="px" onChange={size => E.setText(clip.id, { size })} />
      <Pick label="Weight" value={clip.text.weight} options={[{ id: 300, label: 'Light' }, { id: 400, label: 'Regular' }, { id: 600, label: 'Semibold' }, { id: 700, label: 'Bold' }]} onChange={weight => E.setText(clip.id, { weight })} />
      <Seg label="Alignment" value={clip.text.align} options={[{ id: 'left', label: 'Align left', icon: AlignLeft }, { id: 'center', label: 'Align center', icon: AlignCenter }, { id: 'right', label: 'Align right', icon: AlignRight }]} onChange={align => E.setText(clip.id, { align })} />
      <Slider label="Letter spacing" value={clip.text.spacing} min={-20} max={80} step={1} unit="px" onChange={spacing => E.setText(clip.id, { spacing })} /><Slider label="Line height" value={clip.text.lineHeight} min={0.7} max={3} scale={100} unit="%" onChange={lineHeight => E.setText(clip.id, { lineHeight })} />
      <Check label="Italic" value={clip.text.italic} onChange={italic => E.setText(clip.id, { italic })} />
      <div className="row"><span>Color</span><input type="color" aria-label="Text color" value={clip.text.color} onChange={e => E.setText(clip.id, { color: e.target.value })} /></div>
      <Check label="Background" value={!!clip.text.background} onChange={b => E.setText(clip.id, { background: b ? '#16181d' : null, padding: b ? Math.round(clip.text!.size * 0.3) : 8 })} />
      {clip.text.background && <><div className="row"><span>Background color</span><input type="color" aria-label="Background color" value={clip.text.background} onChange={e => E.setText(clip.id, { background: e.target.value })} /></div><Slider label="Padding" value={clip.text.padding} min={0} max={200} step={1} unit="px" onChange={padding => E.setText(clip.id, { padding })} /></>}
    </>}
    {clip.kind === 'group' && <div className="grid2"><Button onClick={() => E.openGroup(clip.id)}>Open group</Button><Button onClick={() => E.ungroup(clip.id)}>Ungroup</Button></div>}
    <div className="row"><span>Duration</span><Num label="Duration in frames" value={clip.dur} min={1} max={Math.min(max, 1e6)} unit="f" onChange={n => E.setHold(clip.id, n)} width={74} /></div>
    {clip.kind === 'group' && sub && <Pick label="After the last frame" value={clip.loop ?? 'none'} options={[{ id: 'none', label: 'Show nothing' }, { id: 'loop', label: 'Start again (loop)' }, { id: 'hold', label: 'Hold the last frame' }]} onChange={v => up({ loop: v }, 'Change looping')} />}
    {clip.kind === 'group' && sub && compLength(sub) !== clip.dur && clip.loop !== 'loop' && <p className="hint">The content is {compLength(sub)} frames long.</p>}
    {sound && <><Slider label="Volume" value={clip.volume} max={2} scale={100} unit="%" onChange={v => up({ volume: v }, 'Change volume', 'vol')} />
      {clip.kind !== 'group' && <><Slider label="Fade in" value={(clip.fadeIn ?? 0) / p.fps} max={Math.min(10, clip.dur / p.fps)} step={0.05} unit="s" onChange={v => up({ fadeIn: v * p.fps }, 'Change fade', 'fi')} /><Slider label="Fade out" value={(clip.fadeOut ?? 0) / p.fps} max={Math.min(10, clip.dur / p.fps)} step={0.05} unit="s" onChange={v => up({ fadeOut: v * p.fps }, 'Change fade', 'fo')} /></>}
      <Check label="Mute" value={!!clip.muted} onChange={v => up({ muted: v }, v ? 'Mute' : 'Unmute')} /></>}
    {clip.kind !== 'audio' && <>
      <Slider label="Opacity" value={clip.opacity} scale={100} unit="%" onChange={v => up({ opacity: v }, 'Change opacity', 'op')} /><Check label="Hidden" value={!!clip.hidden} onChange={v => up({ hidden: v }, v ? 'Hide clip' : 'Show clip')} />
      <h4>Position and size</h4><TransformFields tf={clip.tf} onChange={t => E.setTf(clip.id, t)} />
      {clip.tf.corners && <Button onClick={() => E.setTf(clip.id, { ...clip.tf, corners: undefined }, 'Reset perspective')}>Reset perspective</Button>}
    </>}
    {clip.kind === 'image' && <Button onClick={() => openDialog({ type: 'cutout', mediaId: clip.mediaId! })}><Wand2 size={15} /> Magic Cut</Button>}
    <div className="actions">
      <Btn icon={Copy} label="Duplicate" cmd="duplicate" size={16} onClick={() => E.duplicateFrames()} /><Btn icon={Scissors} label="Split at playhead" cmd="split" size={16} onClick={() => E.splitAt([clip.id])} />
      {clip.kind !== 'audio' && clip.kind !== 'cel' && <Btn icon={Pencil} label="Convert to drawing" size={16} onClick={() => void E.bakeTransform(clip.id)} />}{clip.kind === 'cel' && (clip.tf.x || clip.tf.y || clip.tf.rot || clip.tf.sx !== 1 || clip.tf.sy !== 1 || clip.tf.corners) && <Btn icon={Pencil} label="Apply transform to pixels" size={16} onClick={() => void E.bakeTransform(clip.id)} />}
      {clip.kind !== 'video' && <Btn icon={Save} label="Save to library" size={16} onClick={() => void saveClipAsset(clip)} />}<Btn icon={Trash2} label="Delete" cmd="delete" size={16} danger onClick={() => void import('./menus').then(m => m.deleteSelection())} />
    </div>
    {track.locked && <p className="hint">This layer is locked.</p>}
  </>
}
export function Selected() {
  const ids = useStore(s => s.selClips); useStore(s => s.project); useStore(s => s.path)
  if (ids.length > 1) return <><div className="item-head"><b>{ids.length} clips selected</b></div><div className="grid2"><Button onClick={() => E.duplicateFrames()}>Duplicate</Button><Button onClick={E.groupSelection}>Group</Button><Button onClick={() => void E.copy()}>Copy</Button><Button danger onClick={() => void import('./menus').then(m => m.deleteSelection())}>Delete</Button></div></>
  const f = ids[0] ? findClip(E.comp(), ids[0]) : null
  return f ? <ClipProps clip={f.clip} track={f.track} /> : null
}

/* ---------- layers ---------- */
export const KIND = { draw: Pencil, image: ImageI, video: Video, audio: Volume2, group: Folder, text: Type }
export function Thumb({ t }: { t: Track }) {
  const f = useStore(s => s.frame), tick = useStore(s => s.tick), p = useStore(s => s.project)!, playing = useStore(s => s.playing), [n, bump] = useState(0), c = shownClip(t, f, E.length())
  useEffect(() => { let live = true; if (c?.celId && !E.cels.peek(c.celId)) void E.cels.ensure(c.celId).then(() => live && bump(x => x + 1)); return () => { live = false } }, [c?.celId, tick])
  return <Bitmap className="lthumb" w={64} h={40} deps={[c, playing ? 0 : tick, p, n]} draw={(g, W, H) => {
    const k = Math.min(W / p.width, H / p.height), w = p.width * k, h = p.height * k
    g.fillStyle = '#f6f3ec'; g.fillRect((W - w) / 2, (H - h) / 2, w, h); if (!c) return; g.save(); g.beginPath(); g.rect((W - w) / 2, (H - h) / 2, w, h); g.clip()
    const s = new OffscreenCanvas(W, H), q = s.getContext('2d') as any
    E.renderer.comp(q, W, H, new DOMMatrix([k, 0, 0, k, (W - w) / 2, (H - h) / 2]), p, { id: 'thumb', name: '', tracks: [{ ...t, visible: true, opacity: 1, clipping: false, blend: 'normal' }] }, f); g.drawImage(s, 0, 0); g.restore()
  }} />
}
function LayerRow({ t, index }: { t: Track; index: number }) {
  const active = useStore(s => s.active[s.path[s.path.length - 1].compId]), sel = useStore(s => s.selTracks), on = (active ?? E.activeTrack()?.id) === t.id, K = KIND[t.kind], [name, setName] = useState<string | null>(null)
  return (
    <div className={`layer ${on ? 'on' : ''} ${sel.includes(t.id) && sel.length > 1 ? 'sel' : ''} ${t.clipping ? 'clipped' : ''} ${t.visible ? '' : 'hid'}`} draggable={name === null} data-layer={t.name}
      onDragStart={e => { e.dataTransfer.setData('text/layer', t.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={e => { if (!e.dataTransfer.types.includes('text/layer')) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.dataset.drop = e.clientY < r.top + r.height / 2 ? 'up' : 'down' }} onDragLeave={e => delete e.currentTarget.dataset.drop}
      onDrop={e => { const id = e.dataTransfer.getData('text/layer'), up = e.currentTarget.dataset.drop === 'up'; delete e.currentTarget.dataset.drop; if (id) { e.preventDefault(); E.moveTrack(id, up ? index + 1 : index) } }}
      onClick={e => E.setActive(t.id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'one')} onDoubleClick={() => setName(t.name)} onContextMenu={e => { e.preventDefault(); if (!sel.includes(t.id)) E.setActive(t.id); set({ menu: { x: e.clientX, y: e.clientY, items: layerMenu(t) } }) }}>
      <button type="button" className="mini" aria-label={t.visible ? `Hide ${t.name}` : `Show ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { visible: !t.visible }, t.visible ? 'Hide layer' : 'Show layer') }}>{t.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
      <Thumb t={t} />
      <span className="lname">{name === null ? <>{t.name}<small><K size={11} />{t.blend !== 'normal' && BLENDS.find(b => b.id === t.blend)?.label}{t.opacity < 1 && ` ${Math.round(t.opacity * 100)}%`}{t.alphaLock && ' Alpha locked'}</small></> : <input autoFocus aria-label="Layer name" value={name} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== t.name) E.setTrack(t.id, { name: name.trim() }, 'Rename layer'); setName(null) }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setName(null) }} />}</span>
      <button type="button" className={`mini ${t.locked ? 'lit' : 'faint'}`} aria-label={t.locked ? `Unlock ${t.name}` : `Lock ${t.name}`} onClick={e => { e.stopPropagation(); E.setTrack(t.id, { locked: !t.locked }, t.locked ? 'Unlock layer' : 'Lock layer') }}>{t.locked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
      <button type="button" className="mini" aria-label={`More options for ${t.name}`} onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); if (!sel.includes(t.id)) E.setActive(t.id); set({ menu: { x: r.left, y: r.bottom, items: layerMenu(t) } }) }}><MoreHorizontal size={15} /></button>
    </div>
  )
}
export function EffectProps({ t }: { t: Track }) {
  const [open, setOpen] = useState(false), f = t.fx, up = (x: Partial<Effects>) => E.setFx(t.id, x), n = Object.entries(f).filter(([k, v]) => v && !k.endsWith('Color')).length
  const col = (k: 'glowColor' | 'outlineColor' | 'shadowColor', d: string, label: string) => <div className="row"><span>{label}</span><input type="color" aria-label={label} value={f[k] ?? d} onChange={e => up({ [k]: e.target.value })} /></div>
  return <><button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={14} className={open ? '' : 'turn'} /><Sparkles size={14} />Effects{n > 0 && <em>{n}</em>}</button>
    {open && <div className="sub"><Slider label="Blur" value={f.blur ?? 0} max={100} step={1} unit="px" onChange={v => up({ blur: v })} /><Slider label="Glow" value={f.glow ?? 0} max={120} step={1} unit="px" onChange={v => up({ glow: v })} />{!!f.glow && col('glowColor', '#ffd27a', 'Glow color')}<Slider label="Outline" value={f.outline ?? 0} max={40} step={1} unit="px" onChange={v => up({ outline: v })} />{!!f.outline && col('outlineColor', '#ffffff', 'Outline color')}<Slider label="Shadow" value={f.shadow ?? 0} max={80} step={1} unit="px" onChange={v => up({ shadow: v })} />{!!f.shadow && col('shadowColor', '#000000', 'Shadow color')}<Slider label="Pixelate" value={f.pixelate ?? 0} max={64} step={1} unit="px" onChange={v => up({ pixelate: v })} /><Slider label="Hue" value={f.hue ?? 0} min={-180} max={180} step={1} unit="°" onChange={v => up({ hue: v })} /><Slider label="Saturation" value={f.saturation ?? 0} min={-100} max={100} step={1} unit="%" onChange={v => up({ saturation: v })} /><Slider label="Brightness" value={f.brightness ?? 0} min={-100} max={100} step={1} unit="%" onChange={v => up({ brightness: v })} /><Slider label="Contrast" value={f.contrast ?? 0} min={-100} max={100} step={1} unit="%" onChange={v => up({ contrast: v })} />{n > 0 && <Button onClick={() => E.setTrack(t.id, { fx: {} }, 'Remove effects')}>Remove all effects</Button>}</div>}</>
}
export function Layers() {
  useStore(s => s.project); useStore(s => s.active); useStore(s => s.path)
  const sel = useStore(s => s.selTracks), c = E.comp(), t = E.activeTrack(), list = c.tracks.map((t, i) => ({ t, i })).filter(x => x.t.kind !== 'audio').reverse()
  return <>
    <div className="layer-tools"><Btn icon={Plus} label="Add layer" cmd="addLayer" text size={16} onClick={() => E.addTrack()} /><Btn icon={Copy} label="Duplicate layer" size={16} disabled={!t} onClick={() => E.duplicateTracks(sel.length ? sel : [t!.id])} /><Btn icon={Merge} label={sel.length > 1 ? 'Merge layers' : 'Merge down'} cmd="merge" size={16} disabled={!t} onClick={() => void E.mergeTracks(sel.length > 1 ? sel : [t!.id])} /><Btn icon={Workflow} label="Group layers" cmd="group" size={16} disabled={!t} onClick={() => { set({ selTracks: sel.length ? sel : [t!.id], selClips: [], focus: 'track' }); E.groupSelection() }} /><Btn icon={Trash2} label="Delete layer" size={16} disabled={!t} onClick={() => E.removeTracks(sel.length ? sel : [t!.id])} /></div>
    <div className="layers">{list.map(({ t, i }) => <LayerRow key={t.id} t={t} index={i} />)}</div>
    {t && t.kind !== 'audio' && <><Pick label="Blend" inline value={t.blend} options={BLENDS} onChange={v => E.setTrack(t.id, { blend: v }, 'Change blending')} /><Slider label="Opacity" value={t.opacity} scale={100} unit="%" onChange={v => E.setTrack(t.id, { opacity: v }, 'Change layer opacity', 'lop')} />
      <div className="toggles"><Btn icon={Contrast} label="Alpha lock" text size={15} on={t.alphaLock} onClick={() => E.setTrack(t.id, { alphaLock: !t.alphaLock }, 'Alpha lock')} /><Btn icon={Blend} label="Clip to below" text size={15} on={t.clipping} onClick={() => E.setTrack(t.id, { clipping: !t.clipping }, 'Clipping mask')} /></div><EffectProps t={t} /></>}
    {t?.kind === 'audio' && <p className="hint">{t.name} is an audio track. {t.muted ? <VolumeX size={13} /> : null} Select a layer to see its settings.</p>}
  </>
}
function ProjectProps() {
  const p = useStore(s => s.project)!, G = p.guides, up = (g: Partial<typeof G>, label = 'Change guides') => E.setProject({ guides: { ...G, ...g } }, label, 'guides')
  const pr = usePrefs()
  return <>
    <dl className="facts"><dt>Canvas</dt><dd>{p.width} × {p.height}</dd><dt>Frame rate</dt><dd>{p.fps} fps</dd><dt>Length</dt><dd>{compLength(p.comps[p.rootId])} frames ({(compLength(p.comps[p.rootId]) / p.fps).toFixed(1)} s)</dd></dl>
    <Button onClick={() => openDialog({ type: 'project' })}>Project settings</Button>
    <h4>Background</h4><div className="row"><span>Color</span><input type="color" aria-label="Background color" value={p.background.color} onChange={e => E.setProject({ background: { ...p.background, color: e.target.value, transparent: false } }, 'Change background', 'bg')} /></div><Check label="Transparent" value={p.background.transparent} onChange={v => E.setProject({ background: { ...p.background, transparent: v } }, 'Change background')} /><Check label="Show background" value={p.background.visible} onChange={v => E.setProject({ background: { ...p.background, visible: v } }, 'Change background')} />
    <h4>Guides</h4><Check label="Show guides and grid" value={G.visible} onChange={v => up({ visible: v })} /><Check label="Grid" value={G.grid} onChange={v => up({ grid: v, visible: true })} />{G.grid && <><Slider label="Spacing" value={G.gridSize} min={2} max={400} step={1} curve unit="px" onChange={v => up({ gridSize: v })} /><Slider label="Grid opacity" value={G.gridOpacity} scale={100} unit="%" min={0.05} onChange={v => up({ gridOpacity: v })} /></>}<Check label="Center lines" value={G.center} onChange={v => up({ center: v, visible: true })} /><Check label="Snap to guides" value={pr.snapping} onChange={v => setPrefs({ snapping: v })} />
    <div className="grid2"><Button onClick={() => up({ v: [...G.v, Math.round(p.width / 3)], visible: true }, 'Add guide')}>Vertical guide</Button><Button onClick={() => up({ h: [...G.h, Math.round(p.height / 3)], visible: true }, 'Add guide')}>Horizontal guide</Button></div>{(G.v.length > 0 || G.h.length > 0) && <><p className="hint">Drag guides with the Move tool. Drag one off the canvas to remove it.</p><Button onClick={() => up({ v: [], h: [] }, 'Clear guides')}>Clear guides</Button></>}
    <Pick label="Perspective" value={G.perspective} options={[{ id: 0, label: 'Off' }, { id: 1, label: 'One point' }, { id: 2, label: 'Two points' }, { id: 3, label: 'Three points' }]} onChange={v => up({ perspective: v as 0, visible: true })} />{G.perspective > 0 && <Check label="Snap strokes to perspective" value={G.perspectiveSnap} onChange={v => up({ perspectiveSnap: v })} />}
    <h4>Onion skin</h4><OnionProps />
    <h4>Workspace</h4><Slider label="Dim outside the canvas" value={pr.dimOutside} scale={100} unit="%" onChange={v => setPrefs({ dimOutside: v })} /><Check label="Pen draws, fingers move the canvas" value={pr.penOnly} onChange={v => setPrefs({ penOnly: v })} />
  </>
}
export function OnionProps() {
  const o = usePrefs(s => s.onion), up = (x: Partial<typeof o>) => setPrefs({ onion: { ...o, ...x } })
  return <><Check label="Show onion skin" value={o.on} onChange={v => up({ on: v })} /><Slider label="Frames before" value={o.prev} min={0} max={8} step={1} onChange={v => up({ prev: v })} /><Slider label="Frames after" value={o.next} min={0} max={8} step={1} onChange={v => up({ next: v })} /><Slider label="Opacity" value={o.opacity} scale={100} unit="%" min={0.05} onChange={v => up({ opacity: v })} /><Check label="Tint" value={o.tint} onChange={v => up({ tint: v })} />{o.tint && <div className="row"><span>Before and after</span><span><input type="color" aria-label="Previous frame color" value={o.prevColor} onChange={e => up({ prevColor: e.target.value })} /> <input type="color" aria-label="Next frame color" value={o.nextColor} onChange={e => up({ nextColor: e.target.value })} /></span></div>}<Check label="Include all layers" value={o.scope === 'all'} onChange={v => up({ scope: v ? 'all' : 'layer' })} /><Check label="Wrap around for loops" hint="Shows the first frame next to the last" value={o.wrap} onChange={v => up({ wrap: v })} /></>
}

/* ---------- dock ---------- */
function Section({ id, title, children }: { id: SectionId; title: string; children: ReactNode }) {
  const l = usePrefs(s => s.layout), shut = l.closed.includes(id)
  return (
    <section className={`section ${shut ? 'shut' : ''}`} data-section={id}
      onDragOver={e => { if (e.dataTransfer.types.includes('text/section')) { e.preventDefault(); e.currentTarget.dataset.drop = 'up' } }} onDragLeave={e => delete e.currentTarget.dataset.drop}
      onDrop={e => { delete e.currentTarget.dataset.drop; const s = e.dataTransfer.getData('text/section') as SectionId; if (!s || s === id) return; const o = l.order.filter(x => x !== s); o.splice(o.indexOf(id), 0, s); setLayout({ order: o }) }}>
      <header draggable onDragStart={e => e.dataTransfer.setData('text/section', id)}><button type="button" aria-expanded={!shut} onMouseDown={e => e.preventDefault()} onClick={() => setLayout({ closed: shut ? l.closed.filter(x => x !== id) : [...l.closed, id] })}><ChevronDown size={15} className={shut ? 'turn' : ''} />{title}</button><GripVertical size={14} className="grip" /></header>
      {!shut && <div className="section-body">{children}</div>}
    </section>
  )
}
export function Dock() {
  const l = usePrefs(s => s.layout), tool = useStore(s => s.tool), focus = useStore(s => s.focus), sel = useStore(s => s.selClips), usesColor = ['brush', 'pencil', 'fill', 'shape', 'text', 'eyedropper'].includes(tool)
  usePrefs(s => (tool === 'brush' ? s.brushId : ''))
  const order = [...l.order]
  // A selected clip moves to the top: its settings are what you came for.
  if (focus === 'clip' && sel.length && ['move', 'perspective'].includes(tool)) { order.splice(order.indexOf('selection'), 1); order.unshift('selection') }
  const cur = tool === 'brush' || tool === 'pencil' ? allBrushes().find(b => b.id === sized())?.name : null
  return <div className="dock-in">{order.map(id => id === 'tool' ? <Section key={id} id={id} title={cur && cur !== toolNames[tool] ? `${toolNames[tool]}: ${cur}` : toolNames[tool]}><ToolProps /></Section>
    : id === 'color' ? usesColor && <Section key={id} id={id} title="Color"><ColorPicker /></Section>
    : id === 'selection' ? sel.length > 0 && <Section key={id} id={id} title="Selected item"><Selected /></Section>
    : id === 'layers' ? <Section key={id} id={id} title="Layers"><Layers /></Section>
    : <Section key={id} id={id} title="Project and guides"><ProjectProps /></Section>)}</div>
}
