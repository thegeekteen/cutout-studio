import type { Mark } from '../types'
import { blank, type Box, crop, type Pixels, type Plane, plane } from './pixels'
import { resize } from './resize'
import { distance2, grow, parts } from './shapes'

// Finds small marks that do not belong in a picture: letters, dots, dust. By contrast and size, not by reading.

export const MOST = 500 // marks at a time
export const STEP = 10 // of the slider
const FLOOR = 7 // of 255: less than this from what is around it is never a mark

/** `more` from 0 to 100 as a factor, 1 in the middle. */
const factor = (more: number, most: number) => most ** ((more - 50) / 50)

/** The picture without anything small: the middle value of each colour within `r`. */
function without(p: Pixels, r: number, channels = 3): Pixels {
  const k = Math.min(12 / r, 1) // a small copy is enough, and much quicker
  const small = resize(p, [Math.max(Math.round(p.width * k), 1), Math.max(Math.round(p.height * k), 1)], 'lanczos', true)
  const { width: w, height: h, data } = small
  const reach = Math.max(Math.round(r * k), 1)
  const out = { width: w, height: h, data: new Uint8Array(data.length).fill(255) }
  const seen = new Int32Array(256)
  for (let c = 0; c < channels; c++)
    for (let y = 0; y < h; y++) {
      const [y0, y1] = [Math.max(y - reach, 0), Math.min(y + reach, h - 1)]
      seen.fill(0)
      let [n, mid, below] = [0, 0, 0] // `below`: how many are darker than `mid`
      const column = (x: number, by: number) => {
        for (let j = y0; j <= y1; j++) {
          const v = data[(j * w + x) * 4 + c]!
          seen[v]! += by
          if (v < mid) below += by
        }
        n += by * (y1 - y0 + 1)
      }
      for (let x = 0; x < Math.min(reach, w); x++) column(x, 1)
      for (let x = 0; x < w; x++) {
        if (x + reach < w) column(x + reach, 1)
        if (x - reach > 0) column(x - reach - 1, -1)
        while (below * 2 > n) below -= seen[--mid]!
        while ((below + seen[mid]!) * 2 <= n && mid < 255) below += seen[mid++]!
        out.data[(y * w + x) * 4 + c] = mid
      }
    }
  return resize(out, [p.width, p.height], 'bicubic', true)
}

const thickness = (on: Plane) => 2 * Math.sqrt(distance2(on).reduce((a, b) => Math.max(a, b), 0))

/** The parts of a plane as marks, a little larger than what was found: soft edges go too. */
function asMarks(on: Plane, x: number, y: number): Mark[] {
  const p = parts(on, true)
  return Array.from({ length: p.count }, (_, n): Mark => {
    const l = n + 1
    const [x0, y0, x1, y1] = p.box.subarray(l * 4, l * 4 + 4) as unknown as Box
    const d = new Uint8Array((x1 - x0) * (y1 - y0))
    for (let j = y0, i = 0; j < y1; j++) for (let k = x0; k < x1; k++, i++) d[i] = p.label[j * on.w + k] === l ? 255 : 0
    return { box: [x0 + x, y0 + y, x1 + x, y1 + y], d }
  })
}
const softEdge = (thick: number) => Math.min(Math.max(thick * 0.2, 1.5), 4)

interface Seen {
  box: Box // the part of the picture that was looked at
  on: Plane // what differs, not grown
  back: Pixels // the same part without small things
  part: Pixels
}
/** What differs from its surroundings in the painted area. */
function look(p: Pixels, area: Mark, more: number): Seen | null {
  const [x0, y0, x1, y1] = area.box
  const [w0, h0] = [x1 - x0, y1 - y0]
  const padded = plane(w0 + 2, h0 + 2)
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) padded.d[(y + 1) * padded.w + x + 1] = +(area.d[y * w0 + x]! > 127)
  const r = Math.max(thickness(padded) / 2, 3) // half as high as the painted stroke: letters are thinner than that
  const pad = Math.ceil(r * 1.5) + 2
  const box: Box = [Math.max(x0 - pad, 0), Math.max(y0 - pad, 0), Math.min(x1 + pad, p.width), Math.min(y1 + pad, p.height)]
  const part = crop(p, box)
  const [w, h] = [part.width, part.height]
  const back = without(part, r)
  const inside = plane(w, h)
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) inside.d[(y + y0 - box[1]) * w + x + x0 - box[0]] = +(area.d[y * w0 + x]! > 127)

  // letters stand out better once the finest grain is gone
  const soft = r > 24 ? resize(resize(part, [Math.ceil((w * 24) / r), Math.ceil((h * 24) / r)], 'lanczos', true), [w, h], 'bicubic', true) : part
  const off = blank(w, h)
  for (let i = 0; i < w * h; i++) {
    if (part.data[i * 4 + 3]! < 250) continue
    for (let c = 0; c < 3; c++) off.data[i * 4] = Math.max(off.data[i * 4]!, Math.abs(soft.data[i * 4 + c]! - back.data[i * 4 + c]!))
  }
  const grain = without(off, r, 1).data
  const on = plane(w, h)
  let any = false
  // every step adds to the ones before: a letter that runs into its surroundings at one step was found at an earlier one
  for (let step = 0; step <= more; step += STEP) {
    const least = (i: number) => Math.max(FLOOR * 2, grain[i * 4]! * 3) / factor(step, 3)
    const maybe = plane(w, h)
    for (let i = 0; i < maybe.d.length; i++) maybe.d[i] = +(off.data[i * 4]! > Math.max(least(i) * 0.5, FLOOR / factor(step, 1.6)))
    const q = parts(maybe, true)
    const [strong, within] = [new Uint8Array(q.count + 1), new Int32Array(q.count + 1)]
    for (let i = 0; i < maybe.d.length; i++) {
      if (!inside.d[i]) continue
      within[q.label[i]!]!++
      if (off.data[i * 4]! > least(i)) strong[q.label[i]!] = 1
    }
    for (let i = 0; i < maybe.d.length; i++) {
      const l = q.label[i]!
      // what goes on outside the painted area is a part of the picture
      if (l && inside.d[i] && strong[l] && within[l]! >= 3 && within[l]! >= q.area[l]! * 0.4) any = !!(on.d[i] = 1)
    }
  }
  return any ? { box, on, back, part } : null
}

/** Letters and dots inside a roughly painted area. The larger `more`, the more counts as one, 0 to 100. */
export function marksIn(p: Pixels, area: Mark, more = 50): Mark[] {
  const s = look(p, area, more)
  return s ? asMarks(grow(s.on, softEdge(thickness(s.on))), s.box[0], s.box[1]).slice(0, MOST) : []
}

type Colour = [number, number, number]
const far = (a: Colour, b: Colour) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const double = (a: number, b: number) => Math.abs(Math.log2(a / b)) // 1: twice as large, or half

/** Marks in the whole picture that look like the one in `sample`. Empty when there is none in it. */
export function marksLike(p: Pixels, sample: Mark, more = 50): { marks: Mark[]; all: number } {
  const s = look(p, sample, 50)
  if (!s) return { marks: [], all: 0 }
  // the largest one that was painted over
  const q = parts(s.on, true)
  let l = 1
  for (let i = 2; i <= q.count; i++) if (q.area[i]! > q.area[l]!) l = i
  const one = { ...s.on, d: Uint8Array.from(q.label, (v) => +(v === l)) }
  const [bx0, by0, bx1, by1] = q.box.subarray(l * 4, l * 4 + 4) as unknown as Box
  const size = Math.max(bx1 - bx0, by1 - by0)

  // so large that a smaller copy tells enough
  const k = Math.min(10 / size, 1)
  const [W, H] = [Math.max(Math.round(p.width * k), 1), Math.max(Math.round(p.height * k), 1)]
  const small = k < 1 ? resize(p, [W, H], 'lanczos', true) : p
  const r = Math.max(Math.ceil(size * k * 0.8), 2)
  const { data } = small

  /** What is around each pixel, without the pixel's own mark: the average of a frame around it. */
  const [inner, outer] = [r, r * 2]
  const sums = [0, 1, 2].map((c) => summed(data, W, H, c))
  const around1 = (x: number, y: number, c: number) => {
    const [a, n] = total(sums[c]!, W, H, x, y, outer)
    const [b, m] = total(sums[c]!, W, H, x, y, inner)
    return n > m ? (a - b) / (n - m) : a / n
  }

  // the sample, measured in the same way as the others will be
  const [mx, my] = [((s.box[0] + (bx0 + bx1) / 2) * k) | 0, ((s.box[1] + (by0 + by1) / 2) * k) | 0]
  const colour: Colour = [0, 0, 0]
  let n = 0
  const core = shrinkOnce(one)
  for (let i = 0; i < core.d.length; i++)
    if (core.d[i]) {
      n++
      for (let c = 0; c < 3; c++) colour[c]! += s.part.data[i * 4 + c]!
    }
  for (let c = 0; c < 3; c++) colour[c]! /= n
  const base = [0, 1, 2].map((c) => around1(mx, my, c)) as Colour
  const step = colour.map((v, c) => v - base[c]!) as Colour
  const long = Math.max(far(colour, base), 1)

  // what differs in the same direction, or has the same colour on another background
  const on = plane(W, H)
  const least = Math.max(long * 0.45, FLOOR)
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const o = i * 4
      if (data[o + 3]! < 250) continue
      const [d0, d1, d2] = [data[o]! - around1(x, y, 0), data[o + 1]! - around1(x, y, 1), data[o + 2]! - around1(x, y, 2)]
      const along = (d0 * step[0] + d1 * step[1] + d2 * step[2]) / long
      on.d[i] = +(along > least || (Math.hypot(data[o]! - colour[0], data[o + 1]! - colour[1], data[o + 2]! - colour[2]) < Math.max(long * 0.35, 20) && Math.hypot(d0, d1, d2) > FLOOR * 2))
    }
  const found = parts(on, true)
  const mine = { area: 0, w: 0, h: 0 }
  for (let y = Math.max(my - r, 0); y <= Math.min(my + r, H - 1); y++)
    for (let x = Math.max(mx - r, 0); x <= Math.min(mx + r, W - 1); x++) {
      const m = found.label[y * W + x]!
      if (m && found.area[m]! > mine.area) Object.assign(mine, { area: found.area[m]!, w: found.box[m * 4 + 2]! - found.box[m * 4]!, h: found.box[m * 4 + 3]! - found.box[m * 4 + 1]! })
    }
  if (!mine.area || mine.area > q.area[l]! * k * k * 3 + 4) Object.assign(mine, { area: Math.max(q.area[l]! * k * k, 1), w: (bx1 - bx0) * k, h: (by1 - by0) * k })

  const limit = 0.6 * factor(more, 1.7)
  const sum = new Float64Array((found.count + 1) * 3)
  for (let i = 0; i < found.label.length; i++) if (found.label[i]) for (let c = 0; c < 3; c++) sum[found.label[i]! * 3 + c]! += data[i * 4 + c]!
  const close: { l: number; off: number }[] = []
  for (let m = 1; m <= found.count; m++) {
    const area = found.area[m]!
    const [x0, y0, x1, y1] = found.box.subarray(m * 4, m * 4 + 4) as unknown as Box
    const [w, h] = [x1 - x0, y1 - y0]
    if (area > mine.area * 6 || area * 6 < mine.area || Math.max(w, h) > 3 * Math.max(mine.w, mine.h)) continue
    const c = [0, 1, 2].map((e) => sum[m * 3 + e]! / area) as Colour
    const [x, y] = [(x0 + x1) >> 1, (y0 + y1) >> 1]
    const here = c.map((v, e) => v - around1(x, y, e)) as Colour
    const off = Math.hypot(Math.min(far(c, colour), far(here, step)) / Math.max(long, 40), double(area, mine.area) * 0.5, double((w * h) / area, (mine.w * mine.h) / mine.area) * 0.7, double(w / h, mine.w / mine.h) * 0.5)
    if (off <= limit) close.push({ l: m, off })
  }
  close.sort((a, b) => a.off - b.off)
  const edge = softEdge(Math.min(bx1 - bx0, by1 - by0))
  const marks = close.slice(0, MOST).map(({ l: m }): Mark => {
    // back at the full size, a little larger
    const [x0, y0, x1, y1] = found.box.subarray(m * 4, m * 4 + 4) as unknown as Box
    const pad = Math.ceil(edge) + 1
    const box: Box = [Math.max(Math.floor(x0 / k) - pad, 0), Math.max(Math.floor(y0 / k) - pad, 0), Math.min(Math.ceil(x1 / k) + pad, p.width), Math.min(Math.ceil(y1 / k) + pad, p.height)]
    const part = plane(box[2] - box[0], box[3] - box[1])
    for (let y = box[1], i = 0; y < box[3]; y++)
      for (let x = box[0]; x < box[2]; x++, i++) part.d[i] = +(found.label[Math.min(Math.floor((y + 0.5) * k), H - 1) * W + Math.min(Math.floor((x + 0.5) * k), W - 1)] === m)
    const d = grow(part, edge + 0.5 / k - 0.5).d
    return { box, d: d.map((v) => v * 255) }
  })
  // the one that was marked is always among them
  const own = asMarks(grow(one, edge), s.box[0], s.box[1])[0]!
  if (marks.some(({ box: b }) => b[0] < own.box[2] && b[2] > own.box[0] && b[1] < own.box[3] && b[3] > own.box[1])) return { marks, all: close.length }
  return { marks: [own, ...marks.slice(0, MOST - 1)], all: close.length + 1 }
}

/** Without its outermost pixels, unless nothing would be left. */
function shrinkOnce(on: Plane): Plane {
  const d = distance2(on).map((v) => +(v > 1))
  return d.some((v) => v) ? { ...on, d: Uint8Array.from(d) } : on
}

/** Sums of everything above and to the left, for quick averages. */
function summed(data: Pixels['data'], w: number, h: number, c: number): Float64Array {
  const out = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += data[(y * w + x) * 4 + c]!
      out[(y + 1) * (w + 1) + x + 1] = out[y * (w + 1) + x + 1]! + row
    }
  return out
}
function total(s: Float64Array, w: number, h: number, x: number, y: number, r: number): [sum: number, count: number] {
  const [x0, y0, x1, y1] = [Math.max(x - r, 0), Math.max(y - r, 0), Math.min(x + r + 1, w), Math.min(y + r + 1, h)]
  const W = w + 1
  return [s[y1 * W + x1]! - s[y0 * W + x1]! - s[y1 * W + x0]! + s[y0 * W + x0]!, (x1 - x0) * (y1 - y0)]
}
