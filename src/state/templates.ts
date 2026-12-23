/** Starting points drawn by code: rough, original keys meant to be opened and redrawn. */
import { Clip, Comp, ID, Project, Track, identity } from '../engine/types'
import { newClip, newProject, newTrack } from '../engine/doc'
import { Ctx, Surface } from '../engine/surface'
import * as E from './editor'
import { Bundle } from './bundle'

type Drawing = (g: Ctx, w: number, h: number) => void
interface Lane { name: string; frames: { draw: Drawing; dur: number }[]; hold?: boolean }
export interface Template { id: string; name: string; note: string; fps: number; build: () => Lane[] }
const INK = '#23262d', RED = '#d9503f', SKY = '#4f8fb8'
const limb = (g: Ctx, pts: [number, number][], w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke() }

function ball(): Lane[] {
  const N = 12, frames = Array.from({ length: N }, (_, i) => {
    const t = i / N, y = 4 * t * (1 - t), v = Math.abs(1 - 2 * t), hit = i === 0
    return { dur: 1, draw: ((g, w, h) => {
      const r = h * 0.09, floor = h * 0.82, sq = hit ? 0.68 : 1 + 0.22 * v * (t > 0.06 && t < 0.94 ? 1 : 0), cy = floor - r * sq - y * h * 0.56
      g.save(); g.translate(w / 2, cy); g.scale(1 / Math.sqrt(sq) * (hit ? 1.12 : 1), sq); g.fillStyle = RED; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill()
      g.rotate(t * Math.PI * 2); g.strokeStyle = '#fff4e6'; g.lineWidth = r * 0.16; g.beginPath(); g.arc(0, 0, r * 0.62, 0.3, 1.9); g.stroke(); g.restore()
    }) as Drawing }
  })
  const shadow = Array.from({ length: N }, (_, i) => { const t = i / N, y = 4 * t * (1 - t); return { dur: 1, draw: ((g, w, h) => { g.fillStyle = `rgba(35,38,45,${0.34 - y * 0.24})`; g.beginPath(); g.ellipse(w / 2, h * 0.835, h * (0.1 + y * 0.05), h * 0.016, 0, 0, 7); g.fill() }) as Drawing } })
  return [{ name: 'Floor', hold: true, frames: [{ dur: N, draw: (g, w, h) => limb(g, [[w * 0.12, h * 0.838], [w * 0.88, h * 0.838]], h * 0.006, INK) }] }, { name: 'Shadow', frames: shadow }, { name: 'Ball', frames }]
}
/** Eight-pose walk: contact, down, passing, up, then the same on the other leg. */
function walk(): Lane[] {
  const pose = (i: number, near: boolean) => {
    const a = ((i + (near ? 0 : 4)) % 8) / 8 * Math.PI * 2, swing = Math.cos(a), lift = Math.max(0, -Math.sin(a))
    return { x: swing * 0.13, y: lift * 0.075, bend: 0.02 + lift * 0.075, arm: -swing }
  }
  const bob = [0.006, 0.02, 0, -0.012], body = (draw: (g: Ctx, w: number, h: number, i: number, hip: [number, number], u: number) => void) => Array.from({ length: 8 }, (_, i) => ({ dur: 2, draw: ((g, w, h) => { const u = h; draw(g, w, h, i, [w / 2, h * (0.56 + bob[i % 4])], u) }) as Drawing }))
  const side = (near: boolean, c: string) => body((g, w, h, i, [hx, hy], u) => {
    const p = pose(i, near), fx = w / 2 + p.x * u, fy = h * 0.88 - p.y * u, kx = (hx + fx) / 2 + p.bend * u + 0.012 * u, ky = (hy + fy) / 2 - p.bend * u * 0.35
    limb(g, [[hx, hy], [kx, ky], [fx, fy], [fx + 0.045 * u, fy + 0.004 * u - p.y * u * 0.2]], u * 0.028, c)
    const sy = hy - 0.2 * u, ex = hx + p.arm * 0.055 * u - 0.012 * u, ey = sy + 0.1 * u; limb(g, [[hx + 0.008 * u, sy], [ex, ey], [hx + p.arm * 0.11 * u + 0.03 * u, ey + 0.085 * u - Math.max(0, p.arm) * 0.03 * u]], u * 0.022, c)
  })
  return [{ name: 'Ground', hold: true, frames: [{ dur: 16, draw: (g, w, h) => limb(g, [[w * 0.1, h * 0.905], [w * 0.9, h * 0.905]], h * 0.005, INK) }] }, { name: 'Far arm and leg', frames: side(false, SKY) },
    { name: 'Body and head', frames: body((g, _w, _h, _i, [hx, hy], u) => { limb(g, [[hx, hy], [hx + 0.012 * u, hy - 0.22 * u]], u * 0.05, INK); g.fillStyle = INK; g.beginPath(); g.ellipse(hx + 0.028 * u, hy - 0.315 * u, 0.06 * u, 0.07 * u, 0.1, 0, 7); g.fill(); limb(g, [[hx + 0.084 * u, hy - 0.315 * u], [hx + 0.1 * u, hy - 0.3 * u]], u * 0.018, INK) }) }, { name: 'Near arm and leg', frames: side(true, RED) }]
}
function faces(): Lane[] {
  const at = (g: Ctx, w: number, h: number) => { g.translate(w / 2, h / 2); g.scale(h / 100, h / 100); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 1.8 }
  const eyes = (g: Ctx, open: number, look = 0) => { for (const x of [-11, 11]) { if (open < 0.15) { g.beginPath(); g.moveTo(x - 4.5, -4); g.quadraticCurveTo(x, -1.5, x + 4.5, -4); g.stroke(); continue } g.beginPath(); g.ellipse(x + look, -4, 3.1, 4.6 * open, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + look + 1, -4 - 1.7 * open, 1, 0, 7); g.fill(); g.fillStyle = INK } }
  const brows = (g: Ctx, y: number, tilt: number) => { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 6, -14 + y + tilt); g.lineTo(s * 16, -15 + y - tilt); g.stroke() } }
  const f = (e: number, by: number, bt: number, mouth: (g: Ctx) => void, look = 0): Drawing => (g, w, h) => { at(g, w, h); eyes(g, e, look); brows(g, by, bt); mouth(g) }
  const curve = (d: number, wd = 9) => (g: Ctx) => { g.beginPath(); g.moveTo(-wd, 12 - d * 0.3); g.quadraticCurveTo(0, 12 + d, wd, 12 - d * 0.3); g.stroke() }, open = (rx: number, ry: number) => (g: Ctx) => { g.fillStyle = '#7b2a2a'; g.beginPath(); g.ellipse(0, 13, rx, ry, 0, 0, 7); g.fill(); g.stroke(); g.fillStyle = INK }
  return [{ name: 'Head', hold: true, frames: [{ dur: 48, draw: (g, w, h) => { at(g, w, h); g.fillStyle = '#e9b48a'; g.beginPath(); g.ellipse(0, 0, 26, 30, 0, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#3b2a4d'; g.beginPath(); g.moveTo(-27, -6); g.quadraticCurveTo(-30, -36, 2, -35); g.quadraticCurveTo(31, -34, 27, -5); g.quadraticCurveTo(20, -22, 2, -20); g.quadraticCurveTo(-18, -20, -27, -6); g.fill(); limb(g, [[0, 1], [2.4, 5], [0, 6]], 1.4, INK) } }] },
    { name: 'Expression', frames: [{ dur: 8, draw: f(1, 0, 0, curve(2)) }, { dur: 2, draw: f(0, 1, 0, curve(2)) }, { dur: 8, draw: f(1, -2, 0, curve(9, 12)) }, { dur: 8, draw: f(1.25, -5, 0, open(5, 6.5)) }, { dur: 8, draw: f(0.75, 3, 3, curve(-5)) }, { dur: 8, draw: f(0.8, 0, -3, curve(-7), -1.5) }, { dur: 6, draw: f(1, 0, 0, curve(2)) }] }]
}
export const TEMPLATES: Template[] = [
  { id: 'ball', name: 'Bouncing ball', note: '12 frames with squash, stretch and shadow', fps: 24, build: ball },
  { id: 'walk', name: 'Walk cycle', note: '8 poses on twos, limbs on separate layers', fps: 24, build: walk },
  { id: 'faces', name: 'Character expressions', note: 'Blink, smile, surprise, anger and worry', fps: 12, build: faces },
]
function tracks(t: Template, w: number, h: number, create: (s: Surface) => ID, limit: any): Track[] {
  return t.build().map(l => { let at = 0; const clips: Clip[] = l.frames.map(f => { const s = new Surface(undefined, limit); s.ensure({ x: 0, y: 0, w, h }); s.ctx.save(); s.ctx.setTransform(1, 0, 0, 1, -s.x, -s.y); f.draw(s.ctx, w, h); s.ctx.restore(); s.home(); const c = newClip('cel', at, f.dur, { celId: create(s), tf: identity(w / 2, h / 2) }); at += f.dur; return c }); return { ...newTrack('draw', l.name, clips), holdLast: !!l.hold } })
}
export async function newFromTemplate(id: string, base: Partial<Project> & { name: string; width: number; height: number }, folder: ID | null = null) {
  const t = TEMPLATES.find(x => x.id === id)!, p = newProject({ name: base.name, width: base.width, height: base.height, fps: t.fps, background: { color: '#f6f3ec', transparent: false } })
  await E.createProject(p, folder)
  const c: Comp = { ...E.comp(), tracks: tracks(t, p.width, p.height, s => E.cels.create(s), E.workArea()) }
  E.commit('Start from template', { ...E.project(), comps: { ...E.project().comps, [c.id]: c } })
  E.history.reset()
  await E.save()
}
export function insertTemplate(id: string) {
  const t = TEMPLATES.find(x => x.id === id)!, p = E.project(), cels: Bundle['cels'] = new Map(), g: Comp = { id: 'tpl', name: t.name, tracks: tracks(t, p.width, p.height, s => { const i = 'k' + cels.size; cels.set(i, s); return i }, E.workArea()) }
  const len = Math.max(...g.tracks.map(x => x.clips.reduce((n, c) => n + c.dur, 0)))
  E.pasteBundle({ clips: [{ clip: newClip('group', 0, len, { compId: 'tpl', loop: 'loop', tf: identity(p.width / 2, p.height / 2) }), lane: 0, kind: 'group' }], comps: { tpl: g }, media: {}, cels }, `Add ${t.name.toLowerCase()}`)
}
