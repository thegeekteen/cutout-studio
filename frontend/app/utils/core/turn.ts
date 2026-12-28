import type { Pixels, Plane } from './pixels'
import { blank, plane } from './pixels'

/** Quarter turns clockwise. */
function quarter(w: number, h: number, n: number) {
  const [W, H] = n % 2 ? [h, w] : [w, h]
  const from = (x: number, y: number) =>
    n === 1 ? (h - 1 - x) * w + y : n === 2 ? (h - 1 - y) * w + w - 1 - x : n === 3 ? x * w + w - 1 - y : y * w + x
  return { W, H, from }
}

/** The size of the turned picture, and where each of its pixels comes from. */
function free(w: number, h: number, angle: number) {
  const a = (angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  const half = (u: number, v: number) => Math.ceil((Math.abs(u) + Math.abs(v)) / 2 - 1e-9) * 2
  const [ew, eh] = [w * cos, h * sin]
  // the middle stays the middle: an even or odd number of pixels, like before
  const W = half(ew, eh) + (w % 2)
  const H = half(w * sin, h * cos) + (h % 2)
  const from = (x: number, y: number) => {
    const [u, v] = [x + 0.5 - W / 2, y + 0.5 - H / 2]
    return [u * cos + v * sin + w / 2 - 0.5, v * cos - u * sin + h / 2 - 0.5] as const
  }
  return { W, H, from }
}

const right = (angle: number) => (angle % 90 === 0 ? ((Math.round(angle / 90) % 4) + 4) % 4 : -1)

/** A shape turned clockwise. */
export function turnPlane(p: Plane, angle: number): Plane {
  const n = right(angle)
  if (n === 0) return p
  if (n > 0) {
    const { W, H, from } = quarter(p.w, p.h, n)
    const out = plane(W, H)
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) out.d[i] = p.d[from(x, y)]!
    return out
  }
  const { W, H, from } = free(p.w, p.h, angle)
  const out = plane(W, H)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= p.w || y >= p.h ? 0 : p.d[y * p.w + x]!)
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const [u, v] = from(x, y)
      const [x0, y0] = [Math.floor(u), Math.floor(v)]
      const [fx, fy] = [u - x0, v - y0]
      const s = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
      out.d[i] = +(s >= 0.5)
    }
  return out
}

export const cubic = (t: number) => {
  const a = -0.5
  const [t2, t3] = [t * t, t * t * t]
  return [a * (t3 - 2 * t2 + t), (a + 2) * t3 - (a + 3) * t2 + 1, -(a + 2) * t3 + (2 * a + 3) * t2 - a * t, a * (t2 - t3)] as const
}

/** A picture turned clockwise. See-through edges keep their colours: all sums are premultiplied. */
export function turn(p: Pixels, angle: number): Pixels {
  const n = right(angle)
  if (n === 0) return p
  const { width: w, height: h } = p
  if (n > 0) {
    const { W, H, from } = quarter(w, h, n)
    const out = blank(W, H)
    const [a, b] = [new Uint32Array(p.data.buffer, p.data.byteOffset, w * h), new Uint32Array(out.data.buffer)]
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) b[i] = a[from(x, y)]!
    return out
  }
  const { W, H, from } = free(w, h, angle)
  const out = blank(W, H)
  for (let y = 0, o = 0; y < H; y++)
    for (let x = 0; x < W; x++, o += 4) {
      const [u, v] = from(x, y)
      if (u < -1 || v < -1 || u > w || v > h) continue
      const [x0, y0] = [Math.floor(u), Math.floor(v)]
      const [kx, ky] = [cubic(u - x0), cubic(v - y0)]
      let [r, g, b, a] = [0, 0, 0, 0]
      for (let j = 0; j < 4; j++) {
        const yy = y0 + j - 1
        if (yy < 0 || yy >= h) continue
        for (let i = 0; i < 4; i++) {
          const xx = x0 + i - 1
          if (xx < 0 || xx >= w) continue
          const q = (yy * w + xx) * 4
          const k = kx[i]! * ky[j]! * p.data[q + 3]!
          if (!k) continue
          r += k * p.data[q]!
          g += k * p.data[q + 1]!
          b += k * p.data[q + 2]!
          a += k
        }
      }
      if (a < 0.5) continue
      const put = (c: number, s: number) => (out.data[o + c] = Math.min(Math.max(s / a, 0), 255) + 0.5)
      put(0, r), put(1, g), put(2, b)
      out.data[o + 3] = Math.min(a, 255) + 0.5
    }
  return out
}
