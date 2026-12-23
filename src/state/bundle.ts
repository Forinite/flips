/** Self-contained pieces of animation: used by copy and paste, duplication, the asset library and templates. */
import { Clip, Comp, ID, MediaMeta, Project, uid } from '../engine/types'
import { CelStore } from '../engine/cels'
import { Surface } from '../engine/surface'

export interface Bundle {
  clips: { clip: Clip; lane: number; kind: string }[] // lane: relative layer order
  comps: Record<ID, Comp>
  media: Record<ID, MediaMeta>
  cels: Map<ID, Surface>
}

export async function makeBundle(p: Project, cels: CelStore, items: Bundle['clips']): Promise<Bundle> {
  const b: Bundle = { clips: items, comps: {}, media: {}, cels: new Map() }
  const visit = async (c: Clip) => {
    if (c.celId && !b.cels.has(c.celId)) b.cels.set(c.celId, (await cels.ensure(c.celId)).clone())
    if (c.mediaId && p.media[c.mediaId]) b.media[c.mediaId] = p.media[c.mediaId]
    if (c.compId && !b.comps[c.compId]) { b.comps[c.compId] = p.comps[c.compId]; for (const t of p.comps[c.compId].tracks) for (const k of t.clips) await visit(k) }
  }
  for (const i of items) await visit(i.clip)
  return b
}

/** Copies clips, giving drawings and nested groups their own identity. New comps collect in `comps`. */
export class Copier {
  comps: Record<ID, Comp> = {}
  private cel = new Map<ID, ID>()
  private comp = new Map<ID, ID>()
  constructor(private source: Record<ID, Comp>, private copyCel: (id: ID) => ID) {}
  clip = (c: Clip): Clip => {
    const o: Clip = { ...c, id: uid('c') }
    if (c.celId) { if (!this.cel.has(c.celId)) this.cel.set(c.celId, this.copyCel(c.celId)); o.celId = this.cel.get(c.celId) }
    if (c.compId) o.compId = this.group(c.compId)
    return o
  }
  private group(id: ID): ID {
    const done = this.comp.get(id)
    if (done) return done
    const nid = uid('g'); this.comp.set(id, nid)
    const s = this.source[id]
    this.comps[nid] = { ...s, id: nid, tracks: s.tracks.map(t => ({ ...t, id: uid('t'), clips: t.clips.map(this.clip) })) }
    return nid
  }
}
export function placeBundle(b: Bundle, cels: CelStore): { clips: Bundle['clips']; comps: Record<ID, Comp>; media: Record<ID, MediaMeta> } {
  const k = new Copier(b.comps, id => cels.create(b.cels.get(id)!.clone()))
  return { clips: b.clips.map(i => ({ ...i, clip: k.clip(i.clip) })), comps: k.comps, media: b.media }
}
