import { GIFEncoder, applyPalette, quantize } from 'gifenc'
let gif: any = null
self.onmessage = (e: MessageEvent) => {
  const m = e.data
  if (m.type === 'start') { gif = GIFEncoder(); return }
  if (m.type === 'end') { gif.finish(); const b = gif.bytes(); (self as any).postMessage({ type: 'done', bytes: b }, [b.buffer]); return }
  const px = new Uint8Array(m.pixels), { w, h, delay, transparent, repeat, colors } = m
  if (transparent) for (let i = 3; i < px.length; i += 4) { if (px[i] < 128) { px[i - 3] = px[i - 2] = px[i - 1] = px[i] = 0 } else px[i] = 255 }
  const format = transparent ? 'rgba4444' : 'rgb565'
  const palette = quantize(px, colors, { format, oneBitAlpha: !!transparent }), index = applyPalette(px, palette, format)
  const ti = transparent ? palette.findIndex((c: number[]) => c[3] === 0) : -1
  gif.writeFrame(index, w, h, { palette, delay, repeat, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: transparent ? 2 : -1 })
  ;(self as any).postMessage({ type: 'frame', size: gif.stream.bytesView().length })
}
