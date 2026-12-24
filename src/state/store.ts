import { create } from 'zustand'
import { ID, Project } from '../engine/types'
import type { Selection } from '../engine/selection'

export type Tool = 'brush' | 'pencil' | 'eraser' | 'fill' | 'lasso' | 'move' | 'perspective' | 'text' | 'eyedropper' | 'blur' | 'smudge' | 'shape' | 'hand'
export interface Crumb { compId: ID; clipId: ID | null }
export interface MenuItem { label: string; run?: () => void; keys?: string; danger?: boolean; disabled?: boolean; sep?: boolean; checked?: boolean }
export type Dialog =
  | { type: 'new' } | { type: 'settings'; tab?: string } | { type: 'project' } | { type: 'export' } | { type: 'shortcuts' }
  | { type: 'confirm'; title: string; body: string; ok: string; danger?: boolean; run: () => void }
  | { type: 'prompt'; title: string; label: string; value: string; ok: string; multiline?: boolean; run: (v: string) => void }
  | { type: 'cutout'; mediaId: ID } | { type: 'voice' } | { type: 'record' } | { type: 'versions' } | { type: 'info'; id: ID } | { type: 'templates' }
export interface Toast { id: number; text: string; kind: 'info' | 'error'; action?: { label: string; run: () => void } }
export interface State {
  screen: 'home' | 'editor' | 'loading'
  project: Project | null
  path: Crumb[]
  frame: number
  active: Record<ID, ID>          // comp → active track
  selClips: ID[]
  selTracks: ID[]
  /** What the properties panel talks about. */
  focus: 'none' | 'clip' | 'track'
  tool: Tool
  mirror: { v: boolean; h: boolean; x: number; y: number }
  ruler: { on: boolean; kind: 'line' | 'ellipse'; x: number; y: number; angle: number; rx: number; ry: number }
  view: { z: number; x: number; y: number }
  playing: boolean
  range: [number, number] | null
  selection: Selection | null
  floating: number                // bumps while a selection is being transformed; 0 when none
  tick: number                    // bumps when pixels change without the document changing
  undoLabel: string | null; redoLabel: string | null
  save: 'saved' | 'dirty' | 'saving' | 'error'; savedAt: number
  dialog: Dialog | null
  menu: { x: number; y: number; items: MenuItem[] } | null
  toasts: Toast[]
  busy: { label: string; progress: number | null; cancel?: () => void } | null
  drawer: 'none' | 'side' | 'library'; library: boolean; board: boolean; tour: number
  /** Lets the anchor point be dragged; off by default so grabbing the middle of something moves it. */
  anchorEdit: boolean
  /** Phone layout: which bottom sheet or palette popover is open, and whether taps add to the selection. */
  sheet: string | null; pop: string | null; multi: boolean
  fullscreen: boolean; textEdit: ID | null
}
export const useStore = create<State>()(() => ({
  screen: 'loading', project: null, path: [], frame: 0, active: {}, selClips: [], selTracks: [], focus: 'none', tool: 'brush',
  mirror: { v: false, h: false, x: 0, y: 0 }, ruler: { on: false, kind: 'line', x: 0, y: 0, angle: 0, rx: 200, ry: 200 },
  view: { z: 1, x: 0, y: 0 }, playing: false, range: null, selection: null, floating: 0, tick: 0, undoLabel: null, redoLabel: null,
  save: 'saved', savedAt: 0, dialog: null, menu: null, toasts: [], busy: null, drawer: 'none', library: false, board: false, tour: 0, anchorEdit: false, sheet: null, pop: null, multi: false, fullscreen: false, textEdit: null,
}))
export const get = useStore.getState
export const set = useStore.setState
let tid = 1
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = tid++
  set(s => ({ toasts: [...s.toasts.filter(t => t.text !== text).slice(-2), { id, text, kind, action }] }))
  setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'error' ? 7000 : action ? 6000 : 3200)
}
export const openDialog = (dialog: Dialog | null) => set({ dialog, menu: null })
export const confirm = (title: string, body: string, ok: string, run: () => void, danger = true) => openDialog({ type: 'confirm', title, body, ok, run, danger })
