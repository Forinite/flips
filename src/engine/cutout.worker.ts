import { segment } from './cutout'
self.onmessage = (e: MessageEvent) => { const { px, w, h, labels, box } = e.data; const m = segment(px, w, h, { labels, box }); (self as any).postMessage(m, [m.buffer]) }
