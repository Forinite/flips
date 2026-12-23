export type ID = string
export interface Rect { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

/** Content-space → parent-space placement. (ax, ay) is the anchor in content space. */
export interface Transform {
  x: number; y: number
  sx: number; sy: number
  rot: number // radians
  ax: number; ay: number
  /** Optional perspective: offsets for the four content corners (TL, TR, BR, BL). */
  corners?: [number, number, number, number, number, number, number, number]
}

export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'add' | 'darken' | 'lighten'
  | 'difference' | 'color' | 'soft-light' | 'hard-light' | 'glow'

export interface Effects {
  blur?: number
  glow?: number; glowColor?: string
  outline?: number; outlineColor?: string
  shadow?: number; shadowColor?: string
  pixelate?: number
  hue?: number; saturation?: number; brightness?: number; contrast?: number
}

export interface TextProps {
  value: string; font: string; size: number; weight: number; italic: boolean
  align: 'left' | 'center' | 'right'; color: string; spacing: number; lineHeight: number
  background: string | null; padding: number
}

export type ClipKind = 'cel' | 'image' | 'video' | 'audio' | 'group' | 'text'

/** Anything that occupies time on a track: a drawing exposure, media clip or nested group. */
export interface Clip {
  id: ID; kind: ClipKind; name?: string
  start: number; dur: number          // frames
  tf: Transform; opacity: number
  hidden?: boolean; muted?: boolean
  celId?: ID; mediaId?: ID; compId?: ID; text?: TextProps
  offset: number                      // frames trimmed from the head of the source
  loop?: 'none' | 'loop' | 'hold'     // groups: what happens past the end of the source
  volume: number; fadeIn?: number; fadeOut?: number
}

export type TrackKind = 'draw' | 'image' | 'video' | 'audio' | 'group' | 'text'
export interface Track {
  id: ID; kind: TrackKind; name: string
  visible: boolean; locked: boolean; muted: boolean
  opacity: number; blend: BlendMode
  clipping: boolean; alphaLock: boolean
  holdLast: boolean                   // keep the final drawing on screen until the scene ends
  collapsed: boolean
  fx: Effects
  clips: Clip[]                       // sorted by start, never overlapping
}

/** A timeline. The root animation and every group are both Comps. tracks[0] is the bottom layer. */
export interface Comp { id: ID; name: string; tracks: Track[] }

export interface RefItem {
  id: ID; kind: 'image' | 'note'; mediaId?: ID; text?: string; color?: string
  x: number; y: number; w: number; h: number; rot?: number
}

export interface Guides {
  grid: boolean; gridSize: number; gridOpacity: number
  center: boolean; snap: boolean; visible: boolean
  h: number[]; v: number[]
  perspective: 0 | 1 | 2 | 3; vanish: Pt[]; perspectiveSnap: boolean
}

export interface Project {
  id: ID; name: string; description: string
  width: number; height: number; fps: number
  background: { color: string; transparent: boolean; visible: boolean }
  rootId: ID
  comps: Record<ID, Comp>
  media: Record<ID, MediaMeta>
  guides: Guides
  refs: RefItem[]
  palette: string[]
  pixelArt: boolean
  created: number
}

export interface MediaMeta {
  id: ID; type: 'image' | 'audio' | 'video'; name: string; mime: string; size: number
  width?: number; height?: number; duration?: number; hasAudio?: boolean
}

export const BLENDS: { id: BlendMode; label: string; op: GlobalCompositeOperation }[] = [
  { id: 'normal', label: 'Normal', op: 'source-over' },
  { id: 'multiply', label: 'Multiply', op: 'multiply' },
  { id: 'darken', label: 'Darken', op: 'darken' },
  { id: 'screen', label: 'Screen', op: 'screen' },
  { id: 'lighten', label: 'Lighten', op: 'lighten' },
  { id: 'add', label: 'Add', op: 'lighter' },
  { id: 'glow', label: 'Glow', op: 'color-dodge' },
  { id: 'overlay', label: 'Overlay', op: 'overlay' },
  { id: 'soft-light', label: 'Soft light', op: 'soft-light' },
  { id: 'hard-light', label: 'Hard light', op: 'hard-light' },
  { id: 'difference', label: 'Difference', op: 'difference' },
  { id: 'color', label: 'Color', op: 'color' },
]
export const blendOp = (b: BlendMode) => BLENDS.find(x => x.id === b)?.op ?? 'source-over'

let n = 0
export const uid = (p = ''): ID =>
  p + Date.now().toString(36).slice(-5) + (n++ % 1296).toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 8)

export const identity = (ax = 0, ay = 0): Transform => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0, ax, ay })
export const isIdentity = (t: Transform) =>
  !t.x && !t.y && t.sx === 1 && t.sy === 1 && !t.rot && !t.corners
