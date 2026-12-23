/**
 * Optional on-device AI for Magic Cut (MediaPipe interactive segmenter). The model is bundled at build time
 * when it can be downloaded; without it Magic Cut falls back to the built-in colour and edge segmenter.
 */
let seg: any = null, tried = false
const base = new URL('./ai/', document.baseURI).href
export async function aiReady(): Promise<boolean> {
  if (tried) return !!seg
  tried = true
  try {
    const r = await fetch(`${base}magic_touch.tflite`, { method: 'HEAD' })
    if (!r.ok || /html/.test(r.headers.get('content-type') ?? '')) return false
    const v: any = await import('@mediapipe/tasks-vision')
    if (!v.InteractiveSegmenter) return false
    seg = await v.InteractiveSegmenter.createFromOptions(await v.FilesetResolver.forVisionTasks(`${base}wasm`), { baseOptions: { modelAssetPath: `${base}magic_touch.tflite` }, outputCategoryMask: false, outputConfidenceMasks: true })
    return true
  } catch (e) { console.warn('AI segmenter unavailable', e); seg = null; return false }
}
/** Confidence (0…1) that each pixel belongs to the object under a point given in 0…1 coordinates. */
export function aiSegment(src: OffscreenCanvas, x: number, y: number): { data: Float32Array; w: number; h: number } | null {
  if (!seg) return null
  let out: { data: Float32Array; w: number; h: number } | null = null
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0)
  seg.segment(c, { keypoint: { x, y } }, (r: any) => { const m = r.confidenceMasks?.[r.confidenceMasks.length - 1]; if (m) out = { data: new Float32Array(m.getAsFloat32Array()), w: m.width, h: m.height } })
  return out
}
