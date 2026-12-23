/**
 * Drawing storage. Every drawing ("cel") lives here outside the project tree, either decoded
 * (ready to draw on) or packed as a PNG. A least-recently-used budget keeps long projects small in memory.
 */
import { ID, Rect, uid } from './types'
import { Surface, ctx2d, makeCanvas } from './surface'

export interface Cel {
  id: ID
  rev: string                 // changes with every edit; also the storage key
  savedRev: string | null
  surf: Surface | null
  packed: { blob: Blob | null; x: number; y: number; w: number; h: number } | null
  used: number
  job: Promise<Surface> | null
}
export interface CelIndex { [id: string]: { rev: string; x: number; y: number; w: number; h: number } }

const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent)
let clock = 0

export class CelStore {
  cels = new Map<ID, Cel>()
  budget = (mobile ? 160 : 640) * 1e6
  limit: Rect | undefined
  /** Fetches a packed drawing that is only on disk. */
  load: (celId: ID, rev: string) => Promise<Blob | null> = async () => null
  onReady: (id: ID) => void = () => {}
  private thumbs = new Map<ID, { rev: string; c: OffscreenCanvas; empty: boolean }>()
  private trimming = false

  reset(limit?: Rect) {
    for (const c of this.cels.values()) c.surf?.release()
    this.cels.clear(); this.thumbs.clear(); this.limit = limit
  }
  create(surf?: Surface, id = uid('d')): ID {
    this.cels.set(id, { id, rev: uid('r'), savedRev: null, surf: surf ?? new Surface(undefined, this.limit), packed: null, used: ++clock, job: null })
    return id
  }
  restoreIndex(index: CelIndex) {
    for (const [id, e] of Object.entries(index))
      this.cels.set(id, { id, rev: e.rev, savedRev: e.rev, surf: null, packed: { blob: null, x: e.x, y: e.y, w: e.w, h: e.h }, used: 0, job: null })
  }
  rev(id: ID) { return this.cels.get(id)?.rev ?? '' }
  /** Decoded pixels if they are in memory right now. */
  peek(id: ID): Surface | null {
    const c = this.cels.get(id)
    if (!c) return null
    c.used = ++clock
    return c.surf
  }
  ensure(id: ID): Promise<Surface> {
    const c = this.cels.get(id)
    if (!c) return Promise.resolve(new Surface(undefined, this.limit))
    c.used = ++clock
    if (c.surf) return Promise.resolve(c.surf)
    if (c.job) return c.job
    c.job = (async () => {
      const p = c.packed!, s = new Surface(undefined, this.limit)
      if (p.w > 0 && p.h > 0) {
        const blob = p.blob ?? await this.load(id, c.rev)
        if (blob) {
          const bmp = await createImageBitmap(blob)
          const t = new Surface({ x: p.x, y: p.y, w: p.w, h: p.h }, this.limit)
          t.ctx.drawImage(bmp, p.x, p.y); bmp.close()
          c.surf = t; c.job = null
          this.trim(); this.onReady(id)
          return t
        }
      }
      c.surf = s; c.job = null; this.onReady(id)
      return s
    })()
    return c.job
  }
  /** Marks a drawing as changed. */
  touch(id: ID) { const c = this.cels.get(id); if (c) { c.rev = uid('r'); c.packed = null; c.used = ++clock } }

  async duplicate(id: ID): Promise<ID> { return this.create((await this.ensure(id)).clone()) }
  /** Instant copy: shares nothing, but falls back to a deferred copy when the source is packed. */
  duplicateNow(id: ID): ID {
    const src = this.cels.get(id)
    if (!src) return this.create()
    if (src.surf) return this.create(src.surf.clone())
    const nid = uid('d')
    const cel: Cel = { id: nid, rev: uid('r'), savedRev: null, surf: null, packed: src.packed, used: ++clock, job: null }
    this.cels.set(nid, cel)
    cel.job = this.ensure(id).then(s => { cel.surf = s.clone(); cel.packed = null; cel.job = null; this.onReady(nid); return cel.surf })
    return nid
  }

  /** Packs a drawing to PNG for storage. */
  async pack(id: ID): Promise<{ blob: Blob | null; x: number; y: number; w: number; h: number }> {
    const c = this.cels.get(id)
    if (!c) return { blob: null, x: 0, y: 0, w: 0, h: 0 }
    if (c.packed?.blob || (c.packed && !c.surf && !c.job)) return c.packed
    const s = c.surf ?? await this.ensure(id), rev = c.rev
    if (s.empty) return { blob: null, x: 0, y: 0, w: 0, h: 0 }
    const box = s.rect
    const blob = await s.canvas.convertToBlob({ type: 'image/png' })
    const out = { blob, ...box }
    if (c.rev === rev && c.surf) c.packed = out
    return out
  }
  /** After a save the PNG is on disk, so the in-memory copy can go. */
  saved(id: ID, rev: string) {
    const c = this.cels.get(id)
    if (c && c.rev === rev) { c.savedRev = rev; if (c.packed) c.packed = { ...c.packed, blob: null } }
  }
  get bytes() { let n = 0; for (const c of this.cels.values()) n += c.surf && !c.surf.empty ? c.surf.bytes : 0; return n }

  /** Packs the least recently used drawings until the decoded ones fit the budget. */
  async trim(keep = new Set<ID>()) {
    if (this.trimming || this.bytes <= this.budget) return
    this.trimming = true
    try {
      const order = [...this.cels.values()].filter(c => c.surf && !c.surf.empty && !keep.has(c.id)).sort((a, b) => a.used - b.used)
      const recent = clock - 12
      for (const c of order) {
        if (this.bytes <= this.budget * 0.8) break
        if (c.used > recent) break
        const rev = c.rev
        if (c.savedRev !== rev) await this.pack(c.id)
        else if (!c.packed) c.packed = { blob: null, ...c.surf!.rect }
        if (c.rev === rev && c.surf && c.packed) c.surf = null
      }
    } finally { this.trimming = false }
  }
  drop(ids: Iterable<ID>) { for (const id of ids) { this.cels.get(id)?.surf?.release(); this.cels.delete(id); this.thumbs.delete(id) } }

  /** Small preview used by the timeline and layer list. Returns the stale one while a new one is not ready. */
  thumb(id: ID, view: Rect, size = 96): OffscreenCanvas | null {
    const c = this.cels.get(id), t = this.thumbs.get(id)
    if (!c) return null
    if (t && t.rev === c.rev) return t.c
    if (!c.surf) { if (!c.job) this.queueThumb(id); return t?.c ?? null }
    const k = size / Math.max(view.w, view.h)
    const out = makeCanvas(Math.max(1, view.w * k), Math.max(1, view.h * k)), g = ctx2d(out)
    if (!c.surf.empty) { g.imageSmoothingQuality = 'medium'; g.setTransform(k, 0, 0, k, -view.x * k, -view.y * k); c.surf.drawTo(g) }
    this.thumbs.set(id, { rev: c.rev, c: out, empty: c.surf.empty })
    return out
  }
  private queue: ID[] = []
  private busy = false
  private queueThumb(id: ID) {
    if (!this.queue.includes(id)) this.queue.push(id)
    if (this.busy) return
    this.busy = true
    void (async () => {
      while (this.queue.length) { await this.ensure(this.queue.pop()!); await new Promise(r => setTimeout(r)) }
      this.busy = false
    })()
  }
}
