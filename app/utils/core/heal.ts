import type { Mark, Stroke } from '../../types'
import { Refused } from './files'
import { cover } from './imaging'
import { type Box, crop, type Pixels, type Plane, plane } from './pixels'
import { distance2, growSquare } from './shapes'

// Fills a small hole in a picture with what is around it.
//
// Copies small patches that match, first in a small copy and then finer: Wexler et al., "Space-Time Completion of
// Video" (2007), with the search of Barnes et al., "PatchMatch" (2009). Blurring alone would leave a smudge in the grain.

const SEARCHED = 40_000 // patches: above this, a level only takes over what the smaller one found
const ROUNDS = 5
const TRACES = 3 // pixels right next to the hole may still have something of what was there

interface Level {
  w: number
  h: number
  rgb: Float32Array
  hole: Uint8Array
  skip: Uint8Array // see-through: neither filled nor used
}

/** Half the size. What touches the hole belongs to it. */
function half(l: Level): Level {
  const [w, h] = [Math.ceil(l.w / 2), Math.ceil(l.h / 2)]
  const out: Level = { w, h, rgb: new Float32Array(w * h * 3), hole: new Uint8Array(w * h), skip: new Uint8Array(w * h) }
  for (let y = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, o++) {
      let n = 0
      for (let j = y * 2; j < Math.min(y * 2 + 2, l.h); j++)
        for (let i = x * 2; i < Math.min(x * 2 + 2, l.w); i++) {
          const p = j * l.w + i
          if (l.hole[p]) out.hole[o] = 1
          else if (l.skip[p]) out.skip[o] = 1
          else {
            n++
            for (let c = 0; c < 3; c++) out.rgb[o * 3 + c]! += l.rgb[p * 3 + c]!
          }
        }
      if (out.hole[o]) out.skip[o] = 0
      for (let c = 0; c < 3 && n; c++) out.rgb[o * 3 + c]! /= n
    }
  return out
}

/** Smooth colours in the hole, from ever smaller copies. */
function smooth(l: Level) {
  const { w, h, rgb, hole, skip } = l
  const sizes = [{ w, h, sum: rgb.slice(), n: Float32Array.from(hole, (v, i) => +!(v || skip[i])) }]
  for (let i = 0; i < sizes[0]!.n.length; i++) if (!sizes[0]!.n[i]) sizes[0]!.sum.fill(0, i * 3, i * 3 + 3)
  while (Math.max(sizes.at(-1)!.w, sizes.at(-1)!.h) > 1) {
    const s = sizes.at(-1)!
    const [W, H] = [Math.ceil(s.w / 2), Math.ceil(s.h / 2)]
    const to = { w: W, h: H, sum: new Float32Array(W * H * 3), n: new Float32Array(W * H) }
    for (let y = 0, i = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++, i++) {
        const o = (y >> 1) * W + (x >> 1)
        to.n[o]! += s.n[i]!
        for (let c = 0; c < 3; c++) to.sum[o * 3 + c]! += s.sum[i * 3 + c]!
      }
    for (let o = 0; o < to.n.length; o++)
      if (to.n[o]! > 1) {
        for (let c = 0; c < 3; c++) to.sum[o * 3 + c]! /= to.n[o]!
        to.n[o] = 1
      }
    sizes.push(to)
  }
  for (let k = sizes.length - 2; k >= 0; k--) {
    const [s, up] = [sizes[k]!, sizes[k + 1]!]
    for (let y = 0, i = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++, i++) {
        const rest = 1 - s.n[i]!
        if (rest <= 0) continue
        const [fx, fy] = [Math.min(Math.max(x / 2 - 0.25, 0), up.w - 1), Math.min(Math.max(y / 2 - 0.25, 0), up.h - 1)]
        const [x0, y0] = [Math.floor(fx), Math.floor(fy)]
        const [x1, y1] = [Math.min(x0 + 1, up.w - 1), Math.min(y0 + 1, up.h - 1)]
        const [tx, ty] = [fx - x0, fy - y0]
        for (let c = 0; c < 3; c++) {
          const at = (X: number, Y: number) => up.sum[(Y * up.w + X) * 3 + c]!
          s.sum[i * 3 + c]! += rest * ((at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty)
        }
        s.n[i] = 1
      }
  }
  for (let i = 0; i < hole.length; i++) if (hole[i]) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = sizes[0]!.sum[i * 3 + c]!
}

/** Where a patch may be copied from: all of it is known. */
function sources({ w, h, hole, skip }: Level, r: number, off = 0): Uint8Array | null {
  const no = growSquare({ w, h, d: hole.map((v, i) => v | skip[i]!) }, r + off).d
  let any = false
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      no[i] = +!(no[i] || x < r || y < r || x >= w - r || y >= h - r)
      any ||= !!no[i]
    }
  return any ? no : null
}

/** For each patch that touches the hole, the best one found elsewhere. */
interface Found {
  target: Int32Array // the middle of each patch
  place: Int32Array // for each pixel, its number in `target`, or -1
  from: Int32Array
  far: Float32Array // how different they are
}

function solve(l: Level, ok: Uint8Array, r: number, random: () => number, before: { level: Level; found: Found } | null, last: boolean): Found {
  const { w, h, rgb, hole, skip } = l
  const near = growSquare({ w, h, d: hole }, r).d
  const place = new Int32Array(w * h).fill(-1)
  let n = 0
  for (let i = 0; i < near.length; i++) if (near[i]) place[i] = n++
  const target = new Int32Array(n)
  for (let i = 0; i < place.length; i++) if (place[i]! >= 0) target[place[i]!] = i
  const from = new Int32Array(n)
  const far = new Float32Array(n)
  const good: number[] = []
  for (let i = 0, step = Math.max(Math.floor(w * h / 50_000), 1); i < ok.length; i += step) if (ok[i]) good.push(i)
  if (!good.length) good.push(ok.indexOf(1))

  const differ = (t: number, s: number, most: number) => {
    const [tx, ty] = [t % w, (t / w) | 0]
    const [a, b] = [Math.max(-r, -tx), Math.min(r, w - 1 - tx)]
    let sum = 0
    for (let j = Math.max(-r, -ty); j <= Math.min(r, h - 1 - ty); j++) {
      for (let i = a, p = t + j * w + a, q = s + j * w + a; i <= b; i++, p++, q++) {
        if (skip[p]) continue
        const [p3, q3] = [p * 3, q * 3]
        const d0 = rgb[p3]! - rgb[q3]!, d1 = rgb[p3 + 1]! - rgb[q3 + 1]!, d2 = rgb[p3 + 2]! - rgb[q3 + 2]!
        sum += d0 * d0 + d1 * d1 + d2 * d2
      }
      if (sum >= most) return Infinity
    }
    return sum
  }

  if (before) {
    // twice as large: the same places, and the odd pixels next to them
    const { level: s, found } = before
    for (let k = 0; k < n; k++) {
      const [x, y] = [target[k]! % w, (target[k]! / w) | 0]
      const q = found.place[(y >> 1) * s.w + (x >> 1)]!
      const f = q < 0 ? -1 : found.from[q]!
      const i = f < 0 ? -1 : (((f / s.w) | 0) * 2 + (y & 1)) * w + (f % s.w) * 2 + (x & 1)
      from[k] = i >= 0 && ok[i] ? i : good[Math.floor(random() * good.length)]!
    }
  } else for (let k = 0; k < n; k++) from[k] = good[Math.floor(random() * good.length)]!

  // what is farther inside is less certain
  const inside = distance2({ w, h, d: hole })
  const sure = Float32Array.from(target, (i) => 1.3 ** -Math.sqrt(inside[i]!))

  const search = () => {
    for (let k = 0; k < n; k++) far[k] = differ(target[k]!, from[k]!, Infinity)
    for (let round = 0; round < 3; round++) {
      const by = round % 2 ? -1 : 1
      for (let m = 0; m < n; m++) {
        const k = by > 0 ? m : n - 1 - m
        const t = target[k]!
        const attempt = (s: number) => {
          if (s === from[k] || !ok[s]) return
          const d = differ(t, s, far[k]!)
          if (d < far[k]!) far[k] = d, from[k] = s
        }
        const x = t % w
        if (by > 0 ? x > 0 : x < w - 1) {
          const o = place[t - by]!
          if (o >= 0) attempt(from[o]! + by)
        }
        const o = place[t - by * w] ?? -1
        if (o >= 0) attempt(from[o]! + by * w)
        for (let reach = Math.max(w, h); reach >= 1; reach /= 2) {
          const [fx, fy] = [from[k]! % w, (from[k]! / w) | 0]
          const X = Math.round(fx + (random() * 2 - 1) * reach), Y = Math.round(fy + (random() * 2 - 1) * reach)
          if (X >= 0 && Y >= 0 && X < w && Y < h) attempt(Y * w + X)
        }
      }
    }
  }

  /** Every pixel of the hole becomes what the patches over it say. */
  const vote = (sharp: boolean) => {
    for (let k = 0; k < n; k++) far[k] = differ(target[k]!, from[k]!, Infinity)
    const some = far.slice().sort()
    const typical = Math.max(some[Math.floor((n - 1) * 0.75)]!, 1)
    const weight = far.map((d, k) => sure[k]! * Math.exp(-d / typical / 2))
    const next = new Float32Array(3)
    const all: [number, Float32Array][] = []
    for (let i = 0; i < hole.length; i++) {
      if (!hole[i]) continue
      const [x, y] = [i % w, (i / w) | 0]
      let [sum, best, pick] = [0, -1, 0]
      next.fill(0)
      for (let dy = -Math.min(r, y); dy <= Math.min(r, h - 1 - y); dy++)
        for (let dx = -Math.min(r, x); dx <= Math.min(r, w - 1 - x); dx++) {
          const k = place[i + dy * w + dx]!
          if (k < 0) continue
          const q = from[k]! - dy * w - dx
          const m = weight[k]! + 1e-12
          if (sharp) {
            // one patch only, the closest first: an average would lose the grain
            const v = m / (1 + dx * dx + dy * dy)
            if (v > best) best = v, pick = q
            continue
          }
          sum += m
          for (let c = 0; c < 3; c++) next[c]! += rgb[q * 3 + c]! * m
        }
      all.push([i, sharp ? rgb.slice(pick * 3, pick * 3 + 3) : next.map((v) => v / sum)])
    }
    for (const [i, v] of all) rgb.set(v, i * 3)
  }

  if (before) vote(false)
  const rounds = n > SEARCHED ? 0 : last ? 2 : ROUNDS
  for (let k = 0; k < rounds; k++) {
    search()
    vote(last)
  }
  if (last && !rounds) vote(true)
  if (last) even(l, place, from)
  return { target, place, from, far }
}

const STEP = 14 // of 255: a larger difference is an edge, not another light

/** Copied from a lighter or darker place: takes the difference at the edge of the hole into it, smoothly. */
function even({ w, h, rgb, hole, skip }: Level, place: Int32Array, from: Int32Array) {
  const rest: Level = { w, h, rgb: new Float32Array(rgb.length), hole, skip: new Uint8Array(w * h).fill(1) }
  for (let i = 0; i < hole.length; i++) {
    if (hole[i] || skip[i] || place[i]! < 0) continue
    rest.skip[i] = 0
    const q = from[place[i]!]!
    for (let c = 0; c < 3; c++) rest.rgb[i * 3 + c] = Math.min(Math.max(rgb[i * 3 + c]! - rgb[q * 3 + c]!, -STEP), STEP)
  }
  smooth(rest)
  for (let i = 0; i < hole.length; i++) if (hole[i]) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.min(Math.max(rgb[i * 3 + c]! + rest.rgb[i * 3 + c]!, 0), 255)
}

/** The picture with the hole filled: every pixel where `hole` is not 0. Nothing else changes. */
export function heal(p: Pixels, hole: Plane): Pixels {
  const { width: w, height: h } = p
  const first: Level = { w, h, rgb: new Float32Array(w * h * 3), hole: hole.d.map((v) => +(v > 0)), skip: new Uint8Array(w * h) }
  let [known, asked] = [false, false]
  for (let i = 0; i < first.hole.length; i++) {
    for (let c = 0; c < 3; c++) first.rgb[i * 3 + c] = p.data[i * 4 + c]!
    if (first.hole[i]) asked = true
    else if (p.data[i * 4 + 3]! < 250) first.skip[i] = 1
    else known = true
  }
  const out: Pixels = { width: w, height: h, data: p.data.slice() }
  if (!asked) return out
  if (!known) throw new Refused('There is nothing around it to fill it with. Use a smaller brush.')

  // the largest patches that fit somewhere
  let r = 3
  while (r && !sources(first, r)) r--
  if (r) {
    const levels = [first]
    for (;;) {
      const l = levels.at(-1)!
      const deep = distance2({ w: l.w, h: l.h, d: l.hole }).reduce((a, b) => Math.max(a, b), 0)
      if (deep <= r * r || Math.min(l.w, l.h) < 8 * r) break
      const next = half(l)
      if (!sources(next, r)) break
      levels.push(next)
    }
    let seed = 1
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    smooth(levels.at(-1)!)
    let before: { level: Level; found: Found } | null = null
    for (let n = levels.length - 1; n >= 0; n--) {
      const level = levels[n]!
      before = { level, found: solve(level, sources(level, r, n ? 0 : TRACES) ?? sources(level, r)!, r, random, before, n === 0) }
    }
  } else smooth(first)

  // all of it, also where the brush was soft: otherwise a rim of the old colour stays
  for (let i = 0; i < first.hole.length; i++) if (first.hole[i]) for (let c = 0; c < 3; c++) out.data[i * 4 + c] = first.rgb[i * 3 + c]! + 0.5
  return out
}

// ---------- marks ----------

/** What a brush stroke covers, in a picture of this size. Nothing if it is all outside. */
export function markOf(s: Stroke, w: number, h: number): Mark | null {
  const r = s.radius + 2
  const [xs, ys] = [s.points.map((p) => p[0]), s.points.map((p) => p[1])]
  const [x0, y0] = [Math.max(Math.floor(Math.min(...xs) - r), 0), Math.max(Math.floor(Math.min(...ys) - r), 0)]
  const [x1, y1] = [Math.min(Math.ceil(Math.max(...xs) + r), w), Math.min(Math.ceil(Math.max(...ys) + r), h)]
  if (x1 <= x0 || y1 <= y0) return null
  const d = new Uint8Array((x1 - x0) * (y1 - y0))
  let any = false
  cover(x1 - x0, y1 - y0, { ...s, points: s.points.map(([x, y]) => [x - x0, y - y0]) }, 1, (i, m) => {
    d[i] = m * 255
    any ||= m > 0
  })
  return any ? { box: [x0, y0, x1, y1], d } : null
}
export const moved = (m: Mark, x: number, y: number): Mark => ({ d: m.d, box: [m.box[0] + x, m.box[1] + y, m.box[2] + x, m.box[3] + y] })

/** With enough around it to copy from. */
export function roomFor([x0, y0, x1, y1]: Box, w: number, h: number): Box {
  const pad = Math.round(Math.min(Math.max(Math.max(x1 - x0, y1 - y0) * 0.75, 40), 200))
  return [Math.max(x0 - pad, 0), Math.max(y0 - pad, 0), Math.min(x1 + pad, w), Math.min(y1 + pad, h)]
}

const JOINED = 400 // pixels: a group does not grow beyond this by itself

/** Marks close together are filled as one. */
export function groups(marks: Mark[], w: number, h: number): Mark[][] {
  const out: { box: Box; marks: Mark[] }[] = []
  for (const m of [...marks].sort((a, b) => a.box[1] - b.box[1])) {
    const g = out.find(({ box }) => {
      const [x0, y0, x1, y1] = roomFor(box, w, h)
      const both = [Math.min(box[0], m.box[0]), Math.min(box[1], m.box[1]), Math.max(box[2], m.box[2]), Math.max(box[3], m.box[3])]
      return m.box[0] < x1 && m.box[2] > x0 && m.box[1] < y1 && m.box[3] > y0 && Math.max(both[2]! - both[0]!, both[3]! - both[1]!) <= JOINED
    })
    if (!g) {
      out.push({ box: [...m.box], marks: [m] })
      continue
    }
    g.marks.push(m)
    g.box = [Math.min(g.box[0], m.box[0]), Math.min(g.box[1], m.box[1]), Math.max(g.box[2], m.box[2]), Math.max(g.box[3], m.box[3])]
  }
  return out.map((g) => g.marks)
}

export const boxOf = (marks: Mark[]): Box => [
  Math.min(...marks.map((m) => m.box[0])), Math.min(...marks.map((m) => m.box[1])), Math.max(...marks.map((m) => m.box[2])), Math.max(...marks.map((m) => m.box[3]))]

/** The marks as one plane, for this part of the picture. */
export function holeOf(marks: Mark[], [x0, y0, x1, y1]: Box): Plane {
  const out = plane(x1 - x0, y1 - y0)
  for (const { box: b, d } of marks) {
    const w = b[2] - b[0]
    for (let y = Math.max(b[1], y0); y < Math.min(b[3], y1); y++)
      for (let x = Math.max(b[0], x0); x < Math.min(b[2], x1); x++) {
        const o = (y - y0) * out.w + x - x0
        out.d[o] = Math.max(out.d[o]!, d[(y - b[1]) * w + x - b[0]]!)
      }
  }
  return out
}

/** All of it on one picture; the page does the same, one group at a time. */
export function healMarks(p: Pixels, marks: Mark[]): Pixels {
  const out: Pixels = { ...p, data: p.data.slice() }
  for (const g of groups(marks, p.width, p.height)) {
    const box = roomFor(boxOf(g), p.width, p.height)
    const [w, own] = [box[2] - box[0], holeOf(g, box)]
    const done = heal(crop(p, box), holeOf(marks, box))
    for (let i = 0; i < own.d.length; i++)
      if (own.d[i]) out.data.set(done.data.subarray(i * 4, i * 4 + 4), ((((i / w) | 0) + box[1]) * p.width + (i % w) + box[0]) * 4)
  }
  return out
}
