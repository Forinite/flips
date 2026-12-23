// Bundles the optional on-device AI model for Magic Cut. The app works without it, so a failed download is only a warning.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite'
const out = 'public/ai', wasm = 'node_modules/@mediapipe/tasks-vision/wasm', file = `${out}/magic_touch.tflite`
if (existsSync(file)) { console.log('AI model already present'); process.exit(0) }
try {
  const r = await fetch(MODEL, { signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const b = Buffer.from(await r.arrayBuffer())
  if (b.length < 1e6 || b.toString('latin1', 4, 8) !== 'TFL3') throw new Error('unexpected file')
  mkdirSync(`${out}/wasm`, { recursive: true })
  for (const f of readdirSync(wasm)) copyFileSync(`${wasm}/${f}`, `${out}/wasm/${f}`)
  writeFileSync(file, b); console.log(`AI model bundled (${(b.length / 1e6).toFixed(1)} MB)`)
} catch (e) { console.warn(`::warning::Magic Cut AI model not bundled (${e.message}). The built-in cutter is used instead.`) }
