import { ID, Project, Rect } from '../engine/types'
import { collectRefs } from '../engine/doc'
import { CelStore } from '../engine/cels'
import { Crumb } from './store'

export interface Patch { celId: ID; rect: Rect; pixels: OffscreenCanvas }
export interface Entry { label: string; before: Project; after: Project; patches: Patch[]; path: Crumb[]; frame: number; track: ID | null; key?: string; time: number }

/** Undo stack. The project tree is immutable, so an entry is two references; only changed pixels are stored. */
export class History {
  past: Entry[] = []
  future: Entry[] = []
  budget = (/Android|iPhone|iPad/i.test(navigator.userAgent) ? 72 : 320) * 1e6
  constructor(private cels: CelStore) {}
  reset() { this.past = []; this.future = [] }

  push(e: Omit<Entry, 'time'>) {
    const last = this.past[this.past.length - 1], now = Date.now()
    this.future = []
    if (e.key && last?.key === e.key && now - last.time < 900 && !e.patches.length) { last.after = e.after; last.time = now; return }
    this.past.push({ ...e, time: now })
    const size = (x: Entry) => x.patches.reduce((n, p) => n + p.pixels.width * p.pixels.height * 4, 0)
    let bytes = this.past.reduce((n, x) => n + size(x), 0)
    while (this.past.length > 1 && (bytes > this.budget || this.past.length > 400)) bytes -= size(this.past.shift()!)
  }
  private async swap(patches: Patch[]) {
    for (const p of patches) {
      const s = await this.cels.ensure(p.celId), cur = s.crop(p.rect)
      s.put(p.pixels, p.rect); p.pixels = cur
      this.cels.touch(p.celId)
    }
  }
  async undo(): Promise<Entry | null> {
    const e = this.past.pop()
    if (!e) return null
    await this.swap([...e.patches].reverse()); this.future.push(e); return e
  }
  async redo(): Promise<Entry | null> {
    const e = this.future.pop()
    if (!e) return null
    await this.swap(e.patches); this.past.push(e); return e
  }
  /** Drawings no undo step or timeline can reach any more. */
  orphans(p: Project): ID[] {
    const refs = collectRefs(p), seen = new Set<Project>([p])
    for (const e of [...this.past, ...this.future]) for (const q of [e.before, e.after]) if (!seen.has(q)) { seen.add(q); const r = collectRefs(q); r.cels.forEach(c => refs.cels.add(c)) }
    return [...this.cels.cels.keys()].filter(id => !refs.cels.has(id))
  }
}
