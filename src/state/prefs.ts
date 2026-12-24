import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { BRUSHES, Brush, HARD_ERASER, SOFT_ERASER } from '../engine/brushes'

export type SectionId = 'tool' | 'color' | 'selection' | 'layers' | 'project'
export interface Prefs {
  workspace: 'classic' | 'studio'
  brushId: string; pencilId: string; eraserId: string
  brushEdits: Record<string, Partial<Brush>>
  customBrushes: Brush[]
  fill: { tolerance: number; gap: number; expand: number; contiguous: boolean; sample: 'layer' | 'all'; opacity: number }
  retouch: { blur: { size: number; opacity: number; strength: number; hardness: number }; smudge: { size: number; opacity: number; strength: number; hardness: number } }
  shape: { kind: 'line' | 'rect' | 'square' | 'ellipse' | 'circle'; width: number; opacity: number; mode: 'stroke' | 'fill' | 'both' }
  select: { mode: 'lasso' | 'rect'; feather: number }
  text: { font: string; size: number; weight: number; italic: boolean; align: 'left' | 'center' | 'right'; spacing: number }
  color: string; color2: string; recent: string[]; colorModel: 'rgb' | 'hsv' | 'hsl'
  palettes: { id: string; name: string; colors: string[] }[]; paletteId: string
  onion: { on: boolean; prev: number; next: number; opacity: number; prevColor: string; nextColor: string; tint: boolean; scope: 'layer' | 'all'; wrap: boolean }
  loop: boolean; rate: number; scrubAudio: boolean
  syncLayers: boolean; snapping: boolean
  autosave: number; penOnly: boolean; uiScale: number; dimOutside: number
  layout: { side: number; timeline: number; swap: boolean; sideOpen: boolean; order: SectionId[]; closed: SectionId[]; heads: number; ppf: number; preview: { open: boolean; x: number; y: number; w: number }; phone: { strip: 'start' | 'end'; pal: 'start' | 'end'; palY: number; mini: boolean; miniX: number; miniY: number; details: boolean } }
  shortcuts: Record<string, string>
  toured: boolean; view: 'grid' | 'list'; sort: 'modified' | 'name' | 'created' | 'opened'
}
export const defaultLayout: Prefs['layout'] = { side: 284, timeline: 286, swap: false, sideOpen: true, order: ['tool', 'color', 'selection', 'layers', 'project'], closed: ['project'], heads: 208, ppf: 22, preview: { open: false, x: 80, y: 80, w: 320 }, phone: { strip: 'start', pal: 'end', palY: 0.5, mini: true, miniX: 1, miniY: 1, details: true } }
export const PRESET_PALETTES = [
  { id: 'studio', name: 'Studio basics', colors: ['#16181d', '#4a4f5a', '#9aa0ab', '#f6f3ec', '#c8372d', '#ef7d3a', '#f4c542', '#7bb661', '#2f7f6d', '#3f7fbf', '#28407c', '#7a4fa3', '#d977a5', '#8a5a3b'] },
  { id: 'skin', name: 'Skin and hair', colors: ['#fbe3d0', '#f3c6a5', '#dfa27a', '#b9774f', '#8b5233', '#5c3421', '#3a2016', '#1d120e', '#e8c274', '#b26a2e', '#6e2c1c', '#c9c4bd'] },
  { id: 'dusk', name: 'Dusk', colors: ['#1b1630', '#3a2a55', '#6a3f73', '#a8577b', '#e07a76', '#f5a97a', '#fbd9a1', '#fff3d6', '#2c4a6e', '#5785a4'] },
  { id: 'forest', name: 'Forest floor', colors: ['#16211a', '#28402c', '#456b3d', '#7d9b4e', '#c0c777', '#ede7b9', '#5b3f28', '#8f6a42', '#c99a5e', '#a13c2b'] },
  { id: 'gray', name: 'Grays', colors: ['#000000', '#1f1f1f', '#3d3d3d', '#5c5c5c', '#7a7a7a', '#999999', '#b8b8b8', '#d6d6d6', '#ebebeb', '#ffffff'] },
]
const initial: Prefs = {
  workspace: 'classic', brushId: 'pen', pencilId: 'pencil', eraserId: 'eraser-hard', brushEdits: {}, customBrushes: [],
  fill: { tolerance: 20, gap: 0, expand: 2, contiguous: true, sample: 'layer', opacity: 1 },
  retouch: { blur: { size: 60, opacity: 1, strength: 0.5, hardness: 0.3 }, smudge: { size: 50, opacity: 1, strength: 0.7, hardness: 0.4 } },
  shape: { kind: 'line', width: 10, opacity: 1, mode: 'stroke' },
  select: { mode: 'lasso', feather: 0 },
  text: { font: 'Plex Sans', size: 96, weight: 600, italic: false, align: 'left', spacing: 0 },
  color: '#16181d', color2: '#f6f3ec', recent: [], colorModel: 'hsv', palettes: [], paletteId: 'studio',
  onion: { on: false, prev: 2, next: 1, opacity: 0.45, prevColor: '#e4503f', nextColor: '#2f9e76', tint: true, scope: 'layer', wrap: false },
  loop: true, rate: 1, scrubAudio: true, syncLayers: false, snapping: true,
  autosave: 20, penOnly: false, uiScale: 1, dimOutside: 0.6, layout: defaultLayout, shortcuts: {}, toured: false, view: 'grid', sort: 'modified',
}
export const usePrefs = create<Prefs>()(persist(() => initial, {
  name: 'flipbclip-prefs', version: 1,
  merge: (saved, cur) => {
    const s = (saved ?? {}) as Partial<Prefs>, out: any = { ...cur, ...s }
    for (const k of ['fill', 'retouch', 'shape', 'select', 'text', 'onion', 'layout'] as const) out[k] = { ...(cur as any)[k], ...((s as any)[k] ?? {}) }
    return out
  },
}))
export const prefs = () => usePrefs.getState()
export const setPrefs = (p: Partial<Prefs> | ((s: Prefs) => Partial<Prefs>)) => usePrefs.setState(p as any)
export const setLayout = (p: Partial<Prefs['layout']>) => setPrefs(s => ({ layout: { ...s.layout, ...p } }))

export const allBrushes = (p = prefs()) => [...BRUSHES, ...p.customBrushes, HARD_ERASER, SOFT_ERASER]
export function brushById(id: string, p = prefs()): Brush {
  const b = allBrushes(p).find(x => x.id === id) ?? BRUSHES[0]
  return { ...b, ...p.brushEdits[id] }
}
export const editBrush = (id: string, patch: Partial<Brush>) => setPrefs(s => ({ brushEdits: { ...s.brushEdits, [id]: { ...s.brushEdits[id], ...patch } } }))
export function setColor(c: string, secondary = false, remember = false) {
  setPrefs(s => ({ ...(secondary ? { color2: c } : { color: c }), ...(remember ? { recent: [c, ...s.recent.filter(x => x !== c)].slice(0, 16) } : {}) }))
}
