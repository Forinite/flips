/**
 * Subject separation. A GrabCut-style segmenter that runs anywhere: colour models for subject and background
 * plus a minimum cut over the pixel grid. Labels: 0 unknown, 1 definitely subject, 2 definitely background.
 */
export interface Seeds { box?: { x: number; y: number; w: number; h: number }; labels: Uint8Array }

interface Gauss { w: number; m: number[]; inv: number[]; k: number }

function kmeans(px: Float32Array, idx: number[], k: number): Gauss[] {
  if (!idx.length) return []
  const c: number[][] = []
  for (let i = 0; i < k; i++) { const p = idx[Math.floor((i + 0.5) / k * idx.length)] * 3; c.push([px[p], px[p + 1], px[p + 2]]) }
  const lab = new Uint8Array(idx.length)
  for (let it = 0; it < 8; it++) {
    const s = c.map(() => [0, 0, 0, 0])
    idx.forEach((q, n) => {
      const p = q * 3; let b = 0, bd = Infinity
      for (let j = 0; j < k; j++) { const d = (px[p] - c[j][0]) ** 2 + (px[p + 1] - c[j][1]) ** 2 + (px[p + 2] - c[j][2]) ** 2; if (d < bd) { bd = d; b = j } }
      lab[n] = b; const t = s[b]; t[0] += px[p]; t[1] += px[p + 1]; t[2] += px[p + 2]; t[3]++
    })
    s.forEach((t, j) => { if (t[3]) c[j] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]] })
  }
  const out: Gauss[] = []
  for (let j = 0; j < k; j++) {
    let n = 0
    const v = [0, 0, 0, 0, 0, 0]
    idx.forEach((q, i) => {
      if (lab[i] !== j) return
      const p = q * 3, a = px[p] - c[j][0], b = px[p + 1] - c[j][1], d = px[p + 2] - c[j][2]
      v[0] += a * a; v[1] += a * b; v[2] += a * d; v[3] += b * b; v[4] += b * d; v[5] += d * d; n++
    })
    if (n < 3) continue
    const [xx, xy, xz, yy, yz, zz] = v.map((q, i) => q / n + (i === 0 || i === 3 || i === 5 ? 0.0008 : 0))
    const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C
    out.push({ w: n / idx.length, m: c[j], k: Math.log(Math.max(det, 1e-12)) / 2, inv: [A / det, B / det, C / det, (xx * zz - xz * xz) / det, (xy * xz - xx * yz) / det, (xx * yy - xy * xy) / det] })
  }
  return out
}
function cost(g: Gauss[], r: number, gg: number, b: number): number {
  let best = 60
  for (const q of g) {
    const x = r - q.m[0], y = gg - q.m[1], z = b - q.m[2], i = q.inv
    const e = 0.5 * (x * x * i[0] + 2 * x * y * i[1] + 2 * x * z * i[2] + y * y * i[3] + 2 * y * z * i[4] + z * z * i[5]) + q.k - Math.log(q.w)
    if (e < best) best = e
  }
  return best
}

/** Minimum cut on a 4-connected grid (Dinic). src/snk are per-pixel capacities; returns 1 for the subject side. */
export function gridCut(w: number, h: number, src: Float32Array, snk: Float32Array, right: Float32Array, down: Float32Array): Uint8Array {
  const n = w * h
  // Residuals to: right, left, down, up neighbours. Terminal links are reduced to a signed excess.
  const R = Float32Array.from(right), L = Float32Array.from(right), D = Float32Array.from(down), U = Float32Array.from(down)
  const t = new Float32Array(n)
  for (let i = 0; i < n; i++) t[i] = src[i] - snk[i]
  const level = new Int32Array(n), it = new Uint8Array(n), q = new Int32Array(n), EPS = 1e-4
  // L[i] holds capacity from i+1 back to i; U[i] capacity from i+w back to i
  const cap = (i: number, d: number) => d === 0 ? (i % w < w - 1 ? R[i] : 0) : d === 1 ? (i % w > 0 ? L[i - 1] : 0) : d === 2 ? (i < n - w ? D[i] : 0) : (i >= w ? U[i - w] : 0)
  const step = [1, -1, w, -w]
  const push = (i: number, d: number, f: number) => {
    if (d === 0) { R[i] -= f; L[i] += f } else if (d === 1) { L[i - 1] -= f; R[i - 1] += f } else if (d === 2) { D[i] -= f; U[i] += f } else { U[i - w] -= f; D[i - w] += f }
  }
  const path = new Int32Array(n), dirs = new Uint8Array(n)
  for (let phase = 0; phase < 400; phase++) {
    level.fill(-1); it.fill(0)
    let a = 0, z = 0, reached = false
    for (let i = 0; i < n; i++) if (t[i] > EPS) { level[i] = 0; q[z++] = i }
    while (a < z) {
      const i = q[a++]
      if (t[i] < -EPS) reached = true
      for (let d = 0; d < 4; d++) if (cap(i, d) > EPS) { const j = i + step[d]; if (level[j] < 0) { level[j] = level[i] + 1; q[z++] = j } }
    }
    if (!reached) break
    for (let s = 0; s < n; s++) {
      while (t[s] > EPS) {
        let len = 0, i = s, found = false
        path[0] = s
        for (;;) {
          if (t[i] < -EPS) { found = true; break }
          let moved = false
          while (it[i] < 4) {
            const d = it[i]
            if (cap(i, d) > EPS && level[i + step[d]] === level[i] + 1) { dirs[len] = d; i += step[d]; path[++len] = i; moved = true; break }
            it[i]++
          }
          if (moved) continue
          if (!len) break
          level[i] = -2; i = path[--len]; it[i]++
        }
        if (!found) break
        let f = Math.min(t[s], -t[i])
        for (let k = 0; k < len; k++) f = Math.min(f, cap(path[k], dirs[k]))
        for (let k = 0; k < len; k++) push(path[k], dirs[k], f)
        t[s] -= f; t[i] += f
      }
    }
  }
  const out = new Uint8Array(n)
  let a = 0, z = 0
  for (let i = 0; i < n; i++) if (t[i] > EPS) { out[i] = 1; q[z++] = i }
  while (a < z) { const i = q[a++]; for (let d = 0; d < 4; d++) if (cap(i, d) > EPS) { const j = i + step[d]; if (!out[j]) { out[j] = 1; q[z++] = j } } }
  return out
}

/** Separates the subject from its background. Returns a 0/1 mask the size of the input. */
export function segment(rgba: Uint8ClampedArray, w: number, h: number, seeds: Seeds, rounds = 3): Uint8Array {
  const n = w * h, px = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { px[i * 3] = rgba[i * 4] / 255; px[i * 3 + 1] = rgba[i * 4 + 1] / 255; px[i * 3 + 2] = rgba[i * 4 + 2] / 255 }
  const b = seeds.box, inBox = (i: number) => !b || (i % w >= b.x && i % w < b.x + b.w && Math.floor(i / w) >= b.y && Math.floor(i / w) < b.y + b.h)
  const fixed = new Uint8Array(n)
  let fg = new Uint8Array(n)
  for (let i = 0; i < n; i++) { fixed[i] = seeds.labels[i] || (rgba[i * 4 + 3] < 16 ? 2 : inBox(i) ? 0 : 2); fg[i] = fixed[i] === 1 || fixed[i] === 0 ? 1 : 0 }
  // Without a box, the image border is a good guess for background.
  if (!fixed.some(v => v === 2)) for (let i = 0; i < n; i++) { const x = i % w, y = Math.floor(i / w); if ((x < 2 || y < 2 || x >= w - 2 || y >= h - 2) && fixed[i] !== 1) { fixed[i] = 2; fg[i] = 0 } }
  const d2 = (i: number, j: number) => (px[i * 3] - px[j * 3]) ** 2 + (px[i * 3 + 1] - px[j * 3 + 1]) ** 2 + (px[i * 3 + 2] - px[j * 3 + 2]) ** 2
  let sum = 0, cnt = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x < w - 1) { sum += d2(i, i + 1); cnt++ } if (y < h - 1) { sum += d2(i, i + w); cnt++ } }
  const beta = 1 / Math.max(1e-6, 2 * sum / cnt), right = new Float32Array(n), down = new Float32Array(n), G = 24
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x < w - 1) right[i] = 1 + G * Math.exp(-beta * d2(i, i + 1)); if (y < h - 1) down[i] = 1 + G * Math.exp(-beta * d2(i, i + w)) }
  for (let r = 0; r < rounds; r++) {
    const fi: number[] = [], bi: number[] = []
    for (let i = 0; i < n; i++) (fg[i] ? fi : bi).push(i)
    if (!fi.length || !bi.length) break
    const F = kmeans(px, fi, 5), B = kmeans(px, bi, 5), src = new Float32Array(n), snk = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      if (fixed[i] === 1) src[i] = 1e4
      else if (fixed[i] === 2) snk[i] = 1e4
      else { const cf = cost(F, px[i * 3], px[i * 3 + 1], px[i * 3 + 2]), cb = cost(B, px[i * 3], px[i * 3 + 1], px[i * 3 + 2]), m = Math.min(cf, cb); src[i] = cb - m; snk[i] = cf - m }
    }
    const next = gridCut(w, h, src, snk, right, down)
    let same = true
    for (let i = 0; i < n; i++) if (next[i] !== fg[i]) { same = false; break }
    fg = next as Uint8Array<ArrayBuffer>
    if (same) break
  }
  return fg
}
