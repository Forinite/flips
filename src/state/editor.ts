/** The editor: owns the open project and every operation on it. The interface calls these functions; nothing else mutates a project. */
import { Clip, Comp, Effects, ID, MediaMeta, Project, Rect, Track, TrackKind, Transform, identity, isIdentity, uid } from '../engine/types'
import { clipAt, collectRefs, compLength, findClip, mapTracks, newClip, newTrack, patchClip, patchTrack, setComp, shownClip, trackEnd } from '../engine/doc'
import * as TL from '../engine/timeline'
import { CelStore } from '../engine/cels'
import { MediaStore, fileType } from '../engine/media'
import { FrameCache, Renderer } from '../engine/render'
import { Player } from '../engine/player'
import { Surface, ctx2d, makeCanvas } from '../engine/surface'
import { decompose, matrixOf } from '../engine/geom'
import { layoutText, loadFont } from '../engine/text'
import { scrubSound } from '../engine/audio'
import * as DB from '../engine/storage'
import { History, Patch } from './history'
import { Bundle, Copier, makeBundle, placeBundle } from './bundle'
import { Crumb, get, set, toast } from './store'
import { prefs, setPrefs } from './prefs'

const phone = /Android|iPhone|iPad/i.test(navigator.userAgent)
export const cels = new CelStore()
export const media = new MediaStore()
export const renderer = new Renderer(cels, media)
export const frames = new FrameCache(renderer, (phone ? 120 : 700) * 1e6)
export const player = new Player(frames, media)
export const history = new History(cels)

/** Pixels being edited right now, shown in place of the stored drawing. */
export const liveEdit: { celId: ID | null; surface: Surface | null } = { celId: null, surface: null }
/** Tools that hold unfinished work register a function here; it runs before anything else touches the project. */
export const settlers = new Set<() => void>()
export const settle = () => settlers.forEach(f => f())
const listeners = new Set<() => void>()
/** Repaints the stage and timeline without going through React. */
export const onPaint = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
let queued = false
export const repaint = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; listeners.forEach(f => f()) }) } }
cels.onReady = repaint
media.onReady = repaint
cels.load = DB.getCel
media.fetchBlob = DB.getMedia

/* ---------- reading ---------- */
export const project = () => get().project!
export const compId = () => get().path[get().path.length - 1].compId
export const comp = (): Comp => project().comps[compId()]
export const length = () => compLength(comp())
export const visualTracks = (c = comp()) => c.tracks.filter(t => t.kind !== 'audio')
export function activeTrack(): Track | null {
  const c = comp(), id = get().active[c.id]
  return c.tracks.find(t => t.id === id) ?? [...c.tracks].reverse().find(t => t.kind === 'draw') ?? c.tracks[0] ?? null
}
export const activeClip = (): Clip | null => { const t = activeTrack(); return t ? shownClip(t, get().frame, length()) : null }
export const selectedClip = () => { const s = get().selClips; return s.length === 1 ? findClip(comp(), s[0]) : null }
export const workArea = (p = project()): Rect => ({ x: -p.width, y: -p.height, w: p.width * 3, h: p.height * 3 })
const syncAll = () => prefs().workspace === 'classic' || prefs().syncLayers
const only = () => (syncAll() ? null : activeTrack()?.id ?? null)

/* ---------- committing ---------- */
let gcTimer = 0
const editsSince = { snapshot: 0 }
export function commit(label: string, next: Project, o: { patches?: Patch[]; key?: string; before?: Project } = {}) {
  const s = get(), before = o.before ?? s.project!
  if (next === before && !o.patches?.length) return
  history.push({ label, before, after: next, patches: o.patches ?? [], path: s.path, frame: s.frame, track: activeTrack()?.id ?? null, key: o.key })
  set({ project: next, undoLabel: label, redoLabel: null, save: 'dirty', tick: s.tick + 1 })
  editsSince.snapshot++
  scheduleSave(); repaint(); void cels.trim()
  clearTimeout(gcTimer)
  gcTimer = window.setTimeout(() => cels.drop(history.orphans(project()).filter(id => id !== liveEdit.celId)), 15000)
}
export function edit(label: string, f: (c: Comp) => Comp, o: { key?: string; keep?: boolean } = {}) {
  if (!o.keep) settle()
  const p = project(), c = comp(), n = f(c)
  if (n !== c) commit(label, setComp(p, n), { key: o.key })
}
/** Shows a change while it is being dragged; `done` turns the whole drag into one undo step. */
export function drag(label: string) {
  const before = project()
  return {
    update(f: (c: Comp) => Comp) { set({ project: setComp(before, f(before.comps[compId()])) }); repaint() },
    done() { if (project() !== before) { const after = project(); set({ project: before }); commit(label, after) } },
    cancel() { set({ project: before }); repaint() },
  }
}
/** Changes pixels of one drawing inside a rectangle as a single undo step. */
export function paint(label: string, celId: ID, rect: Rect, draw: (s: Surface) => void, next?: Project) {
  const s = cels.peek(celId)
  if (!s) return
  s.ensure(rect)
  const before = s.crop(rect)
  draw(s); s.home(); cels.touch(celId)
  commit(label, next ?? project(), { patches: [{ celId, rect, pixels: before }] })
}

function navigate(path: Crumb[], frame: number, track: ID | null) {
  const p = project(), ok: Crumb[] = []
  for (const c of path) { if (!p.comps[c.compId]) break; ok.push(c) }
  const same = JSON.stringify(ok) === JSON.stringify(get().path)
  set(s => ({ path: ok.length ? ok : [{ compId: p.rootId, clipId: null }], frame, ...(track ? { active: { ...s.active, [ok[ok.length - 1]?.compId ?? p.rootId]: track } } : {}), ...(same ? {} : { selClips: [], selTracks: [] }) }))
}
let undoing: Promise<void> = Promise.resolve()
const step = (dir: 'undo' | 'redo') => (undoing = undoing.then(async () => {
  if (get().playing) pause()
  settle()
  const e = await history[dir]()
  if (!e) return
  const p = dir === 'undo' ? e.before : e.after
  set(s => ({ project: p, save: 'dirty', tick: s.tick + 1, undoLabel: history.past.at(-1)?.label ?? null, redoLabel: history.future.at(-1)?.label ?? null, selClips: [], selTracks: [], focus: 'none' }))
  navigate(e.path, e.frame, e.track)
  scheduleSave(); repaint()
}))
export const undo = () => step('undo')
export const redo = () => step('redo')

/* ---------- saving ---------- */
let saveTimer = 0, saving: Promise<boolean> | null = null
function scheduleSave() {
  const s = prefs().autosave
  if (!s || saveTimer) return
  saveTimer = window.setTimeout(() => { saveTimer = 0; void save() }, s * 1000)
}
export async function save(manual = false): Promise<boolean> {
  if (saving) { await saving; if (get().save === 'saved') return true }
  const p = get().project
  if (!p) return true
  if (manual) settle()
  clearTimeout(saveTimer); saveTimer = 0
  saving = (async () => {
    set({ save: 'saving' })
    const cur = project()
    try {
      const bmp = await frames.get(cur, cur.comps[cur.rootId], Math.min(get().path.length === 1 ? get().frame : 0, compLength(cur.comps[cur.rootId]) - 1), ...thumbSize(cur, 480))
      const t = makeCanvas(bmp.width, bmp.height); ctx2d(t).drawImage(bmp, 0, 0)
      const snap = manual ? 'Saved' : editsSince.snapshot >= 40 ? 'Autosave' : undefined
      if (snap) editsSince.snapshot = 0
      await DB.saveProject(cur, cels, { thumb: await t.convertToBlob({ type: 'image/webp', quality: 0.8 }), frame: get().frame, snapshot: snap })
      set({ save: project() === cur ? 'saved' : 'dirty', savedAt: Date.now() })
      if (project() !== cur) scheduleSave()
      return true
    } catch (e) {
      console.error(e)
      set({ save: 'error' })
      const full = e instanceof DOMException && e.name === 'QuotaExceededError'
      toast(full ? 'This device is out of storage. Export your project file, then free some space.' : 'The project could not be saved. Your work is still open; try again.', 'error', { label: 'Try again', run: () => void save(true) })
      return false
    } finally { saving = null }
  })()
  return saving
}
export const thumbSize = (p: Project, max: number): [number, number] => { const k = Math.min(1, max / Math.max(p.width, p.height)); return [Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k))] }

/* ---------- opening and closing ---------- */
export function show(p: Project, frame = 0) {
  player.stop(true); frames.clear(); history.reset()
  set({
    project: p, path: [{ compId: p.rootId, clipId: null }], frame, active: {}, selClips: [], selTracks: [], focus: 'none', screen: 'editor', playing: false, range: null,
    selection: null, floating: 0, undoLabel: null, redoLabel: null, save: 'saved', savedAt: Date.now(), dialog: null, drawer: 'none', board: false, sheet: null, pop: null, multi: false,
    mirror: { v: false, h: false, x: p.width / 2, y: p.height / 2 }, ruler: { on: false, kind: 'line', x: p.width / 2, y: p.height / 2, angle: 0, rx: p.width / 4, ry: p.width / 4 },
  })
  for (const t of Object.values(p.comps)) for (const k of t.tracks) for (const c of k.clips) if (c.text) void loadFont(c.text).then(() => { frames.clear(); repaint() })
  void DB.setKV('open', { id: p.id, at: Date.now() })
}
export async function openProject(id: ID) {
  set({ busy: { label: 'Opening project', progress: null } })
  try {
    const s = await DB.loadProject(id)
    if (!s) { toast('That project could not be found on this device.', 'error'); return }
    loadDoc(s.doc, s.cels, s.frame)
    const card = (await DB.listCards()).find(c => c.id === id)
    if (card) await DB.putCard({ ...card, opened: Date.now() })
  } catch (e) { console.error(e); toast('This project could not be opened. Try restoring an earlier version from its menu.', 'error') } finally { set({ busy: null }) }
}
export function loadDoc(doc: Project, index: Parameters<CelStore['restoreIndex']>[0], frame = 0) {
  cels.reset(workArea(doc)); media.reset(); cels.restoreIndex(index)
  show(doc, frame)
  for (const m of Object.values(doc.media)) void media.ensure(m)
}
export async function createProject(p: Project, folderId: ID | null = null) {
  cels.reset(workArea(p)); media.reset()
  show(p)
  await DB.saveProject(p, cels, { thumb: null, frame: 0, folderId })
}
export async function closeProject() {
  pause(); settle()
  if (get().save !== 'saved' && !(await save())) return false
  set({ screen: 'home', project: null, selection: null, dialog: null, library: false, board: false })
  frames.clear(); history.reset(); cels.reset(); media.reset(); renderer.pool.clear()
  await DB.setKV('open', null)
  void DB.sweep()
  return true
}
export async function restoreVersion(s: DB.Snapshot) {
  await save(true)
  loadDoc({ ...s.doc, name: project().name }, s.cels, 0)
  set({ save: 'dirty' }); await save(true)
  toast('Earlier version restored. The version you had is still in the list.')
}

/* ---------- moving around ---------- */
export function goTo(f: number, o: { keep?: boolean; sound?: boolean } = {}) {
  const n = Math.max(0, Math.round(f))
  if (get().playing) pause()
  if (n === get().frame) return
  settle()
  set({ frame: n, ...(o.keep ? {} : get().selClips.length ? { selClips: [], focus: 'none' as const } : {}) })
  if (o.sound && prefs().scrubAudio) scrubSound(project(), comp(), media, n)
  repaint()
}
export const segs = () => TL.segments(comp(), length())
export const segAt = (f = get().frame) => { const a = segs(); return a.find(s => f >= s.start && f < s.end) ?? { start: f, end: f + 1 } }
export function stepDrawing(d: 1 | -1) {
  const a = segs(), i = a.findIndex(s => get().frame >= s.start && get().frame < s.end)
  goTo(i < 0 ? a[a.length - 1].start : a[Math.max(0, Math.min(a.length - 1, i + d))].start)
}
export function setActive(trackId: ID, multi: 'one' | 'toggle' | 'range' = 'one') {
  settle()
  const c = comp()
  set(s => {
    let sel = s.selTracks
    if (multi === 'one') sel = [trackId]
    else if (multi === 'toggle') sel = sel.includes(trackId) ? sel.filter(x => x !== trackId) : [...sel, trackId]
    else { const a = c.tracks.findIndex(t => t.id === s.active[c.id]), b = c.tracks.findIndex(t => t.id === trackId); sel = c.tracks.slice(Math.min(a, b), Math.max(a, b) + 1).map(t => t.id) }
    return { active: { ...s.active, [c.id]: trackId }, selTracks: sel, focus: 'track' }
  })
  repaint()
}
export function selectClips(ids: ID[], trackId?: ID) {
  settle()
  set(s => ({ selClips: ids, focus: ids.length ? 'clip' : 'none', ...(trackId ? { active: { ...s.active, [compId()]: trackId }, selTracks: [trackId] } : {}) }))
  repaint()
}
export function openGroup(clipId: ID) {
  const f = findClip(comp(), clipId)
  if (!f?.clip.compId) return
  settle()
  const sub = project().comps[f.clip.compId], local = Math.max(0, Math.min(compLength(sub) - 1, get().frame - f.clip.start + f.clip.offset))
  set(s => ({ path: [...s.path, { compId: sub.id, clipId }], frame: Math.round(local), selClips: [], selTracks: [], focus: 'none', range: null, selection: null }))
  repaint()
}
export function closeTo(depth: number) {
  const s = get()
  if (depth >= s.path.length - 1) return
  if (s.playing) pause()
  settle()
  const left = s.path[depth + 1], parent = project().comps[s.path[depth].compId], f = left.clipId ? findClip(parent, left.clipId) : null
  set({ path: s.path.slice(0, depth + 1), frame: f ? f.clip.start : 0, selClips: f ? [f.clip.id] : [], focus: f ? 'clip' : 'none', selTracks: [], range: null, selection: null })
  repaint()
}

/* ---------- playback ---------- */
export const playSink: { show: ((b: ImageBitmap | null) => void) | null; size: () => [number, number] } = { show: null, size: () => [project().width, project().height] }
export function play(from?: number) {
  settle()
  const s = get(), r = prefs()
  set({ playing: true, selClips: [] })
  const [width, height] = playSink.size()
  void player.play(project(), comp(), {
    from: from ?? s.frame, loop: r.loop, rate: r.rate, range: s.range, width, height,
    show: (b, f) => { if (f !== get().frame) set({ frame: f }); playSink.show?.(b) },
    onStop: f => { set({ playing: false, frame: f }); playSink.show?.(null); repaint() },
  }).catch(e => { console.error(e); pause(); toast('Playback could not start.', 'error') })
}
export function pause() { if (!get().playing) return; player.stop(); set({ playing: false }); playSink.show?.(null); repaint() }
export const togglePlay = () => (get().playing ? pause() : play())
export function stopPlay() { pause(); goTo(get().range?.[0] ?? 0) }
/** Changes while playing restart from the same place. */
export const refreshPlay = () => { if (get().playing) { const f = get().frame; player.stop(true); play(f) } }

/* ---------- layers ---------- */
const NAMES: Record<TrackKind, string> = { draw: 'Layer', image: 'Image', video: 'Video', audio: 'Audio', group: 'Group', text: 'Text' }
export function nextName(kind: TrackKind, c = comp()) { let n = 1; const used = new Set(c.tracks.map(t => t.name)); while (used.has(`${NAMES[kind]} ${n}`)) n++; return `${NAMES[kind]} ${n}` }
/** Where a new layer goes: directly above the active one (audio goes to the end). */
function withTrack(c: Comp, t: Track): Comp {
  const i = t.kind === 'audio' ? c.tracks.length : c.tracks.findIndex(x => x.id === activeTrack()?.id && x.kind !== 'audio') + 1 || c.tracks.length
  const tracks = [...c.tracks]; tracks.splice(i, 0, t)
  return { ...c, tracks }
}
export function addTrack(kind: TrackKind = 'draw') {
  const t = newTrack(kind, nextName(kind))
  edit('Add layer', c => withTrack(c, t)); setActive(t.id)
}
export function removeTracks(ids: ID[]) {
  const left = comp().tracks.filter(t => !ids.includes(t.id))
  if (!left.some(t => t.kind !== 'audio') && ids.some(i => comp().tracks.find(t => t.id === i)?.kind !== 'audio')) left.unshift(newTrack('draw', 'Layer 1'))
  edit(ids.length > 1 ? 'Delete layers' : 'Delete layer', c => ({ ...c, tracks: left }))
  set({ selTracks: [], selClips: [], focus: 'none' })
}
export function duplicateTracks(ids: ID[]) {
  settle()
  const p = project(), k = new Copier(p.comps, id => cels.duplicateNow(id)), tracks: Track[] = [], made: ID[] = []
  for (const t of comp().tracks) { tracks.push(t); if (ids.includes(t.id)) { const n = { ...t, id: uid('t'), name: `${t.name} copy`, clips: t.clips.map(k.clip) }; tracks.push(n); made.push(n.id) } }
  commit('Duplicate layer', setComp({ ...p, comps: { ...p.comps, ...k.comps } }, { ...comp(), tracks }))
  if (made[0]) setActive(made[made.length - 1])
}
export const setTrack = (id: ID, patch: Partial<Track>, label: string, key?: string) => edit(label, c => patchTrack(c, id, patch), { key: key && key + id, keep: true })
export const setFx = (id: ID, patch: Partial<Effects>) => { const t = comp().tracks.find(x => x.id === id); if (t) setTrack(id, { fx: { ...t.fx, ...patch } }, 'Change effect', 'fx') }
export function moveTrack(id: ID, before: number) {
  edit('Reorder layers', c => {
    const from = c.tracks.findIndex(t => t.id === id), tracks = [...c.tracks], [t] = tracks.splice(from, 1)
    tracks.splice(before > from ? before - 1 : before, 0, t)
    return tracks.every((x, i) => x === c.tracks[i]) ? c : { ...c, tracks }
  })
}
export async function mergeTracks(ids: ID[]) {
  settle()
  const c = comp()
  let pick = c.tracks.filter(t => ids.includes(t.id) && t.kind !== 'audio')
  if (pick.length === 1) { const i = c.tracks.indexOf(pick[0]); const below = c.tracks.slice(0, i).reverse().find(t => t.kind !== 'audio'); if (!below) { toast('There is no layer underneath to merge with.'); return } pick = [below, pick[0]] }
  if (pick.length < 2) return
  if (pick.some(t => t.locked)) { toast('Unlock the layers before merging them.'); return }
  const p = project(), sub: Comp = { ...c, tracks: pick.map((t, i) => (i ? t : { ...t, blend: 'normal' as const, clipping: false })) }, len = compLength(sub), out: Clip[] = []
  set({ busy: { label: 'Merging layers', progress: 0 } })
  try {
    const area = workArea(p)
    let lastSig = ''
    for (let f = 0; f < len; f++) {
      if (sub.tracks.every(t => !shownClip(t, f, len))) { lastSig = ''; continue }
      const sig = renderer.signature(p, sub, f)
      if (sig === lastSig) { out[out.length - 1].dur++; continue }
      lastSig = sig
      out.push(newClip('cel', f, 1, { celId: await flatten(p, sub, f, area), tf: identity(p.width / 2, p.height / 2) }))
      set({ busy: { label: 'Merging layers', progress: f / len } })
    }
  } finally { set({ busy: null }) }
  const base = pick[0], merged: Track = { ...newTrack('draw', base.name, out), visible: true }
  commit('Merge layers', setComp(project(), { ...c, tracks: c.tracks.filter(t => t === base || !pick.includes(t)).map(t => (t === base ? merged : t)) }))
  setActive(merged.id)
}
/** Renders a frame of a timeline into a new drawing, keeping artwork outside the canvas. */
export async function flatten(p: Project, c: Comp, f: number, area = workArea(p)): Promise<ID> {
  await renderer.prepare(p, c, f)
  const tmp = makeCanvas(area.w, area.h)
  renderer.comp(ctx2d(tmp), area.w, area.h, new DOMMatrix([1, 0, 0, 1, -area.x, -area.y]), p, c, f)
  const d = ctx2d(tmp).getImageData(0, 0, area.w, area.h).data
  let x0 = area.w, y0 = area.h, x1 = -1, y1 = -1
  for (let y = 0; y < area.h; y++) for (let x = 0, i = y * area.w * 4 + 3; x < area.w; x++, i += 4) if (d[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  const s = new Surface(undefined, area)
  if (x1 >= 0) { const r = { x: area.x + x0, y: area.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; s.ensure(r); s.ctx.drawImage(tmp, x0, y0, r.w, r.h, r.x, r.y, r.w, r.h) }
  return cels.create(s)
}

/* ---------- frames ---------- */
const blank = (dur = 1) => newClip('cel', 0, dur, { celId: cels.create(), tf: identity(project().width / 2, project().height / 2) })
function drawTrack(): Track | null {
  const t = activeTrack()
  if (!t || t.kind !== 'draw') { toast('Pick a drawing layer first.'); return null }
  if (t.locked) { toast(`"${t.name}" is locked.`); return null }
  return t
}
export function addFrame(where: 'after' | 'before' = 'after') {
  const t = drawTrack()
  if (!t) return
  settle()
  const f = get().frame, seg = syncAll() ? segAt(f) : (() => { const c = clipAt(t, f); return c ? { start: c.start, end: c.start + c.dur } : { start: f, end: f + 1 } })()
  // The very first frame of an empty layer goes under the playhead, not after it.
  const empty = !comp().tracks.some(x => x.kind !== 'audio' && x.clips.length)
  const at = empty ? 0 : where === 'after' ? seg.end : seg.start
  edit('Add frame', c => TL.insertClip(c, t.id, at, blank(), syncAll()))
  goTo(at)
  set({ frame: at })
}
/** The drawing to work on at the current frame, creating one if the spot is empty. Explains itself when that isn't possible. */
export function targetCel(create = true): { track: Track; clip: Clip; next: Project | null } | null {
  const t = activeTrack(), f = get().frame
  if (!t) return null
  if (t.kind !== 'draw') { toast(`"${t.name}" isn't a drawing layer. Select one, or add a new layer.`, 'info', { label: 'Add layer', run: () => addTrack() }); return null }
  if (t.locked) { toast(`"${t.name}" is locked.`, 'info', { label: 'Unlock', run: () => setTrack(t.id, { locked: false }, 'Unlock layer') }); return null }
  if (!t.visible) { toast(`"${t.name}" is hidden.`, 'info', { label: 'Show', run: () => setTrack(t.id, { visible: true }, 'Show layer') }); return null }
  const c = shownClip(t, f, length())
  if (c) {
    if (c.kind !== 'cel') { toast(c.kind === 'group' ? 'This spot holds a group. Open it to draw inside.' : 'This frame holds something other than a drawing.', 'info', c.kind === 'group' ? { label: 'Open group', run: () => openGroup(c.id) } : undefined); return null }
    if (c.tf.corners) { toast('This drawing is bent in perspective. Apply its transform to draw on it.', 'info', { label: 'Apply transform', run: () => void bakeTransform(c.id) }); return null }
    return { track: t, clip: c, next: null }
  }
  if (!create) return null
  const len = length(), any = comp().tracks.some(x => x.kind !== 'audio' && x.clips.length), seg = any && f < len ? segAt(f) : { start: f, end: f + 1 }
  const k = { ...blank(seg.end - seg.start), start: seg.start }
  return { track: t, clip: k, next: setComp(project(), mapTracks(comp(), x => (x.id === t.id ? { ...x, clips: [...x.clips, k].sort((a, b) => a.start - b.start) } : x))) }
}
/** Frames an operation applies to: the selected clips, or the picture on screen. */
function span(): { from: number; to: number; ids: Set<ID> | null } {
  const sel = get().selClips
  if (sel.length) {
    const all = comp().tracks.flatMap(t => t.clips.filter(c => sel.includes(c.id)))
    if (all.length) return { from: Math.min(...all.map(c => c.start)), to: Math.max(...all.map(c => c.start + c.dur)), ids: new Set(sel) }
  }
  const t = activeTrack(), c = !syncAll() && t ? clipAt(t, get().frame) : null, s = c ? { start: c.start, end: c.start + c.dur } : segAt()
  return { from: s.start, to: s.end, ids: null }
}
export function duplicateFrames(linked = false) {
  settle()
  const { from, to, ids } = span(), p = project()
  const k = new Copier(p.comps, id => cels.duplicateNow(id)), copy = linked ? (c: Clip) => ({ ...c, id: uid('c') }) : k.clip
  let c = comp()
  const free = ids && c.tracks.some(t => t.kind !== 'draw' && t.clips.some(x => ids.has(x.id)))
  if (free || (ids && !syncAll())) {
    const made: ID[] = []
    c = mapTracks(c, t => {
      const pick = t.clips.filter(x => ids!.has(x.id))
      if (!pick.length || t.locked) return t
      const s = pick[0].start, e = Math.max(...pick.map(x => x.start + x.dur))
      let r = t
      if (TL.isSequence(t)) r = TL.insertTime({ id: '', name: '', tracks: [t] }, e, e - s).tracks[0]
      for (const x of pick) { const n = copy(x); n.start = TL.isSequence(t) ? x.start + e - s : TL.fitStart(r, x.start + e - s, x.dur); made.push(n.id); r = { ...r, clips: [...r.clips, n].sort((a, b) => a.start - b.start) } }
      return r
    })
    commit('Duplicate', setComp({ ...p, comps: { ...p.comps, ...k.comps } }, c)); selectClips(made)
  } else {
    c = TL.duplicateTime(c, from, to, copy, only())
    commit('Duplicate frame', setComp({ ...p, comps: { ...p.comps, ...k.comps } }, c))
    set({ selClips: [], frame: to }); repaint()
  }
}
export function deleteFrames() {
  const { from, to, ids } = span()
  if (ids) {
    const t = comp().tracks.filter(x => x.clips.some(c => ids.has(c.id)))
    if (t.every(x => x.locked)) { toast('That layer is locked.'); return }
    edit(ids.size > 1 ? 'Delete clips' : 'Delete clip', c => TL.removeClips(c, ids, true))
  } else {
    if (from >= length()) return
    edit('Delete frame', c => TL.removeTime(c, from, to, only()))
  }
  set(s => ({ selClips: [], focus: 'none', frame: Math.max(0, Math.min(ids ? s.frame : from, length() - 1)) }))
  repaint()
}
export const hold = (delta: number) => {
  const sel = selectedClip()
  if (sel) edit('Change duration', c => TL.setDuration(c, sel.clip.id, sel.clip.dur + delta, sourceLeft(sel.clip)), { key: 'hold' + sel.clip.id })
  else { const s = segAt(); if (delta < 0 && s.end - s.start <= -delta) return; edit('Change frame duration', c => (delta < 0 ? TL.removeTime(c, s.end + delta, s.end, only()) : TL.changeHold(c, s.end - 1, delta, only())), { key: 'hold' }) }
}
export const setHold = (id: ID, dur: number) => { const f = findClip(comp(), id); if (f) edit('Change duration', c => TL.setDuration(c, id, dur, sourceLeft(f.clip)), { key: 'dur' + id }) }
/** Longest a clip can be before its source runs out. */
export function sourceLeft(c: Clip, p = project()): number {
  if (c.kind === 'audio' || c.kind === 'video') return Math.max(1, Math.ceil((p.media[c.mediaId!]?.duration ?? 0) * p.fps - c.offset))
  return Infinity
}
export async function clearFrame() {
  settle()
  const s = get()
  if (s.selection) return deletePixels()
  const t = targetCel(false)
  if (!t) return
  const surf = await cels.ensure(t.clip.celId!)
  if (!surf.empty) paint('Clear frame', t.clip.celId!, surf.rect, x => x.clear())
}
export function moveFrames(from: number, to: number, dest: number) { edit('Move frames', c => TL.moveTime(c, from, to, dest, only())); const n = dest > to ? dest - (to - from) : dest; set({ frame: n }); repaint() }

/* ---------- clips ---------- */
export const setClip = (id: ID, patch: Partial<Clip>, label: string, key?: string) => edit(label, c => patchClip(c, id, patch), { key: key && key + id, keep: true })
export function splitAt(ids?: ID[]) {
  const f = get().frame, p = project()
  const pick = ids ?? (get().selClips.length ? get().selClips : [activeTrack() && clipAt(activeTrack()!, f)?.id].filter(Boolean) as ID[])
  const hit = pick.filter(i => { const c = findClip(comp(), i)?.clip; return c && f > c.start && f < c.start + c.dur })
  if (!hit.length) { toast('Move the playhead inside the clip you want to split.'); return }
  settle()
  const k = new Copier(p.comps, id => cels.duplicateNow(id))
  commit('Split', setComp({ ...p, comps: { ...p.comps, ...k.comps } }, hit.reduce((c, i) => TL.splitClip(c, i, f, x => (x.kind === 'cel' ? k.clip(x) : { ...x, id: uid('c') })), comp())))
}
/** Trims the selected clip so that it starts or ends at the playhead. */
export function trimTo(edge: 'start' | 'end') {
  const s = selectedClip(), f = get().frame
  if (!s || f <= s.clip.start - (edge === 'end' ? 1 : 0) || f >= s.clip.start + s.clip.dur) { toast('Select one clip and place the playhead inside it.'); return }
  edit('Trim', c => (edge === 'start' ? TL.trimStart(c, s.clip.id, f) : TL.setDuration(c, s.clip.id, f - s.clip.start + 1)))
}
export function unlinkCel(id: ID) { const f = findClip(comp(), id); if (f?.clip.celId) setClip(id, { celId: cels.duplicateNow(f.clip.celId) }, 'Make drawing unique') }
export function isLinked(c: Clip) { return !!c.celId && Object.values(project().comps).some(x => x.tracks.some(t => t.clips.some(k => k.id !== c.id && k.celId === c.celId))) }

/* ---------- groups ---------- */
const groupClip = (cid: ID, start: number, dur: number) => newClip('group', start, dur, { compId: cid, loop: 'none', tf: identity(project().width / 2, project().height / 2) })
const groupName = () => { const used = new Set(Object.values(project().comps).map(c => c.name)); let n = 1; while (used.has(`Group ${n}`)) n++; return `Group ${n}` }
export function groupSelection() {
  settle()
  const s = get(), c = comp(), p = project()
  let r: TL.GroupResult | null = null
  if (s.selClips.length) r = TL.groupClips(c, new Set(s.selClips), groupName(), groupClip)
  else if (s.selTracks.length && s.focus === 'track') r = TL.groupTracks(c, new Set(s.selTracks), groupName(), length(), groupClip)
  else { const seg = segAt(), ids = visualTracks().filter(t => !t.locked).flatMap(t => t.clips.filter(k => k.start >= seg.start && k.start + k.dur <= seg.end).map(k => k.id)); if (ids.length) r = TL.groupClips(c, new Set(ids), groupName(), groupClip) }
  if (!r) { toast('Select frames, clips or layers to group (unlocked ones only).'); return }
  const comps = { ...p.comps, [r.group.id]: r.group, [c.id]: r.comp }
  commit('Group', { ...p, comps })
  const host = r.comp.tracks.find(t => t.clips.some(k => k.id === r!.clipId))
  selectClips([r.clipId], host?.id)
}
export function ungroup(id: ID) {
  const f = findClip(comp(), id), p = project()
  if (!f?.clip.compId) return
  settle()
  const sub = p.comps[f.clip.compId], len = compLength(sub), g = f.clip, M = matrixOf(g.tf), moved = !isIdentity(g.tf)
  const lay = (t: Track): Clip[] => {
    const out: Clip[] = [], passes = g.loop === 'loop' ? Math.ceil((g.dur + g.offset) / len) : 1
    for (let n = 0; n < passes; n++) for (const k of t.clips) {
      const s = k.start + n * len - g.offset, a = Math.max(0, s), e = Math.min(g.dur, s + k.dur)
      if (e <= a) continue
      const timed = k.kind === 'audio' || k.kind === 'video' || k.kind === 'group'
      out.push({ ...k, id: uid('c'), start: g.start + a, dur: e - a, offset: timed ? k.offset + a - s : k.offset, opacity: k.opacity * g.opacity, tf: moved && k.kind !== 'audio' ? { ...decompose(M.multiply(matrixOf(k.tf)), k.tf.ax, k.tf.ay), corners: k.tf.corners } : k.tf })
    }
    return out
  }
  const c = comp(), i = c.tracks.indexOf(f.track), rest = f.track.clips.filter(k => k.id !== id)
  let tracks = [...c.tracks]
  if (sub.tracks.length === 1 && f.track.kind === 'draw' && sub.tracks[0].kind === 'draw') tracks[i] = { ...f.track, clips: [...rest, ...lay(sub.tracks[0])].sort((a, b) => a.start - b.start) }
  else {
    const add = sub.tracks.map(t => ({ ...t, id: uid('t'), clips: lay(t) })).filter(t => t.clips.length)
    tracks = [...tracks.slice(0, i), ...(rest.length ? [{ ...f.track, clips: rest }] : []), ...add, ...tracks.slice(i + 1)]
  }
  commit('Ungroup', setComp(p, { ...c, tracks })); selectClips([])
}
export function renameGroup(id: ID, name: string) { const p = project(), c = p.comps[id]; if (c && name.trim()) commit('Rename group', setComp(p, { ...c, name: name.trim() })) }
/** Repeats a group n times by looping it. */
export function repeatGroup(clipId: ID, times: number) {
  const f = findClip(comp(), clipId)
  if (!f?.clip.compId) return
  const len = compLength(project().comps[f.clip.compId])
  edit('Repeat group', c => TL.setDuration(patchClip(c, clipId, { loop: 'loop' }), clipId, len * times - f.clip.offset))
}
/** Moves clips into an existing group, keeping them on the same moment. */
export function moveIntoGroup(ids: ID[], groupClipId: ID) {
  const p = project(), c = comp(), g = findClip(c, groupClipId)?.clip
  if (!g?.compId || ids.includes(groupClipId)) return
  const sub = p.comps[g.compId], add: Track[] = []
  for (const t of c.tracks) { const pick = t.clips.filter(k => ids.includes(k.id)); if (pick.length && !t.locked) add.push({ ...t, id: uid('t'), clips: pick.map(k => ({ ...k, start: Math.max(0, k.start - g.start + g.offset) })) }) }
  if (!add.length) return
  settle()
  commit('Move into group', { ...p, comps: { ...p.comps, [sub.id]: { ...sub, tracks: [...sub.tracks, ...add] }, [c.id]: TL.removeClips(c, new Set(ids), false) } })
  selectClips([groupClipId])
}

/* ---------- transforms ---------- */
export const setTf = (id: ID, tf: Transform, label = 'Transform') => edit(label, c => patchClip(c, id, { tf }), { keep: true, key: 'tf' + id })
/** Turns a clip's placement into pixels, so it can be drawn on directly. Also converts text and images to drawings. */
export async function bakeTransform(id: ID) {
  settle()
  const f = findClip(comp(), id), p = project()
  if (!f || f.track.locked) return
  const label = f.clip.kind === 'text' ? 'Convert text to drawing' : f.clip.kind === 'cel' ? 'Apply transform' : 'Convert to drawing'
  if (f.clip.kind === 'group' || f.clip.kind === 'video') {
    const sub: Comp = { id: 'x', name: '', tracks: [{ ...newTrack('draw', ''), clips: [f.clip] }] }, out: Clip[] = []
    let last = ''
    set({ busy: { label: 'Converting to drawings', progress: 0 } })
    try {
      for (let t = f.clip.start; t < f.clip.start + f.clip.dur; t++) {
        const sig = renderer.signature(p, sub, t)
        if (sig === last) out[out.length - 1].dur++
        else { last = sig; out.push(newClip('cel', t, 1, { celId: await flatten(p, sub, t), tf: identity(p.width / 2, p.height / 2) })) }
        set({ busy: { label: 'Converting to drawings', progress: (t - f.clip.start) / f.clip.dur } })
      }
    } finally { set({ busy: null }) }
    edit('Convert to drawings', c => mapTracks(c, t => (t.id === f.track.id ? { ...t, kind: 'draw', clips: [...t.clips.filter(k => k.id !== id), ...out].sort((a, b) => a.start - b.start) } : t)))
    return
  }
  const cel = await flatten(p, { id: 'x', name: '', tracks: [{ ...newTrack('draw', ''), clips: [{ ...f.clip, opacity: 1 }] }] }, f.clip.start)
  edit(label, c => mapTracks(c, t => (t.id === f.track.id ? { ...t, kind: 'draw', clips: t.clips.map(k => (k.id === id ? { ...k, kind: 'cel', celId: cel, mediaId: undefined, text: undefined, offset: 0, tf: identity(p.width / 2, p.height / 2) } : k)) } : t)))
}

/* ---------- media ---------- */
const place = (p: Project, w: number, h: number, fit: boolean, at?: { x: number; y: number }): Transform => {
  const k = fit ? Math.min(p.width / w, p.height / h) : Math.min(1, (p.width * 0.9) / w, (p.height * 0.9) / h), cx = at?.x ?? p.width / 2, cy = at?.y ?? p.height / 2
  return { x: cx - w / 2, y: cy - h / 2, sx: k, sy: k, rot: 0, ax: w / 2, ay: h / 2 }
}
export async function importFiles(files: File[], at?: { x: number; y: number }) {
  for (const f of files) {
    const type = fileType(f)
    if (!type) { toast(`"${f.name}" isn't an image, video or audio file.`, 'error'); continue }
    set({ busy: { label: `Importing ${f.name}`, progress: null } })
    try {
      const m = await media.add(f, f.name.replace(/\.[^.]+$/, ''), type)
      await DB.putMedia(m.id, f)
      placeMedia(m, at)
    } catch (e) { toast(e instanceof Error ? e.message : `"${f.name}" could not be imported.`, 'error') } finally { set({ busy: null }) }
  }
}
export function placeMedia(m: MediaMeta, at?: { x: number; y: number }, start = get().frame) {
  settle()
  const p = project(), c = comp(), len = length()
  const dur = m.type === 'image' ? Math.max(1, start < len ? len - start : segAt().end - segAt().start) : Math.max(1, Math.round(m.duration! * p.fps))
  const clip = newClip(m.type, start, dur, { mediaId: m.id, name: m.name, ...(m.type === 'audio' ? {} : { tf: place(p, m.width!, m.height!, m.type === 'video', at) }) })
  const t = newTrack(m.type, m.name.slice(0, 40) || nextName(m.type), [clip])
  // Video goes to the bottom, where it works as footage to draw over.
  const n = m.type === 'video' ? { ...c, tracks: [t, ...c.tracks] } : withTrack(c, t), was = activeTrack()?.id
  commit(`Import ${m.type}`, setComp({ ...p, media: { ...p.media, [m.id]: m } }, n))
  selectClips([clip.id], t.id)
  if (m.type === 'video' && was) set(s => ({ active: { ...s.active, [c.id]: was } }))
  if (m.type === 'image') set({ tool: 'move' })
}
export async function addAudio(blob: Blob, name: string, start = get().frame) {
  const m = await media.add(blob, name, 'audio')
  await DB.putMedia(m.id, blob); placeMedia(m, undefined, start)
}
export async function addText(x: number, y: number) {
  const p = project(), r = prefs(), len = length(), f = get().frame
  const text = { value: 'Text', font: r.text.font, size: Math.round(r.text.size * Math.max(0.2, Math.min(p.width, p.height) / 1080)), weight: r.text.weight, italic: r.text.italic, align: r.text.align, color: r.color, spacing: r.text.spacing, lineHeight: 1.2, background: null, padding: 8 }
  await loadFont(text)
  const b = layoutText(text), clip = newClip('text', f, f < len ? len - f : 1, { text, tf: { ...identity(b.w / 2, b.h / 2), x: x - 8, y: y - b.h / 2 } }), t = newTrack('text', nextName('text'), [clip])
  edit('Add text', c => withTrack(c, t)); selectClips([clip.id], t.id); set({ tool: 'move', textEdit: clip.id })
}
export function setText(id: ID, patch: Partial<NonNullable<Clip['text']>>, key = 'text') {
  const f = findClip(comp(), id)
  if (!f?.clip.text) return
  const text = { ...f.clip.text, ...patch }, a = layoutText(f.clip.text), b = layoutText(text)
  setClip(id, { text, tf: { ...f.clip.tf, x: f.clip.tf.x + (a.w - b.w) / 2 * 0, ax: b.w / 2, ay: b.h / 2 } }, 'Edit text', key)
  void loadFont(text).then(() => { frames.clear(); repaint() })
}

/* ---------- clipboard ---------- */
type Clipboard = { type: 'pixels'; canvas: OffscreenCanvas; x: number; y: number } | { type: 'clips'; bundle: Bundle; from: number }
let clipboard: Clipboard | null = null
export const hasClipboard = () => clipboard
export async function selectedPixels(): Promise<{ canvas: OffscreenCanvas; x: number; y: number } | null> {
  const s = get().selection, t = activeTrack(), c = t && shownClip(t, get().frame, length())
  if (!s || !c || c.kind === 'audio') return null
  const p = project(), sub: Comp = { id: 'x', name: '', tracks: [{ ...newTrack('draw', ''), clips: [c] }] }
  await renderer.prepare(p, sub, get().frame)
  const out = makeCanvas(s.w, s.h), g = ctx2d(out)
  renderer.comp(g, s.w, s.h, new DOMMatrix([1, 0, 0, 1, -s.x, -s.y]), p, sub, get().frame)
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(s.canvas, 0, 0)
  return { canvas: out, x: s.x, y: s.y }
}
export async function copy() {
  settle()
  const px = await selectedPixels()
  if (px) {
    clipboard = { type: 'pixels', ...px }
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': px.canvas.convertToBlob({ type: 'image/png' }) })]) } catch { /* the system clipboard is optional */ }
    toast('Copied selection'); return
  }
  const { from, to, ids } = span(), c = comp(), items: Bundle['clips'] = []
  c.tracks.forEach((t, lane) => { if (!ids && !syncAll() && t !== activeTrack()) return; for (const k of t.clips) if (ids ? ids.has(k.id) : t.kind !== 'audio' && k.start >= from && k.start + k.dur <= to) items.push({ clip: { ...k, start: k.start - from }, lane, kind: t.kind }) })
  if (!items.length) { toast('There is nothing here to copy.'); return }
  clipboard = { type: 'clips', bundle: await makeBundle(project(), cels, items), from }
  toast(items.length > 1 ? `Copied ${items.length} clips` : 'Copied')
}
export async function cut() { await copy(); if (get().selection) await deletePixels('Cut selection'); else deleteFrames() }
export async function paste() {
  settle()
  if (!clipboard) { toast('Nothing copied yet.'); return }
  if (clipboard.type === 'pixels') return pastePixels(clipboard.canvas, clipboard.x, clipboard.y)
  pasteBundle(clipboard.bundle, 'Paste')
}
export async function pastePixels(src: OffscreenCanvas | ImageBitmap, x: number, y: number, label = 'Paste') {
  const t = targetCel()
  if (!t) return
  await cels.ensure(t.clip.celId!)
  const inv = matrixOf(t.clip.tf).inverse(), r: Rect = { x, y, w: src.width, h: src.height }
  const q = isIdentity(t.clip.tf) ? r : { x: Math.floor(x + inv.e) - 4, y: Math.floor(y + inv.f) - 4, w: r.w + 8, h: r.h + 8 }
  const area = isIdentity(t.clip.tf) ? q : boxOf(inv, r)
  paint(label, t.clip.celId!, area, s => { s.home(); s.ctx.transform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f); s.ctx.drawImage(src, x, y) }, t.next ?? undefined)
}
const boxOf = (m: DOMMatrix, r: Rect): Rect => {
  const p = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f])
  const x = Math.floor(Math.min(...p.map(q => q[0]))) - 1, y = Math.floor(Math.min(...p.map(q => q[1]))) - 1
  return { x, y, w: Math.ceil(Math.max(...p.map(q => q[0]))) + 1 - x, h: Math.ceil(Math.max(...p.map(q => q[1]))) + 1 - y }
}
export function pasteBundle(b: Bundle, label: string) {
  settle()
  const put = placeBundle(b, cels), p0 = project(), f = get().frame, lanes = [...new Set(put.clips.map(i => i.lane))].sort((a, z) => a - z)
  let c = comp()
  const made: ID[] = [], len = Math.max(...put.clips.map(i => i.clip.start + i.clip.dur)), act = activeTrack()
  const drawOnly = put.clips.every(i => i.kind === 'draw')
  if (drawOnly && act?.kind === 'draw' && !act.locked) {
    // Frames go in after the current picture, on the active layer and the ones above it.
    const seg = syncAll() ? segAt() : (() => { const k = clipAt(act, f); return k ? { start: k.start, end: k.start + k.dur } : { start: f, end: f } })()
    const at = compLength(c) === 1 && !c.tracks.some(t => t.clips.length) ? 0 : Math.max(seg.end, 0)
    let above = c.tracks.slice(c.tracks.indexOf(act)).filter(t => t.kind === 'draw' && !t.locked)
    for (let n = above.length; n < lanes.length; n++) { const t = newTrack('draw', nextName('draw', c)); c = { ...c, tracks: [...c.tracks, t] }; above = [...above, t] }
    c = TL.insertTime(c, at, len, syncAll() ? null : act.id)
    if (!syncAll()) for (const t of above.slice(1, lanes.length)) c = TL.insertTime(c, at, len, t.id)
    c = mapTracks(c, t => { const i = above.findIndex(x => x.id === t.id); if (i < 0 || i >= lanes.length) return t; const add = put.clips.filter(x => x.lane === lanes[i]).map(x => ({ ...x.clip, start: x.clip.start + at })); made.push(...add.map(x => x.id)); return { ...t, clips: [...t.clips, ...add].sort((a, z) => a.start - z.start) } })
    commit(label, setComp({ ...p0, comps: { ...p0.comps, ...put.comps }, media: { ...p0.media, ...put.media } }, c))
    set({ frame: at, selClips: made }); repaint(); return
  }
  for (const l of lanes) {
    const its = put.clips.filter(i => i.lane === l), t = newTrack(its[0].kind as TrackKind, its[0].clip.name ?? put.comps[its[0].clip.compId ?? '']?.name ?? nextName(its[0].kind as TrackKind, c), its.map(i => ({ ...i.clip, start: i.clip.start + f })))
    made.push(...t.clips.map(k => k.id)); c = withTrack(c, t)
  }
  commit(label, setComp({ ...p0, comps: { ...p0.comps, ...put.comps }, media: { ...p0.media, ...put.media } }, c)); selectClips(made)
}
export async function deletePixels(label = 'Delete selection') {
  settle()
  const s = get().selection, t = targetCel(false)
  if (!s || !t) return
  await cels.ensure(t.clip.celId!)
  const inv = matrixOf(t.clip.tf).inverse()
  paint(label, t.clip.celId!, boxOf(inv, s), x => { x.home(); x.ctx.transform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f); x.ctx.globalCompositeOperation = 'destination-out'; x.ctx.drawImage(s.canvas, s.x, s.y) })
}

/* ---------- project settings ---------- */
const isBackdrop = (t: Track) => t.kind === 'image' && t.locked && t.name === 'Background'
export const backdrop = () => project().comps[project().rootId].tracks.find(isBackdrop) ?? null
/** Puts a picture behind everything for the whole animation, or removes it. */
export async function setBackdrop(blob: Blob | null) {
  settle()
  let m: MediaMeta | null = null
  if (blob) { m = await media.add(blob, 'Background', 'image'); await DB.putMedia(m.id, blob) }
  const p = project(), root = p.comps[p.rootId], tracks = root.tracks.filter(t => !isBackdrop(t))
  if (!m && tracks.length === root.tracks.length) return
  if (m) {
    const k = Math.max(p.width / m.width!, p.height / m.height!), w = m.width!, h = m.height!
    tracks.unshift({ ...newTrack('image', 'Background', [newClip('image', 0, 1, { mediaId: m.id, tf: { x: (p.width - w) / 2, y: (p.height - h) / 2, sx: k, sy: k, rot: 0, ax: w / 2, ay: h / 2 } })]), locked: true, holdLast: true })
  }
  const act = activeTrack()?.id
  commit('Change background', setComp({ ...p, ...(m ? { media: { ...p.media, [m.id]: m } } : {}) }, { ...root, tracks }))
  if (act) set(s => ({ active: { ...s.active, [root.id]: act } }))
}
export function setProject(patch: Partial<Project>, label = 'Change project settings', key?: string) { commit(label, { ...project(), ...patch }, { key }) }
/** Changing the frame rate keeps drawings on their frames; sound and video keep their real-time length. */
export function setFps(fps: number) {
  const p = project(), k = fps / p.fps
  if (k === 1) return
  settle()
  const comps = Object.fromEntries(Object.entries(p.comps).map(([id, c]) => [id, mapTracks(c, t => (t.clips.some(x => x.kind === 'audio' || x.kind === 'video')
    ? { ...t, clips: t.clips.map(x => { if (x.kind !== 'audio' && x.kind !== 'video') return x; const s = Math.round(x.start * k), e = Math.max(s + 1, Math.round((x.start + x.dur) * k)); return { ...x, start: s, dur: e - s, offset: x.offset * k, fadeIn: (x.fadeIn ?? 0) * k, fadeOut: (x.fadeOut ?? 0) * k } }) } : t))]))
  commit('Change frame rate', { ...p, fps, comps }); refreshPlay()
}
export function resizeCanvas(w: number, h: number, scale: boolean) {
  settle()
  const p = project(), sx = w / p.width, sy = h / p.height, dx = (w - p.width) / 2, dy = (h - p.height) / 2, K = new DOMMatrix(scale ? [sx, 0, 0, sy, 0, 0] : [1, 0, 0, 1, dx, dy])
  const root = mapTracks(p.comps[p.rootId], t => (t.kind === 'audio' ? t : { ...t, clips: t.clips.map(c => ({ ...c, tf: { ...decompose(K.multiply(matrixOf(c.tf)), c.tf.ax, c.tf.ay), corners: c.tf.corners } })) }))
  // Nested groups keep their own space; they are scaled once, where the root places them.
  commit('Resize canvas', setComp({ ...p, width: w, height: h }, root)); cels.limit = workArea()
}
export const trackLength = trackEnd
export const usedMedia = () => collectRefs(project()).media
export const setWorkspace = (w: 'classic' | 'studio') => { settle(); setPrefs({ workspace: w }); repaint() }
