import type { Frame, Stroke } from '../../types'
import { Refused } from './files'
import { blank, type Box, type Pixels, type Size } from './pixels'
import { cubic } from './turn'

// Cropping, turning and straightening a photo. The page uses the same sums to show it while you drag.

export const TILT = 20 // degrees, either way
export const WHOLE: Frame = { flip: false, turn: 0, tilt: 0, box: [0, 0, 1, 1] }
export const isWhole = (f: Frame) => !f.flip && !f.turn && !f.tilt && f.box.every((v, i) => Math.abs(v - WHOLE.box[i]!) < 1e-4)

/** The size after the quarter turns. */
export const turned = (turn: number, [w, h]: Readonly<Size>): Size => (turn % 2 ? [h, w] : [w, h])

/** The size of what is kept. Slightly less than a half goes down, so that a square stays one. */
export function sizeOf(f: Frame, size: Readonly<Size>): Size {
  const [W, H] = turned(f.turn, size)
  const long = (part: number, all: number) => Math.min(Math.max(Math.round(part * all - 1e-3), 1), all)
  return [long(f.box[2] - f.box[0], W), long(f.box[3] - f.box[1], H)]
}

/** The sizes of a finished photo: what is kept of it, its border, and both together. `most` limits the long side. */
export function planned([w, h]: Readonly<Size>, border: number, most = Infinity): { inner: Size; edge: number; total: Size } {
  const [long, thick] = [Math.max(w, h), (Math.min(w, h) * border) / 100]
  let [inner, edge]: [Size, number] = [[w, h], Math.round(thick)]
  if (long + 2 * edge > most) {
    edge = Math.round((most * thick) / (long + 2 * thick))
    const k = (most - 2 * edge) / long
    inner = [Math.max(Math.round(w * k), 1), Math.max(Math.round(h * k), 1)]
  }
  return { inner, edge, total: [inner[0] + 2 * edge, inner[1] + 2 * edge] }
}

/** Where a spot of the turned and straightened photo comes from: u = a·x + b·y + e, v = c·x + d·y + f. */
function source({ flip, turn, tilt }: Frame, [w, h]: Readonly<Size>) {
  const t = (tilt * Math.PI) / 180
  const [cos, sin] = [Math.cos(t), Math.sin(t)]
  const [W, H] = turned(turn, [w, h])
  const [across, down] = [[cos, sin], [-sin, cos]] as [Size, Size]
  const less = ([a, b]: Size): Size => [-a, -b]
  let [u, v] = ([[across, down], [down, less(across)], [less(across), less(down)], [less(down), across]] as const)[turn]
  if (flip) u = less(u)
  const from = ([a, b]: Size, middle: number) => middle - (a * W) / 2 - (b * H) / 2
  return { a: u[0], b: u[1], c: v[0], d: v[1], e: from(u, w / 2), f: from(v, h / 2) }
}

/** The kept part of a photo. Quarter turns and flips do not change a single pixel. `size` may differ by a pixel from what rounding gives. */
export function framed(p: Pixels, f: Frame, size = sizeOf(f, [p.width, p.height])): Pixels {
  const { width: w, height: h } = p
  const [W, H] = turned(f.turn, [w, h])
  const out = blank(...size)
  const [X, Y] = [Math.max(Math.min(Math.round(f.box[0] * W), W - out.width), 0), Math.max(Math.min(Math.round(f.box[1] * H), H - out.height), 0)]
  const within = (v: number, most: number) => (v < 0 ? 0 : v > most ? most : v)
  const m = source(f, [w, h])
  if (!f.tilt) {
    const [a, b] = [new Uint32Array(p.data.buffer, p.data.byteOffset, w * h), new Uint32Array(out.data.buffer)]
    for (let y = 0, i = 0; y < out.height; y++)
      for (let x = 0; x < out.width; x++, i++) {
        const [s, t] = [x + X + 0.5, y + Y + 0.5]
        b[i] = a[within(Math.floor(m.c * s + m.d * t + m.f), h - 1) * w + within(Math.floor(m.a * s + m.b * t + m.e), w - 1)]!
      }
    return out
  }
  for (let y = 0, o = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++, o += 4) {
      const [s, t] = [x + X + 0.5, y + Y + 0.5]
      const [u, v] = [m.a * s + m.b * t + m.e - 0.5, m.c * s + m.d * t + m.f - 0.5]
      const [x0, y0] = [Math.floor(u), Math.floor(v)]
      const [kx, ky] = [cubic(u - x0), cubic(v - y0)]
      let [r, g, b, a] = [0, 0, 0, 0] // premultiplied, so see-through edges keep their colours
      for (let j = 0; j < 4; j++) {
        const row = within(y0 + j - 1, h - 1) * w
        for (let i = 0; i < 4; i++) {
          const q = (row + within(x0 + i - 1, w - 1)) * 4
          const k = kx[i]! * ky[j]! * p.data[q + 3]!
          r += k * p.data[q]!
          g += k * p.data[q + 1]!
          b += k * p.data[q + 2]!
          a += k
        }
      }
      if (a < 0.5) continue
      out.data[o] = within(r / a, 255) + 0.5
      out.data[o + 1] = within(g / a, 255) + 0.5
      out.data[o + 2] = within(b / a, 255) + 0.5
      out.data[o + 3] = Math.min(a, 255) + 0.5
    }
  return out
}

/** Between spots of the photo as it came and of its kept part, `z` times as large. */
export function mapped(f: Frame, size: Readonly<Size>, z: number) {
  const m = source(f, size)
  const [W, H] = turned(f.turn, size)
  const [x0, y0] = [f.box[0] * W, f.box[1] * H]
  return {
    to: ([x, y]: readonly [number, number]): [number, number] => {
      const [u, v] = [x - m.e, y - m.f]
      return [(m.a * u + m.c * v - x0) * z, (m.b * u + m.d * v - y0) * z]
    },
    from: ([x, y]: readonly [number, number]): [number, number] => {
      const [s, t] = [x / z + x0, y / z + y0]
      return [m.a * s + m.b * t + m.e, m.c * s + m.d * t + m.f]
    },
  }
}

/** The brush work, for a picture of only the kept part. `most`: the long side of what the brush works on. */
export function follow(strokes: Stroke[], f: Frame, size: Size, most: number): Stroke[] {
  const k = Math.max(...size) / most
  const z = most / Math.max(...sizeOf(f, size))
  const round = (v: number) => Math.round(v * 10) / 10
  const { to } = mapped(f, size, z)
  const move = ([x, y]: readonly [number, number]) => to([x * k, y * k]).map(round) as [number, number]
  return strokes.map((s) => {
    const out: Stroke = { ...s, radius: round(s.radius * k * z), points: s.points.map(move) }
    if (s.box) {
      const [x0, y0, x1, y1] = s.box
      const all = ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const).map(move)
      const [xs, ys] = [all.map((q) => q[0]), all.map((q) => q[1])]
      out.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    return out
  })
}

// ---------- the frame while it is dragged: boxes in pixels of the turned photo ----------

/** How many times larger the box could be, seen from the middle of the photo, before a corner sticks out. */
function reach([x0, y0, x1, y1]: Box, [W, H]: Size, tilt: number) {
  const t = (tilt * Math.PI) / 180
  const [cos, sin] = [Math.cos(t), Math.sin(t)]
  const [cx, cy, a, b] = [(x0 + x1 - W) / 2, (y0 + y1 - H) / 2, (x1 - x0) / 2, (y1 - y0) / 2]
  const across = Math.abs(cx * cos + cy * sin) + a * cos + b * Math.abs(sin)
  const down = Math.abs(cy * cos - cx * sin) + a * Math.abs(sin) + b * cos
  return Math.min(W / 2 / across, H / 2 / down)
}

/** The same shape, as much smaller as it takes to have no empty corners. */
export function shrunk(box: Box, size: Size, tilt: number): Box {
  const k = Math.min(reach(box, size, tilt), 1)
  return k === 1 ? box : (box.map((v, i) => size[i % 2]! / 2 + (v - size[i % 2]! / 2) * k) as Box)
}

/** The largest box of this shape (width : height), in the middle. */
export function widest([W, H]: Size, tilt: number, ratio: number): Box {
  const k = reach([W / 2 - ratio, H / 2 - 1, W / 2 + ratio, H / 2 + 1], [W, H], tilt)
  return [W / 2 - ratio * k, H / 2 - k, W / 2 + ratio * k, H / 2 + k]
}

/** From one box to another, as far as it goes. The first one must be inside. */
export function towards(from: Box, to: Box, size: Size, tilt: number): Box {
  const inside = (b: Box) => reach(b, size, tilt) >= 1 - 1e-9
  if (inside(to)) return to
  const between = (t: number) => from.map((v, i) => v + (to[i]! - v) * t) as Box
  let [low, high] = [0, 1]
  for (let i = 0; i < 30; i++) {
    const half = (low + high) / 2
    if (inside(between(half))) low = half
    else high = half
  }
  return between(low)
}

/** What the page asks for, if it can be done. Null for the whole photo. */
export function checked(f: Frame | null): Frame | null {
  if (f === null) return null
  const { flip, turn, tilt, box } = f
  const ok = typeof flip === 'boolean' && [0, 1, 2, 3].includes(turn) && Math.abs(tilt) <= TILT
    && Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) && box[2] > box[0] && box[3] > box[1] && box.every((v) => v > -1e-3 && v < 1 + 1e-3)
  if (!ok) throw new Refused('That crop is not valid.')
  const clean: Frame = { flip, turn, tilt, box: box.map((v) => Math.min(Math.max(v, 0), 1)) as Box }
  return isWhole(clean) ? null : clean
}

/** CSS that shows the whole photo so that the spot `from` of the turned one is at the top left. `z`: the scale. */
export function lay(f: Frame, size: Readonly<Size>, z: number, from: readonly [number, number] = [0, 0]) {
  const m = source(f, size)
  const [x, y] = [-(m.a * m.e + m.c * m.f) - from[0], -(m.b * m.e + m.d * m.f) - from[1]]
  return {
    position: 'absolute', left: 0, top: 0, maxWidth: 'none', width: `${size[0] * z}px`, height: `${size[1] * z}px`,
    transformOrigin: '0 0', transform: `matrix(${[m.a, m.b, m.c, m.d, x * z, y * z].map((v) => v.toFixed(6))})`,
  } as const
}
