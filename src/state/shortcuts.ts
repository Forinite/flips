import * as E from './editor'
import { get, openDialog, set, Tool, toast } from './store'
import { brushById, defaultLayout, editBrush, prefs, setPrefs } from './prefs'
import { isMac } from '../platform'
import { invertSelection, selectRect } from '../engine/selection'

export interface Command { id: string; label: string; group: string; keys: string; run: () => void; repeat?: boolean }
const tool = (t: Tool) => () => { E.settle(); set({ tool: t }) }
export const sized = () => { const t = get().tool, p = prefs(); return t === 'pencil' ? p.pencilId : t === 'eraser' ? p.eraserId : p.brushId }
const resize = (k: number) => () => {
  const t = get().tool
  if (t === 'blur' || t === 'smudge') { setPrefs(s => ({ retouch: { ...s.retouch, [t]: { ...s.retouch[t], size: Math.max(2, Math.round(s.retouch[t].size * k)) } } })); return }
  const b = brushById(sized()), n = k > 1 ? Math.max(b.size + 1, Math.round(b.size * k)) : Math.min(b.size - 1, Math.round(b.size * k)); editBrush(b.id, { size: Math.max(1, Math.min(600, n)) })
}
const layerStep = (d: number) => () => { const v = E.visualTracks(), i = v.findIndex(t => t.id === E.activeTrack()?.id), n = v[i + d]; if (n) E.setActive(n.id) }
let view: { fit(): void; actual(): void; center(): void; zoomBy(k: number): void } | null = null
export const bindView = (v: typeof view) => { view = v }

export const COMMANDS: Command[] = [
  { id: 'undo', label: 'Undo', group: 'Edit', keys: 'Mod+Z', run: () => void E.undo(), repeat: true },
  { id: 'redo', label: 'Redo', group: 'Edit', keys: 'Mod+Shift+Z', run: () => void E.redo(), repeat: true },
  { id: 'cut', label: 'Cut', group: 'Edit', keys: 'Mod+X', run: () => void E.cut() },
  { id: 'copy', label: 'Copy', group: 'Edit', keys: 'Mod+C', run: () => void E.copy() },
  { id: 'paste', label: 'Paste', group: 'Edit', keys: 'Mod+V', run: () => void E.paste() },
  { id: 'duplicate', label: 'Duplicate frame or clip', group: 'Edit', keys: 'Mod+D', run: () => E.duplicateFrames() },
  { id: 'delete', label: 'Delete selected item', group: 'Edit', keys: 'Delete', run: () => { const s = get(); if (s.selection) void E.deletePixels(); else if (s.focus === 'track' && s.selTracks.length && !s.selClips.length && prefs().workspace === 'studio') E.removeTracks(s.selTracks); else void import('../ui/menus').then(m => m.deleteSelection()) } },
  { id: 'selectAll', label: 'Select everything on the canvas', group: 'Edit', keys: 'Mod+A', run: () => { const p = E.project(); E.settle(); set({ selection: selectRect({ x: 0, y: 0, w: p.width, h: p.height }), tool: 'lasso' }) } },
  { id: 'deselect', label: 'Clear selection', group: 'Edit', keys: 'Escape', run: () => { E.settle(); if (get().menu) set({ menu: null }); else set({ selection: null, selClips: [], range: get().selection || get().selClips.length ? get().range : null }) } },
  { id: 'invert', label: 'Invert selection', group: 'Edit', keys: 'Mod+Shift+I', run: () => { const p = E.project(); E.settle(); set({ selection: invertSelection(get().selection, { x: 0, y: 0, w: p.width, h: p.height }) }) } },
  { id: 'save', label: 'Save', group: 'Project', keys: 'Mod+S', run: () => void E.save(true).then(ok => ok && toast('Saved')) },
  { id: 'export', label: 'Export', group: 'Project', keys: 'Mod+E', run: () => { E.pause(); openDialog({ type: 'export' }) } },
  { id: 'workspace', label: 'Switch between Classic and Studio', group: 'Project', keys: 'W', run: () => E.setWorkspace(prefs().workspace === 'classic' ? 'studio' : 'classic') },
  { id: 'help', label: 'Show keyboard shortcuts', group: 'Project', keys: 'F1', run: () => openDialog({ type: 'shortcuts' }) },
  { id: 'play', label: 'Play or pause', group: 'Animation', keys: 'Space', run: E.togglePlay },
  { id: 'nextFrame', label: 'Next frame', group: 'Animation', keys: 'ArrowRight', run: () => E.goTo(get().frame + 1, { sound: true }), repeat: true },
  { id: 'prevFrame', label: 'Previous frame', group: 'Animation', keys: 'ArrowLeft', run: () => E.goTo(get().frame - 1, { sound: true }), repeat: true },
  { id: 'nextDrawing', label: 'Next drawing', group: 'Animation', keys: '.', run: () => E.stepDrawing(1), repeat: true },
  { id: 'prevDrawing', label: 'Previous drawing', group: 'Animation', keys: ',', run: () => E.stepDrawing(-1), repeat: true },
  { id: 'first', label: 'First frame', group: 'Animation', keys: 'Home', run: () => E.goTo(0) },
  { id: 'last', label: 'Last frame', group: 'Animation', keys: 'End', run: () => E.goTo(E.length() - 1) },
  { id: 'addFrame', label: 'Add frame', group: 'Animation', keys: 'N', run: () => E.addFrame() },
  { id: 'holdMore', label: 'Hold frame longer', group: 'Animation', keys: '=', run: () => E.hold(1), repeat: true },
  { id: 'holdLess', label: 'Hold frame shorter', group: 'Animation', keys: '-', run: () => E.hold(-1), repeat: true },
  { id: 'onion', label: 'Onion skin on or off', group: 'Animation', keys: 'O', run: () => setPrefs(s => ({ onion: { ...s.onion, on: !s.onion.on } })) },
  { id: 'loop', label: 'Loop on or off', group: 'Animation', keys: 'L', run: () => { setPrefs(s => ({ loop: !s.loop })); E.refreshPlay() } },
  { id: 'split', label: 'Split clip at playhead', group: 'Timeline', keys: 'S', run: () => E.splitAt() },
  { id: 'group', label: 'Group', group: 'Timeline', keys: 'Mod+G', run: E.groupSelection },
  { id: 'ungroup', label: 'Ungroup', group: 'Timeline', keys: 'Mod+Shift+G', run: () => { const c = E.selectedClip(); if (c?.clip.kind === 'group') E.ungroup(c.clip.id) } },
  { id: 'leave', label: 'Close group', group: 'Timeline', keys: 'Backspace', run: () => E.closeTo(get().path.length - 2) },
  { id: 'brush', label: 'Brush', group: 'Tools', keys: 'B', run: tool('brush') }, { id: 'pencil', label: 'Pencil', group: 'Tools', keys: 'P', run: tool('pencil') },
  { id: 'eraser', label: 'Eraser', group: 'Tools', keys: 'E', run: tool('eraser') }, { id: 'fill', label: 'Fill', group: 'Tools', keys: 'G', run: tool('fill') },
  { id: 'lasso', label: 'Select', group: 'Tools', keys: 'M', run: tool('lasso') }, { id: 'move', label: 'Move', group: 'Tools', keys: 'V', run: tool('move') },
  { id: 'perspective', label: 'Perspective', group: 'Tools', keys: 'Shift+V', run: tool('perspective') }, { id: 'text', label: 'Text', group: 'Tools', keys: 'T', run: tool('text') },
  { id: 'eyedropper', label: 'Eyedropper', group: 'Tools', keys: 'I', run: tool('eyedropper') }, { id: 'blur', label: 'Blur', group: 'Tools', keys: 'Shift+B', run: tool('blur') },
  { id: 'smudge', label: 'Smudge', group: 'Tools', keys: 'Shift+S', run: tool('smudge') }, { id: 'shape', label: 'Shapes', group: 'Tools', keys: 'U', run: tool('shape') },
  { id: 'hand', label: 'Pan', group: 'Tools', keys: 'H', run: tool('hand') },
  { id: 'ruler', label: 'Ruler', group: 'Tools', keys: 'R', run: () => set(s => ({ ruler: { ...s.ruler, on: !s.ruler.on } })) },
  { id: 'mirror', label: 'Mirror drawing', group: 'Tools', keys: 'Shift+M', run: () => set(s => ({ mirror: { ...s.mirror, v: !(s.mirror.v || s.mirror.h), h: false } })) },
  { id: 'smaller', label: 'Smaller brush', group: 'Tools', keys: '[', run: resize(0.85), repeat: true }, { id: 'larger', label: 'Larger brush', group: 'Tools', keys: ']', run: resize(1.18), repeat: true },
  { id: 'swap', label: 'Swap colors', group: 'Tools', keys: 'X', run: () => setPrefs(s => ({ color: s.color2, color2: s.color })) },
  { id: 'addLayer', label: 'Add layer', group: 'Layers', keys: 'Mod+Shift+N', run: () => E.addTrack() }, { id: 'merge', label: 'Merge down', group: 'Layers', keys: 'Mod+M', run: () => { const t = E.activeTrack(); if (t) void E.mergeTracks(get().selTracks.length > 1 ? get().selTracks : [t.id]) } },
  { id: 'layerUp', label: 'Layer above', group: 'Layers', keys: 'ArrowUp', run: layerStep(1), repeat: true }, { id: 'layerDown', label: 'Layer below', group: 'Layers', keys: 'ArrowDown', run: layerStep(-1), repeat: true },
  { id: 'fit', label: 'Fit canvas', group: 'View', keys: 'Mod+0', run: () => view?.fit() }, { id: 'actual', label: 'Actual size', group: 'View', keys: 'Mod+1', run: () => view?.actual() }, { id: 'center', label: 'Center canvas', group: 'View', keys: 'Mod+2', run: () => view?.center() },
  { id: 'zoomIn', label: 'Zoom in', group: 'View', keys: 'Mod+=', run: () => view?.zoomBy(1.25), repeat: true }, { id: 'zoomOut', label: 'Zoom out', group: 'View', keys: 'Mod+-', run: () => view?.zoomBy(0.8), repeat: true },
  { id: 'grid', label: 'Grid on or off', group: 'View', keys: "Mod+'", run: () => { const g = E.project().guides; E.setProject({ guides: { ...g, grid: !g.grid, visible: true } }, 'Change grid') } },
  { id: 'full', label: 'Full-screen canvas', group: 'View', keys: 'F', run: () => set(s => ({ fullscreen: !s.fullscreen })) },
  { id: 'preview', label: 'Preview window', group: 'View', keys: 'Shift+P', run: () => setPrefs(s => ({ layout: { ...s.layout, preview: { ...s.layout.preview, open: !s.layout.preview.open } } })) },
  { id: 'resetLayout', label: 'Restore default layout', group: 'View', keys: '', run: () => { setPrefs({ layout: defaultLayout }); toast('Default layout restored') } },
]
export const command = (id: string) => COMMANDS.find(c => c.id === id)!
export const keysOf = (id: string) => prefs().shortcuts[id] ?? command(id)?.keys ?? ''
export const pretty = (k: string) => k.split('+').map((p, i, a) => p === '' && i === a.length - 1 ? '+' : ({ Mod: isMac ? '⌘' : 'Ctrl', Shift: isMac ? '⇧' : 'Shift', Alt: isMac ? '⌥' : 'Alt', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del', Escape: 'Esc' } as Record<string, string>)[p] ?? p).join(isMac ? '' : '+')
export const keyLabel = (id: string) => { const k = keysOf(id); return k ? pretty(k) : undefined }
/** "Mod+Shift+Z" for a key event. */
export function chord(e: KeyboardEvent): string {
  let k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  if (e.code.startsWith('Digit')) k = e.code.slice(5)
  else if (e.shiftKey && /^Key/.test(e.code)) k = e.code.slice(3)
  else if (e.shiftKey && !/^[A-Z]$/.test(k) && k.length === 1) return (e.ctrlKey || e.metaKey ? 'Mod+' : '') + (k === '+' ? '=' : k)
  return (e.ctrlKey || e.metaKey ? 'Mod+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k
}
let spaceUsed = false
export function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement, s = get()
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !(el instanceof HTMLInputElement && el.type === 'range') || el.isContentEditable) { if (e.key === 'Escape') el.blur(); return }
  if (s.screen !== 'editor') return
  if (s.dialog || s.board || s.tour) { if (e.key === 'Escape' && !s.busy) set({ dialog: null, board: false, tour: 0 }); return }
  const k = chord(e)
  let c = COMMANDS.find(x => keysOf(x.id) === k)
  if (!c && k === 'Backspace' ) c = command('delete')
  if (k === 'Backspace' && (s.selClips.length || s.selection || s.path.length < 2)) c = command('delete')
  if (!c && k === 'Mod+Y') c = command('redo')
  if (!c || (e.repeat && !c.repeat)) { if (c) e.preventDefault(); return }
  e.preventDefault()
  // Space also pans while it is held: it only counts as play when nothing was dragged in between.
  if (c.id === 'play' && k === 'Space') { spaceUsed = false; return }
  c.run()
}
export function onKeyUp(e: KeyboardEvent) {
  const el = e.target as HTMLElement
  if (e.code !== 'Space' || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || get().screen !== 'editor' || get().dialog || get().board || get().tour) return
  if (keysOf('play') === 'Space' && !spaceUsed) E.togglePlay()
}
export const usedSpace = () => { spaceUsed = true }
