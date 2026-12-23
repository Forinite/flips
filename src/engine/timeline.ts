/** Pure timeline editing. Every function takes a Comp and returns a new one. */
import { Clip, Comp, ID, Track, uid } from './types'
import { clipAt, mapTracks, newTrack, trackEnd } from './doc'

const sorted = (clips: Clip[]) => [...clips].sort((a, b) => a.start - b.start)
const end = (c: Clip) => c.start + c.dur
const withClips = (t: Track, clips: Clip[]): Track => ({ ...t, clips: sorted(clips) })
/** Frame-like tracks behave as a sequence: edits ripple. Media tracks place clips freely. */
export const isSequence = (t: Track) => t.kind === 'draw'

/** Joins neighbours that are the same drawing, so a hold cut in half by an edit becomes one hold again. */
export function coalesce(t: Track): Track {
  const out: Clip[] = []
  let changed = false
  for (const c of t.clips) {
    const p = out[out.length - 1]
    if (p && c.kind === 'cel' && p.kind === 'cel' && p.celId === c.celId && end(p) === c.start &&
      JSON.stringify(p.tf) === JSON.stringify(c.tf) && p.opacity === c.opacity && !!p.hidden === !!c.hidden) {
      out[out.length - 1] = { ...p, dur: p.dur + c.dur }; changed = true
    } else out.push(c)
  }
  return changed ? { ...t, clips: out } : t
}

/** Cuts any clip crossing frame `at` in two. Both halves keep pointing at the same source. */
export function cutTrack(t: Track, at: number): Track {
  const i = t.clips.findIndex(c => c.start < at && end(c) > at)
  if (i < 0) return t
  const c = t.clips[i]
  const head = { ...c, dur: at - c.start, fadeOut: 0 }
  const tail = { ...c, id: uid('c'), start: at, dur: end(c) - at, fadeIn: 0, offset: c.kind === 'cel' || c.kind === 'text' || c.kind === 'image' ? c.offset : c.offset + at - c.start }
  return { ...t, clips: [...t.clips.slice(0, i), head, tail, ...t.clips.slice(i + 1)] }
}

const affects = (t: Track, only: ID | null) => !t.locked && t.kind !== 'audio' && (only ? t.id === only : true)

/** Opens n frames of time at `at`. Holds that span the point simply get longer. */
export function insertTime(c: Comp, at: number, n: number, only: ID | null = null, splitTrack: ID | null = null): Comp {
  return mapTracks(c, t0 => {
    if (!affects(t0, only)) return t0
    const t = t0.id === splitTrack ? cutTrack(t0, at) : t0
    if (!t.clips.length || trackEnd(t) <= at) return t
    return { ...t, clips: t.clips.map(k => k.start >= at ? { ...k, start: k.start + n } : end(k) > at ? { ...k, dur: k.dur + n } : k) }
  })
}

/** Inserts a clip on one track at `at`, making room for it; with `all`, every layer shifts together. */
export function insertClip(c: Comp, trackId: ID, at: number, clip: Clip, all: boolean): Comp {
  const r = insertTime(c, at, clip.dur, all ? null : trackId, trackId)
  return mapTracks(r, t => t.id === trackId ? withClips(t, [...t.clips, { ...clip, start: at }]) : t)
}

/** Removes the time range [from, to) and closes the gap. */
export function removeTime(c: Comp, from: number, to: number, only: ID | null = null): Comp {
  const n = to - from
  return mapTracks(c, t => {
    if (!affects(t, only) || trackEnd(t) <= from) return t
    const clips: Clip[] = []
    for (const k of t.clips) {
      const s = k.start, e = end(k)
      if (e <= from) clips.push(k)
      else if (s >= to) clips.push({ ...k, start: s - n })
      else {
        const dur = k.dur - (Math.min(e, to) - Math.max(s, from))
        if (dur > 0) clips.push({ ...k, start: Math.min(s, from), dur, offset: s >= from && k.kind !== 'cel' && k.kind !== 'text' && k.kind !== 'image' ? k.offset + to - s : k.offset })
      }
    }
    return coalesce({ ...t, clips })
  })
}

/** Lengthens (or shortens) whatever is on screen at frame t by delta. */
export function changeHold(c: Comp, t: number, delta: number, only: ID | null = null): Comp {
  if (delta > 0) {
    return mapTracks(c, tr => {
      if (!affects(tr, only)) return tr
      const hit = clipAt(tr, t)
      if (!hit && trackEnd(tr) <= t) return tr
      return { ...tr, clips: tr.clips.map(k => k === hit ? { ...k, dur: k.dur + delta } : k.start > t ? { ...k, start: k.start + delta } : k) }
    })
  }
  return delta < 0 ? removeTime(c, t + 1, t + 1 - delta, only) : c
}

/** Copies the exposures inside [from, to) and inserts them straight after. `copy` decides how content is duplicated. */
export function duplicateTime(c: Comp, from: number, to: number, copy: (k: Clip) => Clip, only: ID | null = null): Comp {
  const n = to - from
  return mapTracks(c, t0 => {
    if (!affects(t0, only) || trackEnd(t0) <= from) return t0
    const whole = new Set(t0.clips.filter(k => k.start >= from && end(k) <= to))
    const t = cutTrack(cutTrack(t0, from), to), clips: Clip[] = []
    for (const k of t.clips) {
      if (k.start < from) { clips.push(k); continue }
      if (k.start >= to) { clips.push({ ...k, start: k.start + n }); continue }
      // Part of a longer hold keeps pointing at the same drawing, so it joins up again below.
      clips.push(k, { ...(whole.has(k) ? copy(k) : { ...k, id: uid('c') }), start: k.start + n })
    }
    return coalesce(withClips(t, clips))
  })
}

/** Moves the range [from, to) so that it starts where frame `dest` currently is. */
export function moveTime(c: Comp, from: number, to: number, dest: number, only: ID | null = null): Comp {
  if (dest >= from && dest <= to) return c
  const n = to - from
  return mapTracks(c, t0 => {
    if (!affects(t0, only) || !t0.clips.length) return t0
    const t = cutTrack(cutTrack(cutTrack(t0, from), to), dest)
    const clips = t.clips.map(k => {
      const s = k.start
      if (s >= from && s < to) return { ...k, start: s + (dest > to ? dest - to : dest - from) }
      if (dest > to && s >= to && s < dest) return { ...k, start: s - n }
      if (dest < from && s >= dest && s < from) return { ...k, start: s + n }
      return k
    })
    return coalesce(withClips(t, clips))
  })
}

/** Distinct pictures across the visual tracks: [start, end) pairs between every change. */
export function segments(c: Comp, len: number): { start: number; end: number }[] {
  const cuts = new Set<number>([0, len])
  for (const t of c.tracks) if (t.kind !== 'audio') for (const k of t.clips) {
    if (k.kind === 'group' || k.kind === 'video') { for (let f = k.start; f <= Math.min(len, end(k)); f++) cuts.add(f); continue }
    cuts.add(k.start); cuts.add(end(k))
  }
  const a = [...cuts].filter(x => x <= len).sort((x, y) => x - y)
  const out: { start: number; end: number }[] = []
  for (let i = 0; i < a.length - 1; i++) out.push({ start: a[i], end: a[i + 1] })
  return out
}

export function removeClips(c: Comp, ids: Set<ID>, ripple: boolean): Comp {
  return mapTracks(c, t => {
    if (t.locked || !t.clips.some(k => ids.has(k.id))) return t
    let shift = 0
    const clips: Clip[] = []
    for (const k of t.clips) {
      if (ids.has(k.id)) { if (ripple && isSequence(t)) shift += k.dur }
      else clips.push(shift ? { ...k, start: k.start - shift } : k)
    }
    return { ...t, clips }
  })
}

/** Sets a clip's exposure. Sequence tracks ripple; free tracks stop at their neighbour. */
export function setDuration(c: Comp, id: ID, dur: number, maxDur = Infinity): Comp {
  return mapTracks(c, t => {
    const i = t.clips.findIndex(k => k.id === id)
    if (i < 0 || t.locked) return t
    const k = t.clips[i]
    let d = Math.max(1, Math.min(Math.round(dur), maxDur))
    if (isSequence(t)) {
      const delta = d - k.dur
      return delta ? { ...t, clips: t.clips.map((x, j) => j === i ? { ...x, dur: d } : j > i ? { ...x, start: x.start + delta } : x) } : t
    }
    const next = t.clips[i + 1]
    if (next) d = Math.min(d, next.start - k.start)
    return d === k.dur ? t : { ...t, clips: t.clips.map(x => x.id === id ? { ...x, dur: d } : x) }
  })
}

/** Moves the left edge of a clip, trimming (or restoring) the start of its source. */
export function trimStart(c: Comp, id: ID, start: number): Comp {
  return mapTracks(c, t => {
    const i = t.clips.findIndex(k => k.id === id)
    if (i < 0 || t.locked) return t
    const k = t.clips[i], prev = t.clips[i - 1]
    const timed = k.kind === 'audio' || k.kind === 'video' || k.kind === 'group'
    let s = Math.max(prev ? end(prev) : 0, Math.min(Math.round(start), end(k) - 1))
    if (timed) s = Math.max(s, Math.ceil(k.start - k.offset))
    if (s === k.start) return t
    return { ...t, clips: t.clips.map(x => x.id === id ? { ...x, start: s, dur: end(k) - s, offset: timed ? k.offset + s - k.start : k.offset } : x) }
  })
}

/** Nearest start ≥ 0 where a clip of `dur` fits without overlapping. */
export function fitStart(t: Track, start: number, dur: number, ignore?: Set<ID>): number {
  const others = t.clips.filter(k => !ignore?.has(k.id))
  const ok = (s: number) => s >= 0 && !others.some(k => s < end(k) && s + dur > k.start)
  const want = Math.max(0, Math.round(start))
  if (ok(want)) return want
  const cand = [0, ...others.map(end), ...others.map(k => k.start - dur)].filter(ok)
  return cand.reduce((b, s) => Math.abs(s - want) < Math.abs(b - want) ? s : b, trackEnd({ ...t, clips: others }))
}

/** Drags clips by dt frames (and optionally onto another track). */
export function moveClips(c: Comp, ids: Set<ID>, dt: number, toTrack: ID | null = null): Comp {
  const src = c.tracks.find(t => t.clips.some(k => ids.has(k.id)))
  const target = toTrack ? c.tracks.find(t => t.id === toTrack) : null
  if (target && src && target !== src) {
    if (target.locked || src.locked || (target.kind === 'audio') !== (src.kind === 'audio')) return c
    const moving = src.clips.filter(k => ids.has(k.id))
    const rest = removeClips(c, new Set(moving.map(k => k.id)), true)
    let tgt = rest.tracks.find(t => t.id === target.id)!
    for (const k of moving) {
      const s = Math.max(0, k.start + dt)
      if (isSequence(tgt) && clipAt(tgt, s)) {
        const at = snapBoundary(tgt, s)
        tgt = withClips(tgt, [...tgt.clips.map(x => x.start >= at ? { ...x, start: x.start + k.dur } : x), { ...k, start: at }])
      } else tgt = withClips(tgt, [...tgt.clips, { ...k, start: fitStart(tgt, s, k.dur) }])
    }
    return mapTracks(rest, t => t.id === tgt.id ? tgt : t)
  }
  return mapTracks(c, t => {
    const moving = t.clips.filter(k => ids.has(k.id))
    if (!moving.length || t.locked || !dt) return t
    if (isSequence(t)) {
      const from = moving[0].start, to = end(moving[moving.length - 1])
      const contiguous = moving.reduce((s, k) => s + k.dur, 0) === to - from
      if (contiguous) {
        const lead = dt > 0 ? to + dt : from + dt
        // Dropping past the end, or into an empty stretch, leaves the clip exactly where it was put.
        const rest = t.clips.filter(k => !ids.has(k.id))
        const s = Math.max(0, from + dt), e = s + to - from
        if (!rest.some(k => s < end(k) && e > k.start)) return withClips(t, [...rest, ...moving.map(k => ({ ...k, start: k.start + s - from }))])
        const dest = snapBoundary({ ...t, clips: rest }, Math.max(0, lead))
        return moveTime({ id: '', name: '', tracks: [t] }, from, to, dest).tracks[0]
      }
    }
    const rest = t.clips.filter(k => !ids.has(k.id))
    let cur = { ...t, clips: rest }
    for (const k of moving) cur = withClips(cur, [...cur.clips, { ...k, start: fitStart(cur, k.start + dt, k.dur) }])
    return cur
  })
}
function snapBoundary(t: Track, at: number): number {
  const k = clipAt(t, at)
  if (!k) return at
  return at - k.start < k.dur / 2 ? k.start : end(k)
}

/** Splits one clip. `copy` gives the second half its own content (drawings, text) when needed. */
export function splitClip(c: Comp, id: ID, at: number, copy: (k: Clip) => Clip): Comp {
  return mapTracks(c, t => {
    const k = t.clips.find(x => x.id === id)
    if (!k || t.locked || at <= k.start || at >= end(k)) return t
    const cut = cutTrack(t, at)
    return { ...cut, clips: cut.clips.map(x => x.start === at ? { ...copy(x), start: at, dur: x.dur, offset: x.offset } : x) }
  })
}

export interface GroupResult { comp: Comp; group: Comp; clipId: ID }
/** Turns selected clips into a nested group. Clips on one drawing layer are replaced in place. */
export function groupClips(c: Comp, ids: Set<ID>, name: string, makeClip: (compId: ID, start: number, dur: number) => Clip): GroupResult | null {
  const touched = c.tracks.filter(t => t.clips.some(k => ids.has(k.id)))
  if (!touched.length || touched.some(t => t.locked)) return null
  const all = touched.flatMap(t => t.clips.filter(k => ids.has(k.id)))
  const s = Math.min(...all.map(k => k.start)), e = Math.max(...all.map(end))
  const gid = uid('g')
  const single = touched.length === 1
  const group: Comp = {
    id: gid, name,
    tracks: touched.map(t => ({ ...t, id: uid('t'), ...(single ? { opacity: 1, blend: 'normal' as const, clipping: false, fx: {}, visible: true, muted: false, holdLast: false } : {}), clips: t.clips.filter(k => ids.has(k.id)).map(k => ({ ...k, start: k.start - s })) })),
  }
  const clip = makeClip(gid, s, e - s)
  if (single) {
    const t = touched[0], rest = t.clips.filter(k => !ids.has(k.id))
    // Unselected drawings inside the range would collide with the group: close the gaps around it.
    if (rest.some(k => k.start < e && end(k) > s)) {
      const sum = all.reduce((a, k) => a + k.dur, 0)
      let at = 0
      group.tracks[0].clips = group.tracks[0].clips.map(k => { const r = { ...k, start: at }; at += k.dur; return r })
      const base = removeClips(c, ids, true)
      return { comp: insertClip(base, t.id, s, { ...clip, dur: sum }, false), group, clipId: clip.id }
    }
    return { comp: mapTracks(c, x => x === t ? withClips(x, [...rest, clip]) : x), group, clipId: clip.id }
  }
  const visual = touched.filter(t => t.kind !== 'audio')
  const host = newTrack(visual.length ? 'group' : 'audio', name, [clip])
  const top = Math.max(...touched.map(t => c.tracks.indexOf(t)))
  const tracks = c.tracks.map(t => touched.includes(t) ? { ...t, clips: t.clips.filter(k => !ids.has(k.id)) } : t)
  tracks.splice(top + 1, 0, host)
  return { comp: { ...c, tracks: tracks.filter(t => !(touched.some(x => x.id === t.id) && !t.clips.length && touched.length > 1 && t.kind !== 'draw')) }, group, clipId: clip.id }
}

/** Moves whole layers into a group that spans them. */
export function groupTracks(c: Comp, ids: Set<ID>, name: string, len: number, makeClip: (compId: ID, start: number, dur: number) => Clip): GroupResult | null {
  const picked = c.tracks.filter(t => ids.has(t.id))
  if (!picked.length) return null
  const group: Comp = { id: uid('g'), name, tracks: picked }
  const clip = makeClip(group.id, 0, len)
  const host = newTrack(picked.some(t => t.kind !== 'audio') ? 'group' : 'audio', name, [clip])
  const top = Math.max(...picked.map(t => c.tracks.indexOf(t)))
  const tracks = [...c.tracks]; tracks.splice(top + 1, 0, host)
  return { comp: { ...c, tracks: tracks.filter(t => !ids.has(t.id)) }, group, clipId: clip.id }
}
