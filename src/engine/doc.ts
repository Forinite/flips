import { Clip, ClipKind, Comp, ID, Project, Track, TrackKind, identity, uid } from './types'

export const newTrack = (kind: TrackKind, name: string, clips: Clip[] = []): Track => ({
  id: uid('t'), kind, name, visible: true, locked: false, muted: false, opacity: 1, blend: 'normal',
  clipping: false, alphaLock: false, holdLast: false, collapsed: false, fx: {}, clips,
})
export const newClip = (kind: ClipKind, start: number, dur: number, extra: Partial<Clip> = {}): Clip => ({
  id: uid('c'), kind, start, dur, tf: identity(), opacity: 1, offset: 0, volume: 1, ...extra,
})

export interface NewProjectOptions {
  name: string; width: number; height: number; fps: number
  background: { color: string; transparent: boolean }
  description?: string
}
export function newProject(o: NewProjectOptions): Project {
  const rootId = uid('g')
  return {
    id: uid('p'), name: o.name, description: o.description ?? '', width: o.width, height: o.height, fps: o.fps,
    background: { ...o.background, visible: true }, rootId,
    comps: { [rootId]: { id: rootId, name: 'Main animation', tracks: [newTrack('draw', 'Layer 1')] } },
    media: {}, refs: [], palette: [], pixelArt: Math.max(o.width, o.height) <= 256, created: Date.now(),
    guides: {
      grid: false, gridSize: 80, gridOpacity: 0.35, center: false, snap: true, visible: true, h: [], v: [],
      perspective: 0, perspectiveSnap: false,
      vanish: [{ x: o.width / 2, y: o.height * 0.4 }, { x: -o.width * 0.3, y: o.height * 0.4 }, { x: o.width / 2, y: o.height * 2 }],
    },
  }
}

/** Immutable replacement helpers: untouched comps, tracks and clips keep their identity (undo and caches rely on it). */
export const setComp = (p: Project, c: Comp): Project => ({ ...p, comps: { ...p.comps, [c.id]: c } })
export const mapTracks = (c: Comp, f: (t: Track) => Track): Comp => {
  let changed = false
  const tracks = c.tracks.map(t => { const r = f(t); if (r !== t) changed = true; return r })
  return changed ? { ...c, tracks } : c
}
export const patchTrack = (c: Comp, id: ID, patch: Partial<Track>): Comp =>
  mapTracks(c, t => (t.id === id ? { ...t, ...patch } : t))
export const patchClip = (c: Comp, id: ID, patch: Partial<Clip>): Comp =>
  mapTracks(c, t => t.clips.some(k => k.id === id)
    ? { ...t, clips: t.clips.map(k => (k.id === id ? { ...k, ...patch } : k)) } : t)

export const findClip = (c: Comp, id: ID): { track: Track; clip: Clip } | null => {
  for (const track of c.tracks) { const clip = track.clips.find(k => k.id === id); if (clip) return { track, clip } }
  return null
}

/** Binary search for the clip covering frame t. */
export function clipAt(track: Track, t: number): Clip | null {
  const a = track.clips
  let lo = 0, hi = a.length - 1
  while (lo <= hi) {
    const m = (lo + hi) >> 1, c = a[m]
    if (t < c.start) hi = m - 1
    else if (t >= c.start + c.dur) lo = m + 1
    else return c
  }
  return null
}
export const trackEnd = (t: Track) => { const c = t.clips[t.clips.length - 1]; return c ? c.start + c.dur : 0 }

const lenCache = new WeakMap<Comp, number>()
/** Scene length: the furthest visual clip; audio only counts when nothing else exists. */
export function compLength(c: Comp): number {
  let v = lenCache.get(c)
  if (v === undefined) {
    let vis = 0, aud = 0
    for (const t of c.tracks) { const e = trackEnd(t); if (t.kind === 'audio') aud = Math.max(aud, e); else vis = Math.max(vis, e) }
    v = Math.max(1, vis || aud); lenCache.set(c, v)
  }
  return v
}

/** The clip a track shows at t, honouring "hold last drawing". */
export function shownClip(track: Track, t: number, compLen: number): Clip | null {
  const c = clipAt(track, t)
  if (c || !track.holdLast || t >= compLen) return c
  const last = track.clips[track.clips.length - 1]
  return last && t >= last.start + last.dur ? last : null
}

/** Map a parent frame to a group's local frame; null when nothing should be shown. */
export function groupTime(clip: Clip, t: number, len: number): number | null {
  const l = t - clip.start + clip.offset
  if (l < 0) return null
  if (l < len) return l
  if (clip.loop === 'loop') return l % len
  if (clip.loop === 'hold') return len - 1
  return null
}

export interface Refs { cels: Set<ID>; comps: Set<ID>; media: Set<ID> }
export function collectRefs(p: Project, into: Refs = { cels: new Set(), comps: new Set(), media: new Set() }): Refs {
  const visit = (id: ID) => {
    if (into.comps.has(id) || !p.comps[id]) return
    into.comps.add(id)
    for (const t of p.comps[id].tracks) for (const c of t.clips) {
      if (c.celId) into.cels.add(c.celId)
      if (c.mediaId) into.media.add(c.mediaId)
      if (c.compId) visit(c.compId)
    }
  }
  visit(p.rootId)
  for (const r of p.refs) if (r.mediaId) into.media.add(r.mediaId)
  return into
}

/** True when putting `child` inside `host` would make a group contain itself. */
export function wouldCycle(p: Project, host: ID, child: ID): boolean {
  if (host === child) return true
  const seen = new Set<ID>()
  const visit = (id: ID): boolean => {
    if (id === host) return true
    if (seen.has(id)) return false
    seen.add(id)
    return !!p.comps[id]?.tracks.some(t => t.clips.some(c => c.compId && visit(c.compId)))
  }
  return visit(child)
}
