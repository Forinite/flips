/** Perspective-correct drawing of a bitmap into an arbitrary quad (WebGL). */
import { Pt } from './types'
import { makeCanvas } from './surface'

let gl: WebGLRenderingContext | null = null
let cv: OffscreenCanvas | null = null
let prog: WebGLProgram | null = null
const VS = `attribute vec3 p;attribute vec2 u;varying vec2 v;void main(){v=u;gl_Position=vec4(p.xy,0.,p.z);}`
const FS = `precision mediump float;varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,v);}`

function init() {
  cv = makeCanvas(4, 4)
  gl = cv.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: true }) as WebGLRenderingContext | null
  if (!gl) return
  const sh = (type: number, src: string) => { const s = gl!.createShader(type)!; gl!.shaderSource(s, src); gl!.compileShader(s); return s }
  prog = gl.createProgram()!
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog)
}

/** Homography from the unit square to four points; returns the homogeneous weight at each corner. */
export function quadWeights(q: Pt[]): number[] | null {
  const [a, b, c, d] = q
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y
  const den = dx1 * dy2 - dx2 * dy1
  if (Math.abs(den) < 1e-6) return null
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den
  const w = [1, 1 + g, 1 + g + h, 1 + h]
  return w.some(v => v <= 1e-4) ? null : w
}

export function drawQuad(src: OffscreenCanvas, q: Pt[], W: number, H: number): OffscreenCanvas | null {
  if (!gl || gl.isContextLost()) init()
  const w = quadWeights(q)
  if (!gl || !cv || !prog || !w) return null
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  gl.useProgram(prog)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]], data: number[] = []
  for (const i of [0, 1, 2, 0, 2, 3]) data.push(((q[i].x / W) * 2 - 1) * w[i], (1 - (q[i].y / H) * 2) * w[i], w[i], uv[i][0], uv[i][1])
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW)
  const p = gl.getAttribLocation(prog, 'p'), u = gl.getAttribLocation(prog, 'u')
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 20, 0)
  gl.enableVertexAttribArray(u); gl.vertexAttribPointer(u, 2, gl.FLOAT, false, 20, 12)
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.drawArrays(gl.TRIANGLES, 0, 6)
  gl.deleteTexture(tex); gl.deleteBuffer(buf)
  return cv
}
