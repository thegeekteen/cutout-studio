import type { Pixels, Size } from './pixels'

// The same arithmetic as Pillow's resize, down to the rounding: results stay comparable with the first version.

const BITS = 22
const HALF = 1 << (BITS - 1)

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(x * Math.PI) / (x * Math.PI))
const FILTERS = {
  lanczos: { reach: 3, f: (x: number) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0) },
  bicubic: {
    reach: 2,
    f(x: number) {
      const a = -0.5
      x = Math.abs(x)
      if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1
      return x < 2 ? (((x - 5) * x + 8) * x - 4) * a : 0
    },
  },
}
export type Filter = keyof typeof FILTERS

interface Taps {
  from: Int32Array // first source position for each result position
  count: Int32Array
  most: number
  weights: Float64Array // `most` for each result position
}

function taps(from: number, to: number, filter: Filter): Taps {
  const { reach, f } = FILTERS[filter]
  const scale = from / to
  const wide = Math.max(scale, 1)
  const support = reach * wide
  const most = Math.ceil(support) * 2 + 1
  const t: Taps = { from: new Int32Array(to), count: new Int32Array(to), most, weights: new Float64Array(to * most) }
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * scale
    const a = Math.max(Math.trunc(centre - support + 0.5), 0)
    const b = Math.min(Math.trunc(centre + support + 0.5), from)
    let sum = 0
    for (let k = a; k < b; k++) sum += t.weights[i * most + k - a] = f((k - centre + 0.5) / wide)
    if (sum) for (let k = 0; k < b - a; k++) t.weights[i * most + k]! /= sum
    t.from[i] = a
    t.count[i] = b - a
  }
  return t
}

function fixed(t: Taps): Int32Array {
  return Int32Array.from(t.weights, (w) => Math.trunc(w * (1 << BITS) + (w < 0 ? -0.5 : 0.5)))
}

/** Resizes while the rows come in from the top, so that a very large picture never has to exist as a whole. */
export class RowResizer {
  readonly out: Uint8Array
  private across: Taps | null
  private down: Taps
  private a: Int32Array | null
  private d: Int32Array
  private kept: Uint8Array[] // the last rows, already resized across; a ring
  private seen = 0
  private made = 0
  private sums: Int32Array

  constructor(private from: Size, readonly to: Size, private channels: 3 | 4, filter: Filter = 'lanczos') {
    this.across = from[0] === to[0] ? null : taps(from[0], to[0], filter)
    this.a = this.across && fixed(this.across)
    this.down = taps(from[1], to[1], filter)
    this.d = fixed(this.down)
    this.kept = Array.from({ length: this.down.most }, () => new Uint8Array(to[0] * channels))
    this.sums = new Int32Array(to[0] * channels)
    this.out = new Uint8Array(to[0] * to[1] * channels)
  }

  push(rows: Uint8Array | Uint8ClampedArray) {
    const stride = this.from[0] * this.channels
    for (let at = 0; at < rows.length; at += stride) this.row(rows, at)
  }

  private row(rows: Uint8Array | Uint8ClampedArray, at: number) {
    const { channels: n, across, a } = this
    const line = this.kept[this.seen % this.kept.length]!
    if (!across || !a) line.set(rows.subarray(at, at + line.length))
    else {
      const w = this.to[0]
      for (let x = 0, o = 0; x < w; x++) {
        const count = across.count[x]!
        const first = x * across.most
        const start = at + across.from[x]! * n
        for (let c = 0; c < n; c++, o++) {
          let sum = HALF
          for (let k = 0, p = start + c; k < count; k++, p += n) sum += rows[p]! * a[first + k]!
          sum >>= BITS
          line[o] = sum < 0 ? 0 : sum > 255 ? 255 : sum
        }
      }
    }
    this.seen++
    const { down, d, sums } = this
    while (this.made < this.to[1] && down.from[this.made]! + down.count[this.made]! <= this.seen) {
      const y = this.made++
      const o = y * sums.length
      if (this.from[1] === this.to[1]) {
        this.out.set(this.kept[y % this.kept.length]!, o)
        continue
      }
      sums.fill(HALF)
      for (let k = 0; k < down.count[y]!; k++) {
        const src = this.kept[(down.from[y]! + k) % this.kept.length]!
        const weight = d[y * down.most + k]!
        if (weight) for (let i = 0; i < sums.length; i++) sums[i]! += src[i]! * weight
      }
      for (let i = 0; i < sums.length; i++) {
        const v = sums[i]! >> BITS
        this.out[o + i] = v < 0 ? 0 : v > 255 ? 255 : v
      }
    }
  }
}

/** See-through pixels must not bleed their hidden colour into the edge, so resize premultiplied. */
export function resize(p: Pixels, to: Size, filter: Filter = 'lanczos', opaque = false): Pixels {
  if (p.width === to[0] && p.height === to[1]) return { width: to[0], height: to[1], data: p.data.slice() }
  const r = new RowResizer([p.width, p.height], to, 4, filter)
  if (opaque) r.push(p.data)
  else {
    const line = new Uint8Array(p.width * 4)
    for (let y = 0; y < p.height; y++) {
      const at = y * line.length
      for (let i = 0; i < line.length; i += 4) {
        const a = p.data[at + i + 3]!
        for (let c = 0; c < 3; c++) {
          const v = p.data[at + i + c]! * a + 128
          line[i + c] = ((v >> 8) + v) >> 8
        }
        line[i + 3] = a
      }
      r.push(line)
    }
    const o = r.out
    for (let i = 0; i < o.length; i += 4) {
      const a = o[i + 3]!
      if (a === 0 || a === 255) continue
      for (let c = 0; c < 3; c++) o[i + c] = Math.min(Math.trunc((255 * o[i + c]!) / a), 255)
    }
  }
  return { width: to[0], height: to[1], data: r.out }
}

/** One channel of real numbers; for the model's mask. */
export function resizeFloat(src: Float32Array, from: Size, to: Size, filter: Filter = 'bicubic'): Float32Array {
  const [w, h] = from
  const across = taps(w, to[0], filter)
  const down = taps(h, to[1], filter)
  const mid = new Float32Array(to[0] * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < to[0]; x++) {
      let sum = 0
      for (let k = 0; k < across.count[x]!; k++) sum += src[y * w + across.from[x]! + k]! * across.weights[x * across.most + k]!
      mid[y * to[0] + x] = sum
    }
  const out = new Float32Array(to[0] * to[1])
  for (let y = 0; y < to[1]; y++)
    for (let k = 0; k < down.count[y]!; k++) {
      const weight = down.weights[y * down.most + k]!
      const from = (down.from[y]! + k) * to[0]
      for (let x = 0; x < to[0]; x++) out[y * to[0] + x]! += mid[from + x]! * weight
    }
  return out
}
