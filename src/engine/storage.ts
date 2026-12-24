/** Everything is kept on this device in IndexedDB. A save is one transaction: it either lands completely or not at all. */
import { DBSchema, IDBPDatabase, openDB } from 'idb'
import { ID, Project, uid } from './types'
import { CelIndex, CelStore } from './cels'
import { collectRefs, compLength } from './doc'

export interface ProjectCard {
  id: ID; name: string; description: string; width: number; height: number; fps: number; frames: number
  created: number; modified: number; opened: number; folderId: ID | null; thumb: Blob | null
}
export interface StoredDoc { id: ID; doc: Project; cels: CelIndex; frame: number }
export interface Snapshot { id: ID; projectId: ID; time: number; label: string; doc: Project; cels: CelIndex }
export interface Folder { id: ID; name: string; order: number }
export type AssetKind = 'drawing' | 'image' | 'audio' | 'palette' | 'brush' | 'group'
export interface Asset { id: ID; kind: AssetKind; name: string; created: number; blob: Blob | null; thumb: Blob | null; data: any }

/** A finished export kept in the app so it can be watched and shared again. */
export interface Movie { id: ID; name: string; format: string; blob: Blob; thumb: Blob | null; seconds: number; fps: number; width: number; height: number; created: number }

interface Schema extends DBSchema {
  cards: { key: ID; value: ProjectCard }
  docs: { key: ID; value: StoredDoc }
  cels: { key: string; value: Blob }          // `${celId}/${rev}`
  media: { key: ID; value: Blob }
  snapshots: { key: ID; value: Snapshot; indexes: { project: ID } }
  folders: { key: ID; value: Folder }
  assets: { key: ID; value: Asset }
  kv: { key: string; value: any }
  movies: { key: ID; value: Movie }
}
let dbp: Promise<IDBPDatabase<Schema>> | null = null
export const db = () => (dbp ??= openDB<Schema>('flipbclip', 2, {
  upgrade(d, from) {
    if (from < 2) d.createObjectStore('movies', { keyPath: 'id' })
    if (from >= 1) return
    d.createObjectStore('cards', { keyPath: 'id' }); d.createObjectStore('docs', { keyPath: 'id' })
    d.createObjectStore('cels'); d.createObjectStore('media')
    d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('project', 'projectId')
    d.createObjectStore('folders', { keyPath: 'id' }); d.createObjectStore('assets', { keyPath: 'id' }); d.createObjectStore('kv')
  },
}))
const KEEP = 12

export const listCards = async () => (await db()).getAll('cards')
export const listFolders = async () => (await (await db()).getAll('folders')).sort((a, b) => a.order - b.order)
export const putCard = async (c: ProjectCard) => { await (await db()).put('cards', c) }
export const putFolder = async (f: Folder) => { await (await db()).put('folders', f) }
export const putMedia = async (id: ID, b: Blob) => { await (await db()).put('media', b, id) }
export const getMedia = async (id: ID) => (await (await db()).get('media', id)) ?? null
export const getCel = async (id: ID, rev: string) => (await (await db()).get('cels', `${id}/${rev}`)) ?? null
export const getKV = async (k: string) => (await db()).get('kv', k)
export const setKV = async (k: string, v: any) => { await (await db()).put('kv', v, k) }
export const listMovies = async () => (await (await db()).getAll('movies')).sort((a, b) => b.created - a.created)
export const putMovie = async (m: Movie) => { await (await db()).put('movies', m) }
export const deleteMovie = async (id: ID) => { await (await db()).delete('movies', id) }
export const listAssets = async () => (await (await db()).getAll('assets')).sort((a, b) => b.created - a.created)
export const putAsset = async (a: Asset) => { await (await db()).put('assets', a) }
export const deleteAsset = async (id: ID) => { await (await db()).delete('assets', id) }

/** Writes the project. Only drawings that changed since the last save are written. */
export async function saveProject(p: Project, cels: CelStore, meta: { thumb: Blob | null; frame: number; snapshot?: string; folderId?: ID | null }): Promise<void> {
  const used = collectRefs(p), d = await db()
  const index: CelIndex = {}, writes: { id: ID; rev: string; blob: Blob }[] = []
  for (const id of used.cels) {
    const c = cels.cels.get(id)
    if (!c) continue
    if (c.savedRev === c.rev) { // already on disk: just note where it is
      const k = c.packed ?? (c.surf && !c.surf.empty ? c.surf.rect : { x: 0, y: 0, w: 0, h: 0 })
      index[id] = { rev: c.rev, x: k.x, y: k.y, w: k.w, h: k.h }; continue
    }
    for (let tries = 0; tries < 5; tries++) {
      const rev = c.rev, k = await cels.pack(id)
      if (c.rev !== rev) continue // drawn on while packing: take the newer version
      if (c.savedRev !== rev && k.blob) writes.push({ id, rev, blob: k.blob })
      index[id] = { rev, x: k.x, y: k.y, w: k.w, h: k.h }
      break
    }
  }
  const doc: Project = { ...p, comps: Object.fromEntries([...used.comps].map(i => [i, p.comps[i]])), media: Object.fromEntries(Object.entries(p.media).filter(([i]) => used.media.has(i))) }
  const old = await d.get('cards', p.id), now = Date.now()
  const card: ProjectCard = {
    id: p.id, name: p.name, description: p.description, width: p.width, height: p.height, fps: p.fps, frames: compLength(p.comps[p.rootId]),
    created: p.created, modified: now, opened: now, folderId: old?.folderId ?? meta.folderId ?? null, thumb: meta.thumb ?? old?.thumb ?? null,
  }
  const tx = d.transaction(['cards', 'docs', 'cels', 'snapshots'], 'readwrite', { durability: 'strict' })
  for (const w of writes) void tx.objectStore('cels').put(w.blob, `${w.id}/${w.rev}`)
  void tx.objectStore('docs').put({ id: p.id, doc, cels: index, frame: meta.frame })
  void tx.objectStore('cards').put(card)
  if (meta.snapshot) {
    const st = tx.objectStore('snapshots')
    const all = (await st.index('project').getAll(p.id)).sort((a, b) => b.time - a.time)
    void st.put({ id: uid('s'), projectId: p.id, time: now, label: meta.snapshot, doc, cels: index })
    for (const s of all.slice(KEEP - 1)) void st.delete(s.id)
  }
  await tx.done
  for (const w of writes) cels.saved(w.id, w.rev)
}
export const loadProject = async (id: ID) => (await db()).get('docs', id)
export const listSnapshots = async (id: ID) => (await (await db()).getAllFromIndex('snapshots', 'project', id)).sort((a, b) => b.time - a.time)

export async function deleteProject(id: ID) {
  const d = await db(), snaps = await d.getAllKeysFromIndex('snapshots', 'project', id)
  const tx = d.transaction(['cards', 'docs', 'snapshots'], 'readwrite')
  void tx.objectStore('cards').delete(id); void tx.objectStore('docs').delete(id)
  for (const s of snaps) void tx.objectStore('snapshots').delete(s)
  await tx.done
  await sweep()
}
export async function duplicateProject(id: ID, name: string): Promise<ID | null> {
  const d = await db(), s = await d.get('docs', id), c = await d.get('cards', id)
  if (!s || !c) return null
  const nid = uid('p'), now = Date.now()
  // Drawings are stored by revision and never overwritten, so both projects can point at the same ones.
  const tx = d.transaction(['cards', 'docs'], 'readwrite')
  void tx.objectStore('docs').put({ ...s, id: nid, doc: { ...s.doc, id: nid, name, created: now } })
  void tx.objectStore('cards').put({ ...c, id: nid, name, created: now, modified: now, opened: 0 })
  await tx.done
  return nid
}
/** Deletes drawings and media nothing refers to any more. */
export async function sweep(alsoKeep: { cels?: Iterable<string>; media?: Iterable<ID> } = {}) {
  const d = await db(), cels = new Set<string>(alsoKeep.cels ?? []), media = new Set<ID>(alsoKeep.media ?? [])
  const see = (doc: Project, idx: CelIndex) => { for (const [k, e] of Object.entries(idx)) cels.add(`${k}/${e.rev}`); collectRefs(doc).media.forEach(m => media.add(m)) }
  for (const s of await d.getAll('docs')) see(s.doc, s.cels)
  for (const s of await d.getAll('snapshots')) see(s.doc, s.cels)
  for (const a of await d.getAll('assets')) for (const m of a.data?.mediaIds ?? []) media.add(m)
  const tx = d.transaction(['cels', 'media'], 'readwrite')
  for (const k of await tx.objectStore('cels').getAllKeys()) if (!cels.has(k)) void tx.objectStore('cels').delete(k)
  for (const k of await tx.objectStore('media').getAllKeys()) if (!media.has(k)) void tx.objectStore('media').delete(k)
  await tx.done
}
