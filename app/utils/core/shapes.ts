import type { Plane } from './pixels'
import { plane } from './pixels'

// ---------- connected parts ----------

export interface Parts {
  count: number // without 0, which is everything that is off
  label: Int32Array
  area: Int32Array // by label
  box: Int32Array // four for each label: x0, y0, x1, y1
}

export function parts(on: Plane, diagonal: boolean): Parts {
  const { w, h, d } = on
  const label = new Int32Array(w * h)
  let up = new Int32Array(1024)
  let n = 0
  const root = (i: number) => {
    while (up[i]! !== i) i = up[i] = up[up[i]!]!
    return i
  }
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      if (!d[i]) continue
      let mine = 0
      const near = (l: number) => {
        if (!l) return
        l = root(l)
        if (!mine) mine = l
        else if (l < mine) mine = up[mine] = l
        else up[l] = mine
      }
      if (x) near(label[i - 1]!)
      if (y) {
        near(label[i - w]!)
        if (diagonal) {
          if (x) near(label[i - w - 1]!)
          if (x + 1 < w) near(label[i - w + 1]!)
        }
      }
      if (!mine) {
        mine = ++n
        if (n >= up.length) {
          const more = new Int32Array(up.length * 2)
          more.set(up)
          up = more
        }
        up[n] = n
      }
      label[i] = mine
    }
  const final = new Int32Array(n + 1)
  let count = 0
  for (let i = 1; i <= n; i++) final[i] = up[i] === i ? ++count : final[root(i)]!
  const area = new Int32Array(count + 1)
  const box = new Int32Array((count + 1) * 4)
  for (let i = 0; i <= count; i++) box.set([w, h, 0, 0], i * 4)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const l = (label[i] = final[label[i]!]!)
      area[l]!++
      const b = l * 4
      if (x < box[b]!) box[b] = x
      if (y < box[b + 1]!) box[b + 1] = y
      if (x >= box[b + 2]!) box[b + 2] = x + 1
      box[b + 3] = y + 1
    }
  return { count, label, area, box }
}

/** Fills enclosed gaps smaller than `below` pixels. The open background is never filled. */
export function fillHoles(solid: Plane, below: number): Plane {
  const { w, h, d } = solid
  const p = parts({ w, h, d: d.map((v) => +!v) }, false)
  const fill = new Uint8Array(p.count + 1)
  for (let l = 1; l <= p.count; l++) {
    const [x0, y0, x1, y1] = p.box.subarray(l * 4, l * 4 + 4) as unknown as [number, number, number, number]
    fill[l] = +(p.area[l]! < below && x0 > 0 && y0 > 0 && x1 < w && y1 < h)
  }
  return { w, h, d: d.map((v, i) => v || fill[p.label[i]!]!) }
}

export function pieces(solid: Plane): number {
  const p = parts(solid, true)
  let n = 0
  for (let l = 1; l <= p.count; l++) n += +(p.area[l]! >= 4)
  return n
}

// ---------- distance ----------

const FAR = 1e6

/** For every pixel that is on, the squared distance to the nearest one that is off; 0 for those. Exact. */
export function distance2({ w, h, d }: Plane): Float32Array {
  const out = new Float32Array(w * h)
  for (let i = 0; i < w; i++) out[i] = d[i] ? FAR : 0
  for (let i = w; i < out.length; i++) out[i] = d[i] ? out[i - w]! + 1 : 0
  for (let i = out.length - w - 1; i >= 0; i--) {
    const v = out[i + w]! + 1
    if (v < out[i]!) out[i] = v
  }
  const g = new Float64Array(w)
  const at = new Int32Array(w) // the parabolas that make up the lower edge
  const from = new Float64Array(w + 1)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let on = false
    for (let x = 0; x < w; x++) {
      const v = Math.min(out[row + x]!, FAR)
      g[x] = v * v
      on ||= v > 0
    }
    if (!on) continue
    let k = 0
    at[0] = 0
    from[0] = -Infinity
    from[1] = Infinity
    for (let x = 1; x < w; x++) {
      let s: number
      for (;;) {
        const p = at[k]!
        s = (g[x]! + x * x - g[p]! - p * p) / (2 * (x - p))
        if (s > from[k]!) break
        k--
      }
      at[++k] = x
      from[k] = s
      from[k + 1] = Infinity
    }
    k = 0
    for (let x = 0; x < w; x++) {
      while (from[k + 1]! < x) k++
      const p = at[k]!
      out[row + x] = (x - p) * (x - p) + g[p]!
    }
  }
  return out
}

const compare = (w: number, h: number, a: Float32Array, yes: (v: number) => boolean): Plane => {
  const out = plane(w, h)
  for (let i = 0; i < a.length; i++) out.d[i] = +yes(a[i]!)
  return out
}

/** Everything within `r` of what is on. */
export function grow(on: Plane, r: number): Plane {
  return within(distance2({ ...on, d: on.d.map((v) => +!v) }), on, r)
}
export const within = (away: Float32Array, { w, h }: Plane, r: number) => compare(w, h, away, (v) => v <= r * r)
export const shrink = (on: Plane, r: number) => compare(on.w, on.h, distance2(on), (v) => v > r * r)

/** Everything on within a square of `2 r + 1`. */
export function growSquare({ w, h, d }: Plane, r: number): Plane {
  const mid = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0, last = -FAR, i = y * w; x < w + r; x++) {
      if (x < w && d[i + x]) last = x
      if (x >= r && x - r < w && x - last <= 2 * r) mid[i + x - r] = 1
    }
  const out = plane(w, h)
  const last = new Int32Array(w).fill(-FAR)
  for (let y = 0; y < h + r; y++)
    for (let x = 0; x < w; x++) {
      if (y < h && mid[y * w + x]) last[x] = y
      if (y >= r && y - r < h && y - last[x]! <= 2 * r) out.d[(y - r) * w + x] = 1
    }
  return out
}

// ---------- blur ----------

/** A Gaussian blur of real numbers. The edges are mirrored. */
export function blur(a: Float32Array, w: number, h: number, sigma: number): Float32Array {
  // a wide blur leaves no detail, so it can be done on a smaller copy: the difference is far below one step of 255
  const by = Math.min(Math.floor(sigma / 8), Math.floor(Math.min(w, h) / 8))
  if (by > 1) {
    const [sw, sh] = [Math.ceil(w / by), Math.ceil(h / by)]
    const small = new Float32Array(sw * sh)
    for (let y = 0; y < sh * by; y++) {
      const row = Math.min(y, h - 1) * w
      const to = Math.floor(y / by) * sw
      for (let x = 0; x < sw * by; x++) small[to + Math.floor(x / by)]! += a[row + Math.min(x, w - 1)]!
    }
    for (let i = 0; i < small.length; i++) small[i]! /= by * by
    // making it smaller and larger again blurs a little too
    const soft = blur(small, sw, sh, Math.sqrt(sigma * sigma - ((by * by - 1) * 3) / 12) / by)
    const out = new Float32Array(w * h)
    const spot = (v: number, most: number) => {
      const p = Math.max((v + 0.5) / by - 0.5, 0)
      const lo = Math.min(Math.floor(p), most - 1)
      return [lo, Math.min(lo + 1, most - 1), p - lo] as const
    }
    const across = Array.from({ length: w }, (_, x) => spot(x, sw))
    for (let y = 0, i = 0; y < h; y++) {
      const [t, b, fy] = spot(y, sh)
      for (let x = 0; x < w; x++, i++) {
        const [l, r, fx] = across[x]!
        const top = soft[t * sw + l]! * (1 - fx) + soft[t * sw + r]! * fx
        const bottom = soft[b * sw + l]! * (1 - fx) + soft[b * sw + r]! * fx
        out[i] = top * (1 - fy) + bottom * fy
      }
    }
    return out
  }
  const r = Math.max(Math.round(sigma * 4), 1)
  const k = new Float64Array(r + 1)
  let sum = 0
  for (let i = 0; i <= r; i++) sum += (k[i] = Math.exp((-0.5 * i * i) / (sigma * sigma))) * (i ? 2 : 1)
  for (let i = 0; i <= r; i++) k[i]! /= sum
  const mirror = (i: number, n: number) => {
    if (n === 1) return 0
    while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i
    return i
  }
  const mid = new Float32Array(w * h)
  const line = new Float64Array(w + 2 * r)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let flat = true
    for (let x = 0; x < w; x++) {
      line[x + r] = a[row + x]!
      flat &&= a[row + x] === a[row]
    }
    if (flat) {
      mid.fill(a[row]!, row, row + w)
      continue
    }
    for (let x = 1; x <= r; x++) {
      line[r - x] = a[row + mirror(-x, w)]!
      line[r + w - 1 + x] = a[row + mirror(w - 1 + x, w)]!
    }
    for (let x = 0; x < w; x++) {
      let v = line[x + r]! * k[0]!
      for (let i = 1; i <= r; i++) v += (line[x + r - i]! + line[x + r + i]!) * k[i]!
      mid[row + x] = v
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const to = out.subarray(y * w, y * w + w)
    for (let i = -r; i <= r; i++) {
      const from = mirror(y + i, h) * w
      const weight = k[Math.abs(i)]!
      for (let x = 0; x < w; x++) to[x]! += mid[from + x]! * weight
    }
  }
  return out
}

// ---------- lines around shapes ----------

export type Line = Float64Array // x, y, x, y, ...

const DX = [1, 1, 0, -1, -1, -1, 0, 1] // clockwise, from the right; y goes down
const DY = [0, 1, 1, 1, 0, -1, -1, -1]

/** The pixels along every edge, outside and around gaps (Suzuki and Abe). The picture's own border must be off. */
export function outlines({ w, h, d }: Plane): Line[] {
  const f = Int32Array.from(d)
  const step = DX.map((x, i) => x + DY[i]! * w)
  const found: Line[] = []
  let n = 1
  for (let y = 1; y < h - 1; y++)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const v = f[i]!
      if (!v) continue
      let dir: number
      if (v === 1 && !f[i - 1]) dir = 4
      else if (v >= 1 && !f[i + 1]) dir = 0
      else continue
      n++
      const start = dir
      let first = -1
      for (let k = 0; k < 8; k++) {
        const e = (start + k) % 8
        if (f[i + step[e]!]) {
          first = e
          break
        }
      }
      if (first < 0) {
        f[i] = -n
        found.push(Float64Array.of(x, y))
        continue
      }
      const pts: number[] = []
      const end = i + step[first]!
      let at = i
      let back = first // where we came from, seen from `at`
      for (;;) {
        pts.push(at % w, Math.floor(at / w))
        let right = false
        let go = back
        for (let k = 1; k <= 8; k++) {
          go = (back - k + 16) % 8
          if (f[at + step[go]!]) break
          if (go === 0) right = true
        }
        if (right) f[at] = -n
        else if (f[at] === 1) f[at] = n
        const next = at + step[go]!
        if (next === i && at === end) break
        at = next
        back = (go + 4) % 8
      }
      found.push(Float64Array.from(pts))
    }
  return found
}

export function areaOf(p: Line): number {
  let a = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!
  return Math.abs(a) / 2
}

/** Takes the pixel steps out of a closed line. */
export function soften(p: Line, sigma: number): Line {
  const r = Math.trunc(sigma * 3)
  const n = p.length / 2
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2))
  const sum = k.reduce((a, b) => a + b)
  const out = new Float64Array(p.length)
  for (let i = 0; i < n; i++)
    for (let j = -r; j <= r; j++) {
      const q = (((i + j) % n) + n) % n
      out[i * 2]! += (p[q * 2]! * k[j + r]!) / sum
      out[i * 2 + 1]! += (p[q * 2 + 1]! * k[j + r]!) / sum
    }
  return out
}

/** Leaves out points of a closed line that are within `off` of the line without them (Douglas and Peucker). */
export function simplify(p: Line, off: number): Line {
  const n = p.length / 2
  const X = (i: number) => p[(i % n) * 2]!
  const Y = (i: number) => p[(i % n) * 2 + 1]!
  const farthest = (from: number) => {
    let [best, most] = [from, -1]
    for (let i = 0; i < n; i++) {
      const v = (X(i) - X(from)) ** 2 + (Y(i) - Y(from)) ** 2
      if (v > most) [best, most] = [i, v]
    }
    return best
  }
  let a = farthest(0)
  let b = farthest(a)
  if (a === b) return p.slice(0, 2)
  if (a > b) [a, b] = [b, a]
  const keep = new Set([a, b])
  const todo: [number, number][] = [[a, b], [b, a + n]]
  while (todo.length) {
    const [s, e] = todo.pop()!
    const [dx, dy] = [X(e) - X(s), Y(e) - Y(s)]
    const long = Math.hypot(dx, dy)
    let [best, most] = [-1, off]
    for (let i = s + 1; i < e; i++) {
      const [px, py] = [X(i) - X(s), Y(i) - Y(s)]
      const v = long ? Math.abs(px * dy - py * dx) / long : Math.hypot(px, py)
      if (v > most) [best, most] = [i, v]
    }
    if (best >= 0) {
      keep.add(best % n)
      todo.push([s, best], [best, e])
    }
  }
  return Float64Array.from([...keep].sort((x, y) => x - y).flatMap((i) => [X(i), Y(i)]))
}
