import type { Mark } from '../../types'
import { blank, type Box, crop, around as edges, type Pixels, type Plane, plane } from './pixels'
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

/** Every number in a plane as a mark. */
function asMarks(label: Int32Array, w: number, x: number, y: number): Mark[] {
  const boxes: Box[] = []
  for (let i = 0; i < label.length; i++) {
    if (!label[i]) continue
    const b = (boxes[label[i]! - 1] ??= [w, Infinity, 0, 0])
    const [k, j] = [i % w, Math.floor(i / w)]
    b[0] = Math.min(b[0], k), b[1] = Math.min(b[1], j), b[2] = Math.max(b[2], k + 1), b[3] = Math.max(b[3], j + 1)
  }
  return boxes.map(([x0, y0, x1, y1], n): Mark => {
    const d = new Uint8Array((x1 - x0) * (y1 - y0))
    for (let j = y0, i = 0; j < y1; j++) for (let k = x0; k < x1; k++, i++) d[i] = label[j * w + k] === n + 1 ? 255 : 0
    return { box: [x0 + x, y0 + y, x1 + x, y1 + y], d }
  })
}
/** How far around a mark JPG leaves traces of it. */
const softEdge = (thick: number) => Math.min(Math.max(thick * 0.25, 3), 5)

/** How much of the picture `marksIn` needs to see. */
export const around = ([x0, y0, x1, y1]: Box, w: number, h: number): Box => {
  const pad = Math.ceil(Math.min(x1 - x0, y1 - y0) * 0.75) + 10
  return [Math.max(x0 - pad, 0), Math.max(y0 - pad, 0), Math.min(x1 + pad, w), Math.min(y1 + pad, h)]
}

interface Seen {
  box: Box // the part of the picture that was looked at
  part: Pixels
  inside: Plane // the painted area in it
  off: Pixels // how much each pixel differs from its surroundings, in the first colour
  r: number // how far those reach
}
function look(p: Pixels, area: Mark): Seen {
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
  return { box, part, inside, off, r }
}

/** What differs clearly in the painted area. */
function differing({ part: { width: w, height: h }, inside, off, r }: Seen, more: number): Plane | null {
  const grain = without(off, r, 1).data
  // next to clear marks, faint ones are most likely a part of the picture
  const counts = new Int32Array(256)
  for (let i = 0; i < w * h; i++) if (inside.d[i]) counts[off.data[i * 4]!]!++
  let peak = 255
  for (let n = counts[255]!; peak && n < 8; n += counts[--peak]!);

  const on = plane(w, h)
  let any = false
  // every step adds to the ones before: a letter that runs into its surroundings at one step was found at an earlier one
  for (let step = 0; step <= more; step += STEP) {
    const least = (i: number) => Math.max(FLOOR * 2, grain[i * 4]! * 3, peak * 0.2) / factor(step, 3)
    const maybe = plane(w, h)
    for (let i = 0; i < maybe.d.length; i++) maybe.d[i] = +(off.data[i * 4]! > Math.max(least(i) * 0.65, FLOOR / factor(step, 1.6)))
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
  return any ? on : null
}

/** Letters and dots inside a roughly painted area. The larger `more`, the more counts as one, 0 to 100. */
export function marksIn(p: Pixels, area: Mark, more = 50): Mark[] {
  const s = look(p, area)
  const on = differing(s, more)
  return on ? asMarks(parts(grow(on, softEdge(thickness(on))), true).label, s.part.width, s.box[0], s.box[1]).slice(0, MOST) : []
}

type Colour = [number, number, number]
const far = (a: Colour, b: Colour) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const double = (a: number, b: number) => Math.abs(Math.log2(a / b)) // 1: twice as large, or half

/** The one mark that was meant: the most even patch with the sharpest edge, wherever in the painted area it is. */
function example({ part, inside: painted, off, r }: Seen): Plane | null {
  const k = Math.min(40 / r, 1) // enough to see its shape
  const { width: w, height: h, data } = resize(part, [Math.max(Math.round(part.width * k), 1), Math.max(Math.round(part.height * k), 1)], 'lanczos', true)
  const from = (x: number, y: number, W: number, H: number, w: number, h: number) => Math.min(Math.floor(((y + 0.5) * H) / h), H - 1) * W + Math.min(Math.floor(((x + 0.5) * W) / w), W - 1)
  const inside = plane(w, h)
  let size = 0
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) size += inside.d[i] = painted.d[from(x, y, part.width, part.height, w, h)]!
  const deep = distance2(inside)
  const most = Math.max(deep.reduce((a, b) => Math.max(a, b), 0), 1)
  const least = Math.max(size * 0.015, 8)

  let mark: number[] | null = null
  let best = 0
  const away = new Float32Array(w * h)
  // where to begin: spread over the area, and where it differs most from its surroundings
  const step = Math.max(Math.sqrt(size / 60), 1)
  const starts: number[] = []
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) starts.push(Math.floor(y) * w + Math.floor(x))
  const rest = resize(off, [w, h], 'lanczos', true).data
  for (let n = 0; n < 12; n++) {
    let top = -1
    for (let i = 0; i < inside.d.length; i++) if (inside.d[i] && (top < 0 || rest[i * 4]! > rest[top * 4]!)) top = i
    if (top < 0) break
    starts.push(top)
    const [x, y] = [top % w, (top / w) | 0]
    for (let j = Math.max(y - 3, 0); j <= Math.min(y + 3, h - 1); j++) for (let i = Math.max(x - 3, 0); i <= Math.min(x + 3, w - 1); i++) rest[(j * w + i) * 4] = 0
  }
  for (const start of starts) {
    if (!inside.d[start] || data[start * 4 + 3]! < 250) continue
    const [sx, sy] = [start % w, (start / w) | 0]
    const colour: Colour = [0, 0, 0]
    let n = 0
    for (let y = Math.max(sy - 1, 0); y <= Math.min(sy + 1, h - 1); y++)
      for (let x = Math.max(sx - 1, 0); x <= Math.min(sx + 1, w - 1); x++, n++) for (let c = 0; c < 3; c++) colour[c]! += data[(y * w + x) * 4 + c]!
    for (let i = 0; i < away.length; i++) away[i] = Math.hypot(data[i * 4]! - colour[0] / n, data[i * 4 + 1]! - colour[1] / n, data[i * 4 + 2]! - colour[2] / n)
    const middle = 0.5 + 0.5 * Math.sqrt(deep[start]! / most) // people aim for it
    let before = 0
    for (let reach = 8; reach <= 160; reach *= 1.25) {
      const seen = new Uint8Array(w * h)
      const all = [start]
      seen[start] = 1
      let [sum, out] = [0, 0]
      for (let k = 0; k < all.length; k++) {
        const i = all[k]!, x = i % w
        sum += away[i]!
        out += +!inside.d[i]
        for (const n of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w])
          if (n >= 0 && n < seen.length && !seen[n] && away[n]! <= reach) seen[n] = 1, all.push(n)
      }
      if (out > all.length * 0.3) break // it has run into the picture
      if (all.length < least || all.length === before) continue
      before = all.length
      let [ring, n] = [0, 0]
      for (const i of all)
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const [x, y] = [(i % w) + dx, ((i / w) | 0) + dy]
            if (x < 0 || y < 0 || x >= w || y >= h || seen[y * w + x]) continue
            seen[y * w + x] = 1
            ring += away[y * w + x]!
            n++
          }
      const [own, edge] = [sum / all.length, n ? ring / n - sum / all.length : 0]
      if (edge < own + FLOOR * 1.5) continue
      const score = ((edge * edge) / (own + 8)) * all.length ** 0.12 * middle
      if (score > best) [best, mark] = [score, all]
    }
  }
  if (!mark) return null
  const small = plane(w, h)
  for (const i of mark) small.d[i] = 1
  const on = plane(part.width, part.height)
  for (let y = 0, i = 0; y < on.h; y++) for (let x = 0; x < on.w; x++, i++) on.d[i] = small.d[from(x, y, w, h, on.w, on.h)]!
  return on
}

/** Marks in the whole picture that look like the one in `sample`. Empty when there is none in it. */
export function marksLike(p: Pixels, sample: Mark, more = 50): { marks: Mark[]; all: number } {
  const s = look(p, sample)
  const one = example(s)
  if (!one) return { marks: [], all: 0 }
  const [bx0, by0, bx1, by1] = edges(one)!
  const painted = one.d.reduce((a, v) => a + v, 0)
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
  const frame = (x: number, y: number, c: number) => {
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
  const base = [0, 1, 2].map((c) => frame(mx, my, c)) as Colour
  const step = colour.map((v, c) => v - base[c]!) as Colour
  const long = Math.max(far(colour, base), 1)

  // what differs in the same direction, or has the same colour on another background
  const on = plane(W, H)
  const least = Math.max(long * 0.45, FLOOR)
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const o = i * 4
      if (data[o + 3]! < 250) continue
      const [d0, d1, d2] = [data[o]! - frame(x, y, 0), data[o + 1]! - frame(x, y, 1), data[o + 2]! - frame(x, y, 2)]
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
  if (!mine.area || mine.area > painted * k * k * 3 + 4) Object.assign(mine, { area: Math.max(painted * k * k, 1), w: (bx1 - bx0) * k, h: (by1 - by0) * k })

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
    const here = c.map((v, e) => v - frame(x, y, e)) as Colour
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
  const own = asMarks(Int32Array.from(grow(one, edge).d), s.part.width, s.box[0], s.box[1])[0]!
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
