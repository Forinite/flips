export type Texture = 'none' | 'pencil' | 'chalk' | 'paint' | 'spray' | 'marker'
export interface Brush {
  id: string; name: string; group: 'draw' | 'paint' | 'effect' | 'custom'
  size: number; opacity: number; flow: number
  hardness: number      // 0 soft … 1 crisp
  spacing: number       // fraction of the tip
  stabilize: number     // 0…1
  sizePressure: number  // how much pressure drives size
  flowPressure: number  // how much pressure drives density
  speedThin: number     // thins fast strokes when there is no pen pressure
  scatter: number; angle: number; aspect: number
  grain: number; texture: Texture
  dark?: boolean        // builds shade with multiply
  pixel?: boolean       // hard, grid-aligned squares
  taper: number         // softens stroke ends
}
const b = (id: string, name: string, group: Brush['group'], o: Partial<Brush>): Brush => ({
  id, name, group, size: 12, opacity: 1, flow: 1, hardness: 1, spacing: 0.08, stabilize: 0.35, sizePressure: 0.6,
  flowPressure: 0, speedThin: 0, scatter: 0, angle: 0, aspect: 1, grain: 0, texture: 'none', taper: 0, ...o,
})
export const BRUSHES: Brush[] = [
  b('pen', 'Pen', 'draw', { size: 10, sizePressure: 0.35 }),
  b('pencil', 'Pencil', 'draw', { size: 7, opacity: 0.9, flow: 0.55, hardness: 0.7, grain: 0.75, texture: 'pencil', sizePressure: 0.3, flowPressure: 0.8, stabilize: 0.15 }),
  b('sketch', 'Sketch', 'draw', { size: 16, opacity: 0.7, flow: 0.22, hardness: 0.5, grain: 0.85, texture: 'pencil', sizePressure: 0.5, flowPressure: 0.9, stabilize: 0.1, aspect: 0.6, angle: 0.7 }),
  b('ink', 'Ink', 'draw', { size: 18, sizePressure: 0.95, speedThin: 0.6, taper: 1, stabilize: 0.55, spacing: 0.05 }),
  b('calligraphy', 'Calligraphy', 'draw', { size: 26, aspect: 0.18, angle: -0.78, sizePressure: 0.2, spacing: 0.03, stabilize: 0.45 }),
  b('pixel', 'Pixel', 'draw', { size: 4, pixel: true, sizePressure: 0, stabilize: 0, spacing: 1 }),
  b('marker', 'Marker', 'paint', { size: 34, opacity: 0.65, flow: 0.9, hardness: 0.92, aspect: 0.45, angle: 0.5, grain: 0.12, texture: 'marker', sizePressure: 0.1, spacing: 0.05 }),
  b('crayon', 'Crayon', 'paint', { size: 26, flow: 0.7, hardness: 0.75, grain: 1, texture: 'chalk', scatter: 0.08, sizePressure: 0.3, flowPressure: 0.4, spacing: 0.12, stabilize: 0.2 }),
  b('paint', 'Paint brush', 'paint', { size: 44, opacity: 0.95, flow: 0.5, hardness: 0.6, grain: 0.55, texture: 'paint', sizePressure: 0.7, flowPressure: 0.35, spacing: 0.05, taper: 0.6 }),
  b('soft', 'Soft brush', 'paint', { size: 60, flow: 0.28, hardness: 0.15, sizePressure: 0.4, flowPressure: 0.5, spacing: 0.08 }),
  b('airbrush', 'Airbrush', 'paint', { size: 110, flow: 0.07, hardness: 0, sizePressure: 0, flowPressure: 0.9, spacing: 0.08, grain: 0.15, texture: 'spray' }),
  b('dark-airbrush', 'Dark airbrush', 'paint', { size: 110, opacity: 0.8, flow: 0.06, hardness: 0, sizePressure: 0, flowPressure: 0.9, spacing: 0.08, dark: true }),
]
export const HARD_ERASER = b('eraser-hard', 'Hard eraser', 'draw', { size: 36, sizePressure: 0.3, stabilize: 0.2 })
export const SOFT_ERASER = b('eraser-soft', 'Soft eraser', 'draw', { size: 70, hardness: 0.1, flow: 0.3, sizePressure: 0.3, flowPressure: 0.4, stabilize: 0.2 })
