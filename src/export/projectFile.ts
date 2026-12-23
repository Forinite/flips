/** .flipb project files: a zip with the document, every drawing as PNG and the original media. */
import { Zip, ZipPassThrough, unzip } from 'fflate'
import { ID, Project, uid } from '../engine/types'
import { collectRefs, compLength } from '../engine/doc'
import { CelIndex } from '../engine/cels'
import * as DB from '../engine/storage'

export const FORMAT = 1
export async function exportProject(id: ID): Promise<{ blob: Blob; name: string }> {
  const s = await DB.loadProject(id)
  if (!s) throw new Error('That project could not be found on this device.')
  const parts: BlobPart[] = [], zip = new Zip((e, d) => { if (e) throw e; parts.push(d as Uint8Array<ArrayBuffer>) })
  const add = async (name: string, b: Blob | string) => { const f = new ZipPassThrough(name); zip.add(f); f.push(typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(await b.arrayBuffer()), true) }
  await add('project.json', JSON.stringify({ app: 'FlipBClip', format: FORMAT, doc: s.doc, cels: s.cels }))
  for (const [cid, e] of Object.entries(s.cels)) if (e.w) { const b = await DB.getCel(cid, e.rev); if (b) await add(`drawings/${cid}.png`, b) }
  for (const m of collectRefs(s.doc).media) { const b = await DB.getMedia(m); if (b) await add(`media/${m}`, b) }
  zip.end()
  return { blob: new Blob(parts, { type: 'application/octet-stream' }), name: s.doc.name }
}
/** Reads a project file and stores it as a new project. Nothing is written until the whole file has been checked. */
export async function importProject(file: Blob): Promise<{ id: ID; missing: number }> {
  let files: Record<string, Uint8Array>
  try { files = await new Promise((ok, no) => file.arrayBuffer().then(b => unzip(new Uint8Array(b), (e, d) => (e ? no(e) : ok(d))), no)) } catch { throw new Error("This isn't a FlipBClip project file, or it is damaged.") }
  const json = files['project.json']
  if (!json) throw new Error("This isn't a FlipBClip project file, or it is damaged.")
  let data: { format: number; doc: Project; cels: CelIndex }
  try { data = JSON.parse(new TextDecoder().decode(json)) } catch { throw new Error('This project file is damaged and could not be read.') }
  if (data.format > FORMAT) throw new Error('This project was made with a newer version of FlipBClip. Update the app to open it.')
  if (!data.doc?.comps?.[data.doc.rootId]) throw new Error('This project file is incomplete.')
  const id = uid('p'), now = Date.now(), index: CelIndex = {}, d = await DB.db(), names = new Set((await DB.listCards()).map(c => c.name))
  let missing = 0, name = data.doc.name
  for (let n = 2; names.has(name); n++) name = `${data.doc.name} ${n}`
  const part = (b: Uint8Array, type: string) => new Blob([b as Uint8Array<ArrayBuffer>], { type }), writes: [string, Blob][] = []
  for (const [cid, e] of Object.entries(data.cels)) {
    const b = files[`drawings/${cid}.png`], rev = uid('r')
    if (b) { writes.push([`${cid}/${rev}`, part(b, 'image/png')]); index[cid] = { ...e, rev } } else { if (e.w) missing++; index[cid] = { rev, x: 0, y: 0, w: 0, h: 0 } }
  }
  const tx = d.transaction(['cels', 'media', 'docs', 'cards'], 'readwrite')
  for (const [k, b] of writes) void tx.objectStore('cels').put(b, k)
  for (const m of Object.values(data.doc.media)) { const b = files[`media/${m.id}`]; if (b) void tx.objectStore('media').put(part(b, m.mime), m.id); else missing++ }
  const doc: Project = { ...data.doc, id, name }
  void tx.objectStore('docs').put({ id, doc, cels: index, frame: 0 })
  void tx.objectStore('cards').put({ id, name, description: doc.description ?? '', width: doc.width, height: doc.height, fps: doc.fps, frames: compLength(doc.comps[doc.rootId]), created: doc.created ?? now, modified: now, opened: 0, folderId: null, thumb: null })
  await tx.done
  return { id, missing }
}
