import { describe, expect, it } from 'vitest'
import { Clip, Comp, identity } from '../src/engine/types'
import { clipAt, compLength, newTrack } from '../src/engine/doc'
import * as T from '../src/engine/timeline'

let id = 0
const cel = (start: number, dur = 1, celId = 'd' + id++): Clip => ({ id: 'c' + id++, kind: 'cel', celId, start, dur, tf: identity(), opacity: 1, offset: 0, volume: 1 })
const aud = (start: number, dur: number, offset = 0): Clip => ({ ...cel(start, dur), kind: 'audio', celId: undefined, mediaId: 'm', offset })
const comp = (...tracks: Clip[][]): Comp => ({ id: 'r', name: '', tracks: tracks.map((c, i) => newTrack(c[0]?.kind === 'audio' ? 'audio' : 'draw', 'T' + i, c)) })
const shape = (c: Comp, i = 0) => c.tracks[i].clips.map(k => [k.start, k.dur])
const valid = (c: Comp) => { for (const t of c.tracks) { let e = 0; for (const k of t.clips) { if (!Number.isInteger(k.start) || !Number.isInteger(k.dur) || k.start < e || k.dur < 1) return `${t.name} ${JSON.stringify(t.clips.map(x => [x.start, x.dur]))}`; e = k.start + k.dur } } return 'ok' }

describe('timeline', () => {
  it('inserting a frame shifts later drawings and stretches holds', () => {
    const c = comp([cel(0), cel(1), cel(2)], [cel(0, 3)]), r = T.insertClip(c, c.tracks[0].id, 1, cel(0), true)
    expect(shape(r)).toEqual([[0, 1], [1, 1], [2, 1], [3, 1]]); expect(shape(r, 1)).toEqual([[0, 4]])
  })
  it('inserting inside a hold splits it into linked halves', () => {
    const c = comp([cel(0, 4)]), r = T.insertClip(c, c.tracks[0].id, 2, cel(0), true)
    expect(shape(r)).toEqual([[0, 2], [2, 1], [3, 2]]); expect(r.tracks[0].clips[0].celId).toBe(r.tracks[0].clips[2].celId)
  })
  it('removing time heals a hold that was cut', () => { const c = comp([cel(0, 4)]), r = T.removeTime(T.insertClip(c, c.tracks[0].id, 2, cel(0), true), 2, 3); expect(shape(r)).toEqual([[0, 4]]) })
  it('holding longer ripples, and never touches sound', () => { const c = comp([cel(0), cel(1)], [aud(0, 9)]), r = T.changeHold(c, 0, 2); expect(shape(r)).toEqual([[0, 3], [3, 1]]); expect(shape(r, 1)).toEqual([[0, 9]]) })
  it('moves frames in both directions', () => {
    const a = cel(0), b = cel(1, 2), d = cel(3), c = comp([a, b, d])
    expect(T.moveTime(c, 0, 1, 4).tracks[0].clips.map(k => k.celId)).toEqual([b.celId, d.celId, a.celId]); expect(T.moveTime(c, 3, 4, 0).tracks[0].clips.map(k => k.celId)).toEqual([d.celId, a.celId, b.celId])
  })
  it('trims sound without going before its start', () => { const c = comp([aud(10, 20, 5)]), i = c.tracks[0].clips[0].id; expect(T.trimStart(c, i, 0).tracks[0].clips[0]).toMatchObject({ start: 5, dur: 25, offset: 0 }); expect(T.trimStart(c, i, 14).tracks[0].clips[0]).toMatchObject({ start: 14, dur: 16, offset: 9 }) })
  it('keeps media clips from overlapping', () => { const c = comp([aud(0, 10), aud(20, 10)]), r = T.moveClips(c, new Set([c.tracks[0].clips[1].id]), -15); expect(shape(r)).toEqual([[0, 10], [10, 10]]) })
  it('splits sound at the right spot', () => { const c = comp([aud(0, 10, 3)]), r = T.splitClip(c, c.tracks[0].clips[0].id, 4, k => k); expect(r.tracks[0].clips.map(k => [k.start, k.dur, k.offset])).toEqual([[0, 4, 3], [4, 6, 7]]) })
  it('groups scattered frames without losing or overlapping any', () => {
    const c = comp([cel(0), cel(1), cel(2), cel(3)]), k = c.tracks[0].clips, r = T.groupClips(c, new Set([k[0].id, k[2].id]), 'G', (g, s, d) => ({ ...cel(s, d), kind: 'group', celId: undefined, compId: g }))!
    expect(valid(r.comp)).toBe('ok'); expect(r.group.tracks[0].clips.length).toBe(2); expect(compLength(r.comp)).toBe(4)
  })
  it('finds clips by frame', () => { const t = comp([cel(0, 3), cel(5, 2)]).tracks[0]; expect([0, 2, 3, 4, 5, 6, 7].map(f => clipAt(t, f)?.start ?? null)).toEqual([0, 0, null, null, 5, 5, null]) })
  it('stays consistent under thousands of random edits', () => {
    let s = 99; const rnd = (n: number) => (s = (s * 48271) % 2147483647) % n
    let c = comp([cel(0), cel(1, 3), cel(4)], [cel(0, 5)], [aud(0, 12), aud(14, 6)])
    for (let i = 0; i < 6000; i++) {
      const t = c.tracks[rnd(3)], k = t.clips[rnd(Math.max(1, t.clips.length))], only = rnd(2) ? t.id : null, len = compLength(c), f = rnd(len + 2), op = rnd(11)
      const prev = c
      if (op === 0 && t.kind === 'draw' && len < 90) c = T.insertClip(c, t.id, f, cel(0, 1 + rnd(3)), !only)
      else if (op === 1) c = T.removeTime(c, f, f + 1 + rnd(3), only)
      else if (op === 2 && len < 90) c = T.changeHold(c, f, rnd(5) - 2, only)
      else if (op === 3) { const a = rnd(len), b = a + 1 + rnd(4); c = T.moveTime(c, a, b, rnd(len + 1), only) }
      else if (op === 4 && len < 90) { const a = rnd(len); c = T.duplicateTime(c, a, a + 1 + rnd(3), x => ({ ...x, id: 'n' + id++ }), only) }
      else if (op === 5 && k) c = T.setDuration(c, k.id, 1 + rnd(8))
      else if (op === 6 && k) c = T.trimStart(c, k.id, rnd(30))
      else if (op === 7 && k) c = T.moveClips(c, new Set([k.id]), rnd(20) - 10, rnd(3) ? null : c.tracks[rnd(3)].id)
      else if (op === 8 && k) c = T.splitClip(c, k.id, f, x => ({ ...x, id: 'n' + id++ }))
      else if (op === 9 && k && t.clips.length > 3) c = T.removeClips(c, new Set([k.id]), !!rnd(2))
      else if (op === 10 && k) c = T.moveClips(c, new Set(t.clips.filter(() => rnd(2)).map(x => x.id)), rnd(16) - 8)
      expect(valid(c), `step ${i}, op ${op}, from ${JSON.stringify(prev.tracks.map(q => q.clips.map(x => [x.start, x.dur])))}`).toBe('ok')
      expect(new Set(c.tracks.flatMap(q => q.clips.map(x => x.id))).size).toBe(c.tracks.reduce((n, q) => n + q.clips.length, 0))
    }
  })
})
