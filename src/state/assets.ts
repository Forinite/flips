import { create } from 'zustand'
import { Clip, Comp, ID, uid } from '../engine/types'
import { Surface, ctx2d, makeCanvas } from '../engine/surface'
import * as DB from '../engine/storage'
import * as E from './editor'
import { Bundle, makeBundle } from './bundle'
import { toast } from './store'
import { prefs, setPrefs } from './prefs'

export const useAssets = create<{ list: DB.Asset[] }>()(() => ({ list: [] }))
export const refreshAssets = async () => useAssets.setState({ list: await DB.listAssets() })
interface Stored { clips: Bundle['clips']; comps: Bundle['comps']; media: Bundle['media']; mediaIds: ID[]; cels: { id: ID; x: number; y: number; w: number; h: number; blob: Blob | null }[]; width: number; height: number }

const thumbOf = async (src: CanvasImageSource, w: number, h: number) => { const k = Math.min(1, 200 / Math.max(w, h)), c = makeCanvas(w * k, h * k); ctx2d(c).drawImage(src, 0, 0, c.width, c.height); return c.convertToBlob({ type: 'image/png' }) }

/** Saves a clip with everything it needs, so it can be dropped into any project. */
export async function saveClipAsset(c: Clip) {
  const p = E.project()
  if (c.kind === 'audio' || c.kind === 'image') {
    const m = p.media[c.mediaId!], bmp = E.media.get(m.id)?.bitmap
    await DB.putAsset({ id: uid('a'), kind: c.kind, name: m.name, created: Date.now(), blob: null, thumb: bmp ? await thumbOf(bmp, bmp.width, bmp.height) : null, data: { media: m, mediaIds: [m.id] } })
  } else {
    const b = await makeBundle(p, E.cels, [{ clip: { ...c, start: 0 }, lane: 0, kind: c.kind === 'cel' ? 'draw' : c.kind }]), cels: Stored['cels'] = []
    for (const [id, s] of b.cels) cels.push(s.empty ? { id, x: 0, y: 0, w: 0, h: 0, blob: null } : { id, ...s.rect, blob: await s.canvas.convertToBlob() })
    const sub: Comp = { id: 'a', name: '', tracks: [{ ...E.activeTrack()!, visible: true, opacity: 1, blend: 'normal', clipping: false, fx: {}, kind: 'draw', clips: [{ ...c, start: 0 }] }] }, [w, h] = E.thumbSize(p, 200)
    await E.renderer.prepare(p, sub, 0)
    const t = makeCanvas(w, h); E.renderer.comp(ctx2d(t), w, h, new DOMMatrix([w / p.width, 0, 0, h / p.height, 0, 0]), p, sub, 0)
    const data: Stored = { clips: b.clips, comps: b.comps, media: b.media, mediaIds: Object.keys(b.media), cels, width: p.width, height: p.height }
    await DB.putAsset({ id: uid('a'), kind: c.kind === 'group' ? 'group' : 'drawing', name: c.kind === 'group' ? p.comps[c.compId!].name : c.name ?? 'Drawing', created: Date.now(), blob: null, thumb: await t.convertToBlob(), data })
  }
  await refreshAssets(); toast('Saved to your library')
}
export async function saveImageAsset(blob: Blob, name: string) {
  const m = await E.media.add(blob, name, 'image'), b = E.media.get(m.id)!.bitmap!
  await DB.putMedia(m.id, blob)
  await DB.putAsset({ id: uid('a'), kind: 'image', name, created: Date.now(), blob: null, thumb: await thumbOf(b, b.width, b.height), data: { media: m, mediaIds: [m.id] } })
  await refreshAssets()
  return m
}
export async function importAssets(files: File[]) {
  const { fileType } = await import('../engine/media')
  for (const f of files) {
    const t = fileType(f)
    if (t !== 'image' && t !== 'audio') { toast(`"${f.name}" isn't an image or sound.`, 'error'); continue }
    try {
      const name = f.name.replace(/\.[^.]+$/, '')
      if (t === 'image') await saveImageAsset(f, name)
      else { const m = await E.media.add(f, name, 'audio'); await DB.putMedia(m.id, f); await DB.putAsset({ id: uid('a'), kind: 'audio', name, created: Date.now(), blob: null, thumb: null, data: { media: m, mediaIds: [m.id] } }) }
    } catch (e) { toast(e instanceof Error ? e.message : 'That file could not be added.', 'error') }
  }
  await refreshAssets()
}
export async function useAsset(a: DB.Asset, at?: { x: number; y: number }) {
  if (a.kind === 'palette') { setPrefs(s => ({ palettes: s.palettes.some(p => p.id === a.data.id) ? s.palettes : [...s.palettes, a.data], paletteId: a.data.id })); toast(`Palette "${a.name}" selected`); return }
  if (a.kind === 'brush') { setPrefs(s => ({ customBrushes: s.customBrushes.some(b => b.id === a.data.id) ? s.customBrushes : [...s.customBrushes, a.data], brushId: a.data.id })); toast(`Brush "${a.name}" selected`); return }
  if (a.kind === 'image' || a.kind === 'audio') { await E.media.ensure(a.data.media); E.placeMedia(a.data.media, at); return }
  const d = a.data as Stored, cels = new Map<ID, Surface>()
  for (const c of d.cels) { const s = new Surface(undefined, E.cels.limit); if (c.blob) { const b = await createImageBitmap(c.blob); s.ensure(c); s.ctx.drawImage(b, c.x, c.y) } cels.set(c.id, s) }
  E.pasteBundle({ clips: d.clips, comps: d.comps, media: d.media, cels }, 'Add from library')
}
export async function savePaletteAsset() { const p = prefs(), q = p.palettes.find(x => x.id === p.paletteId); if (!q) return; await DB.putAsset({ id: uid('a'), kind: 'palette', name: q.name, created: Date.now(), blob: null, thumb: null, data: q }); await refreshAssets(); toast('Palette saved to your library') }
export async function saveBrushAsset(b: any) { await DB.putAsset({ id: uid('a'), kind: 'brush', name: b.name, created: Date.now(), blob: null, thumb: null, data: b }); await refreshAssets(); toast('Brush saved to your library') }
