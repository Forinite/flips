import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check as Tick } from 'lucide-react'
import * as DB from '../engine/storage'
import * as E from '../state/editor'
import { get, set, toast, useStore } from '../state/store'
import { setPrefs, usePrefs } from '../state/prefs'
import { onKey, onKeyUp } from '../state/shortcuts'
import { desktop, native } from '../platform'
import { Home, importProjects } from './Home'
import { Editor } from './Editor'
import { ownDragHandles } from './tap'
import { useMobile } from './mobile/useMobile'
import { MobileHome } from './mobile/MobileHome'
import { MobileEditor } from './mobile/MobileEditor'
import { Dialogs } from './Dialogs'
import { Button } from './kit'

function Menu() {
  const m = useStore(s => s.menu), ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => { if (!m) return; const r = ref.current!.getBoundingClientRect(); setPos({ x: Math.max(6, Math.min(m.x, innerWidth - r.width - 6)), y: Math.max(6, Math.min(m.y, innerHeight - r.height - 6)) }); ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus() }, [m])
  if (!m) return null
  const go = (d: number) => { const b = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = b.indexOf(document.activeElement as HTMLElement); b[(i + d + b.length) % b.length]?.focus() }
  return <><div className="veil" onClick={() => set({ menu: null })} onContextMenu={e => { e.preventDefault(); set({ menu: null }) }} /><div className="menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') set({ menu: null }); if (e.key === 'ArrowDown') { e.preventDefault(); go(1) } if (e.key === 'ArrowUp') { e.preventDefault(); go(-1) } }}>{m.items.map((i, n) => i.sep ? <hr key={n} /> : <button type="button" role="menuitem" key={n} className={i.danger ? 'danger' : ''} disabled={i.disabled} onClick={() => { set({ menu: null }); i.run?.() }}><span className="ck">{i.checked && <Tick size={14} />}</span>{i.label}{i.keys && <kbd>{i.keys}</kbd>}</button>)}</div></>
}
const STEPS: { at: string; title: string; text: string; ws?: 'classic' | 'studio' }[] = [
  { at: '#stage', title: 'Draw here', text: 'Pick a tool and draw on the page. You can draw past its edges too; only what is on the page gets exported.' },
  { at: '#tool-brush', title: 'Tools', text: 'Brushes, eraser, fill, selection and text live here. Each one remembers its own size and settings.' },
  { at: '.dock', title: 'Settings and layers', text: 'Brush settings and color are at the top. Layers keep parts of a drawing apart, so you can change one without touching the rest.' },
  { at: '#add-frame, .strip', title: 'Frames', text: 'Add a frame for each new drawing. Hold a drawing longer with + and -, or drag its edge in Studio.', ws: 'classic' },
  { at: '.onion', title: 'Onion skin', text: 'Shows the frames before and after as faint colored ghosts, so you can see how far things move.' },
  { at: '#play', title: 'Play', text: 'Press Space or this button to watch your animation. Change its speed with the frames-per-second box.' },
  { at: '.studio', title: 'Studio timeline', text: 'Studio shows every layer, sound and video on one timeline. Drag to move, drag edges to trim, and group clips into scenes.', ws: 'studio' },
  { at: '#export-btn', title: 'Export', text: 'Save a video, GIF, image sequence or sprite sheet. You can reopen this introduction from Help.' },
]
const PHONE: typeof STEPS = [
  { at: '#stage', title: 'Draw here', text: 'Draw with one finger or a pen. Two fingers move and zoom the page, and a two-finger tap undoes.', ws: 'classic' },
  { at: '#m-tools', title: 'Tools', text: 'Pick a tool here. The last button holds more of them. Drag the dots to move the bar to the other edge.' },
  { at: '#m-pal', title: 'Tool options', text: 'Brush, size, opacity and color for the tool in your hand. Drag it by the dots if it is in your way.' },
  { at: '#m-dock', title: 'Frames', text: 'Slide along your frames, press plus for a new one, and hold a frame for more options. Layers are on the left.' },
  { at: '#m-play', title: 'Play', text: 'Watch your animation. Onion skin, which shows nearby frames as ghosts, is in the menu at the top right.' },
  { at: '.m-tl', title: 'Studio timeline', text: 'Studio shows every layer, sound and video. Tap a clip to select it, then drag it or its edge.', ws: 'studio' },
  { at: '#m-movie', title: 'Make movie', text: 'Save a video, GIF, image sequence or sprite sheet. You can take this tour again from the menu.', ws: 'classic' },
]
function Tour() {
  const mobile = useMobile()
  return <TourSteps steps={mobile ? PHONE : STEPS} />
}
function TourSteps({ steps: STEPS }: { steps: { at: string; title: string; text: string; ws?: 'classic' | 'studio' }[] }) {
  const n = useStore(s => s.tour), [r, setR] = useState<DOMRect | null>(null), s = STEPS[n - 1]
  useEffect(() => { if (!s) return; if (s.ws) setPrefs({ workspace: s.ws }); const f = () => setR(document.querySelector(s.at)?.getBoundingClientRect() ?? null), t = setTimeout(f, 60); addEventListener('resize', f); return () => { clearTimeout(t); removeEventListener('resize', f) } }, [n])
  if (!s) return null
  const end = () => { set({ tour: 0 }); setPrefs({ toured: true, workspace: 'classic' }) }, w = Math.min(320, innerWidth - 24), big = r && (r.width > innerWidth * 0.4 && r.height > innerHeight * 0.3), x = r ? big ? r.left + r.width / 2 - w / 2 : r.right + w + 20 < innerWidth && r.height > 24 && r.left < innerWidth / 3 ? r.right + 14 : r.left + r.width / 2 - w / 2 : innerWidth / 2 - w / 2, y = r ? big ? r.top + 40 : r.top > innerHeight / 2 ? r.top - 190 : r.left < innerWidth / 3 ? r.top : r.bottom + 14 : 120
  return <div className="tour" role="dialog" aria-label="Introduction">{r && <i className="spot" style={{ left: r.left - 5, top: r.top - 5, width: r.width + 10, height: r.height + 10 }} />}<div className="tip-card" style={{ width: w, left: Math.max(12, Math.min(innerWidth - w - 12, x)), top: Math.max(12, Math.min(innerHeight - 200, y)) }}><small>{n} of {STEPS.length}</small><h3>{s.title}</h3><p>{s.text}</p><footer><Button onClick={end}>Skip</Button><span className="sp" />{n > 1 && <Button onClick={() => set({ tour: n - 1 })}>Back</Button>}<Button primary onClick={() => (n === STEPS.length ? end() : set({ tour: n + 1 }))}>{n === STEPS.length ? 'Start animating' : 'Next'}</Button></footer></div></div>
}
function Toasts() { const t = useStore(s => s.toasts); return <div className="toasts" aria-live="polite">{t.map(x => <div key={x.id} className={x.kind}>{x.text}{x.action && <button type="button" onClick={() => { x.action!.run(); set(s => ({ toasts: s.toasts.filter(q => q.id !== x.id) })) }}>{x.action.label}</button>}</div>)}</div> }
function Busy() { const b = useStore(s => s.busy); return b && <div className="scrim busy-box"><div role="status"><span className="spin" /><b>{b.label}</b>{b.progress !== null && <div className="progress"><i style={{ width: `${b.progress * 100}%` }} /></div>}{b.cancel && <Button onClick={b.cancel}>Cancel</Button>}</div></div> }

export function App() {
  const mobile = useMobile()
  useEffect(() => { document.documentElement.classList.toggle('is-mobile', mobile) }, [mobile])
  useEffect(ownDragHandles, [])
  const screen = useStore(s => s.screen), scale = usePrefs(s => s.uiScale), name = useStore(s => s.project?.name)
  useEffect(() => { document.documentElement.style.setProperty('--ui', String(scale)) }, [scale])
  useEffect(() => { document.title = name ? `${name} - FlipBClip` : 'FlipBClip'; desktop?.setTitle(document.title) }, [name])
  useEffect(() => {
    void navigator.storage?.persist?.()
    void (async () => {
      let open: { id: string; at: number } | null = null
      try { open = await DB.getKV('open') } catch (e) { console.error(e); toast('This device is blocking local storage, so projects cannot be saved.', 'error') }
      set({ screen: 'home' })
      // The marker is cleared on a normal close, so finding one means the app ended unexpectedly.
      if (open) { const c = (await DB.listCards()).find(x => x.id === open!.id); await DB.setKV('open', null); if (c) toast(`FlipBClip closed while "${c.name}" was open. It was last saved ${new Date(c.modified).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`, 'info', { label: 'Open it', run: () => void E.openProject(c.id) }) }
    })()
    const leave = (e: BeforeUnloadEvent) => { if (!desktop && get().screen === 'editor' && get().save !== 'saved') { e.preventDefault() } }
    const hide = () => { if (document.visibilityState === 'hidden' && get().screen === 'editor') { if (native) E.pause(); if (get().save === 'dirty') void E.save() } }
    const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].filter(x => x.type.startsWith('image/')); if (f.length && get().screen === 'editor' && !get().dialog && !E.hasClipboard()) void E.importFiles(f) }
    const err = (e: PromiseRejectionEvent) => console.error('Unhandled', e.reason)
    addEventListener('keydown', onKey); addEventListener('keyup', onKeyUp); addEventListener('beforeunload', leave); document.addEventListener('visibilitychange', hide); addEventListener('paste', paste); addEventListener('unhandledrejection', err)
    desktop?.onOpenFile((n, d) => void importProjects([new File([d], n)]))
    desktop?.onCloseRequest(async () => { if (get().screen !== 'editor') return true; E.pause(); E.settle(); if (get().save !== 'saved' && !(await E.save())) return false; await DB.setKV('open', null); return true })
    if (native) void import('@capacitor/app').then(({ App: A }) => A.addListener('backButton', () => { const s = get(); if (s.menu || s.dialog || s.board || s.drawer !== 'none' || s.sheet || s.pop || s.library || s.multi || s.tour) set({ menu: null, dialog: null, board: false, drawer: 'none', sheet: null, pop: null, library: false, multi: false, tour: 0 }); else if (s.screen === 'editor') { if (s.path.length > 1) E.closeTo(s.path.length - 2); else void E.closeProject() } else void A.exitApp() }))
    return () => { removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp); removeEventListener('beforeunload', leave); document.removeEventListener('visibilitychange', hide); removeEventListener('paste', paste); removeEventListener('unhandledrejection', err) }
  }, [])
  return <>{screen === 'home' ? (mobile ? <MobileHome /> : <Home />) : screen === 'editor' ? (mobile ? <MobileEditor /> : <Editor />) : <div className="splash" />}<Dialogs /><Menu />{screen === 'editor' && <Tour />}<Busy /><Toasts /></>
}
