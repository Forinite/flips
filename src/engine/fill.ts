/** Flood fill on raw RGBA pixels. Pure and allocation-light so it can be tested and reused. */
export interface FillOptions { contiguous: boolean; tolerance: number; gap: number; expand: number }

/** Box dilation of a binary mask in two passes; r in pixels. */
export function dilate(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return src
  const tmp = new Uint8Array(src.length), out = new Uint8Array(src.length)
  for (let y = 0; y < h; y++) {
    let last = -1e9
    const o = y * w
    for (let x = 0; x < w; x++) { if (src[o + x]) last = x; if (x - last <= r) tmp[o + x] = 1 }
    last = 1e9
    for (let x = w - 1; x >= 0; x--) { if (src[o + x]) last = x; if (last - x <= r) tmp[o + x] = 1 }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 1 }
    last = 1e9
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1 }
  }
  return out
}

function flood(open: Uint8Array, w: number, h: number, sx: number, sy: number): Uint8Array {
  const out = new Uint8Array(w * h)
  if (!open[sy * w + sx]) return out
  const stack = [sx, sy]
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!, o = y * w
    if (out[o + x]) continue
    let l = x, r = x
    while (l > 0 && open[o + l - 1] && !out[o + l - 1]) l--
    while (r < w - 1 && open[o + r + 1] && !out[o + r + 1]) r++
    for (let i = l; i <= r; i++) out[o + i] = 1
    for (const ny of [y - 1, y + 1]) {
      if (ny < 0 || ny >= h) continue
      const p = ny * w
      for (let i = l; i <= r; i++) if (open[p + i] && !out[p + i]) { stack.push(i, ny); while (i <= r && open[p + i]) i++ }
    }
  }
  return out
}

/**
 * Returns coverage 0–255 for the filled region.
 * The region is grown a little underneath anti-aliased outlines so no pale fringe is left.
 */
export function floodFill(px: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, o: FillOptions): Uint8Array {
  const i0 = (sy * w + sx) * 4, a0 = px[i0 + 3], r0 = px[i0] * a0 / 255, g0 = px[i0 + 1] * a0 / 255, b0 = px[i0 + 2] * a0 / 255
  const tol = Math.max(1, o.tolerance / 100 * 255), n = w * h
  let open: Uint8Array = new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = px[j + 3], k = a / 255
    if (Math.abs(a - a0) <= tol && Math.abs(px[j] * k - r0) <= tol && Math.abs(px[j + 1] * k - g0) <= tol && Math.abs(px[j + 2] * k - b0) <= tol) open[i] = 1
  }
  let region: Uint8Array
  if (!o.contiguous) region = open
  else if (o.gap > 0) {
    // Thicken the walls until gaps close, fill, then give the thickness back without crossing the walls.
    const wall = new Uint8Array(n)
    for (let i = 0; i < n; i++) wall[i] = open[i] ? 0 : 1
    const thick = dilate(wall, w, h, o.gap), core = new Uint8Array(n)
    for (let i = 0; i < n; i++) core[i] = thick[i] ? 0 : 1
    let x = sx, y = sy
    if (!core[y * w + x]) { // started close to a line: look for the nearest open spot connected to it
      let best = Infinity
      const near = flood(open, w, h, sx, sy), R = o.gap * 3 + 2
      for (let yy = Math.max(0, sy - R); yy < Math.min(h, sy + R); yy++) for (let xx = Math.max(0, sx - R); xx < Math.min(w, sx + R); xx++) {
        const d = (xx - sx) ** 2 + (yy - sy) ** 2
        if (d < best && core[yy * w + xx] && near[yy * w + xx]) { best = d; x = xx; y = yy }
      }
    }
    region = core[y * w + x] ? flood(core, w, h, x, y) : flood(open, w, h, sx, sy)
    for (let i = 0; i < o.gap + 1; i++) { // geodesic growth stays inside open pixels
      const g = dilate(region, w, h, 1)
      for (let j = 0; j < n; j++) region[j] = region[j] || (g[j] && open[j]) ? 1 : 0
    }
  } else region = flood(open, w, h, sx, sy)
  const grown = o.expand > 0 ? dilate(region, w, h, o.expand) : region
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = region[i] ? 255 : grown[i] ? 254 : 0
  return out
}
