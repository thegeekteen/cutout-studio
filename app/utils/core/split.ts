import type { Section, Stroke } from '../../types'
import { cover } from './imaging'
import { around, type Box, crop, type Pixels, type Plane, plane, type Size, where } from './pixels'
import { distance2, parts } from './shapes'

// Several subjects in one picture: finds them in the cutout, and cuts one out as a picture of its own.

export type Line = [number, number][]

const LARGE = 0.1 // of the largest part: smaller ones are letters, logos or loose bits
const GAP = 0.015 // of the long side: a small part this close to another belongs to it
const MOST = 200 // parts; the map has one byte for each pixel

/** The parts of a cutout, and for every pixel the number of its part, or 0.
 *
 * What is inside a drawn line is a part of its own. Large parts never join by themselves. */
export function sections(alpha: Plane, lines: Line[]): { parts: Section[]; map: Plane } {
  const { w, h } = alpha
  const rest = where(alpha, (v) => v > 127)
  const label = new Int32Array(w * h)
  lines.forEach((points, n) =>
    cover(w, h, { mode: 'erase', smart: false, radius: 1, points, area: true }, 1, (i, much) => {
      if (much < 0.5 || !rest.d[i]) return
      rest.d[i] = 0
      label[i] = n + 1
    }))
  const found = parts(rest, true)
  const all = lines.length + found.count
  const area = new Float64Array(all + 1)
  const box = Array.from({ length: all + 1 }, (): Box => [w, h, 0, 0])
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const l = found.label[i] ? (label[i] = found.label[i]! + lines.length) : label[i]!
      if (!l) continue
      area[l]!++
      const b = box[l]!
      b[0] = Math.min(b[0], x), b[1] = Math.min(b[1], y), b[2] = Math.max(b[2], x + 1), b[3] = Math.max(b[3], y + 1)
    }
  const least = LARGE * area.reduce((a, b) => Math.max(a, b), 0)
  const large = (l: number) => l <= lines.length || area[l]! >= least

  // each small part follows at most one other, so no two large ones can end up together
  const to = Int32Array.from({ length: all + 1 }, (_, l) => l)
  const root = (l: number) => {
    while (to[l] !== l) l = to[l]!
    return l
  }
  const gap = Math.max(GAP * Math.max(w, h), 2)
  for (let l = lines.length + 1; l <= all; l++) {
    if (large(l)) continue
    const other = nearest(label, w, h, l, box[l]!, gap, large)
    if (other && root(other) !== l) to[l] = other
  }

  const joined = new Map<number, { box: Box; area: number; drawn: boolean }>()
  for (let l = 1; l <= all; l++) {
    if (!area[l]) continue
    const r = root(l)
    const g = joined.get(r)
    const [b, c] = [box[l]!, g?.box ?? box[l]!]
    joined.set(r, {
      box: [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
      area: area[l]! + (g?.area ?? 0), drawn: r <= lines.length,
    })
  }
  const kept = inOrder([...joined].sort(([, a], [, b]) => +b.drawn - +a.drawn || b.area - a.area).slice(0, MOST).map(([root, g]) => ({ root, ...g })))
  const most = Math.max(...kept.map((g) => g.area))
  const number = new Uint8Array(all + 1)
  const numbers = new Map(kept.map((g, n) => [g.root, n + 1]))
  for (let l = 1; l <= all; l++) number[l] = numbers.get(root(l)) ?? 0
  return {
    parts: kept.map((g) => ({ box: g.box, area: g.area, on: g.drawn || g.area >= LARGE * most })),
    map: { w, h, d: Uint8Array.from(label, (l) => number[l]!) },
  }
}

/** The closest other part within `gap`; a large one if there is any. */
function nearest(label: Int32Array, w: number, h: number, l: number, [x0, y0, x1, y1]: Box, gap: number, large: (l: number) => boolean): number {
  const pad = Math.ceil(gap)
  const [X0, Y0, X1, Y1] = [Math.max(x0 - pad, 0), Math.max(y0 - pad, 0), Math.min(x1 + pad, w), Math.min(y1 + pad, h)]
  const not = plane(X1 - X0, Y1 - Y0)
  for (let y = Y0, i = 0; y < Y1; y++) for (let x = X0; x < X1; x++, i++) not.d[i] = +(label[y * w + x] !== l)
  const away = distance2(not)
  let [best, how, big] = [0, gap * gap, false]
  for (let y = Y0, i = 0; y < Y1; y++)
    for (let x = X0; x < X1; x++, i++) {
      const o = label[y * w + x]!
      if (!o || o === l || away[i]! > gap * gap) continue
      const b = large(o)
      if (b === big ? away[i]! < how || !best : b) [best, how, big] = [o, away[i]!, b]
    }
  return best
}

/** As one reads: row by row, from left to right. */
function inOrder<T extends { box: Box }>(all: T[]): T[] {
  const out: T[] = []
  let rest = [...all].sort((a, b) => a.box[1] - b.box[1])
  while (rest.length) {
    const end = rest[0]!.box[3]
    const row = rest.filter((g) => g === rest[0] || (g.box[1] + g.box[3]) / 2 < end)
    out.push(...row.sort((a, b) => a.box[0] + a.box[2] - b.box[0] - b.box[2]))
    rest = rest.filter((g) => !row.includes(g))
  }
  return out
}

/** Some parts as a picture of their own, with a margin. The other parts are painted over with the background,
 * or made see-through if the picture is. `map` may have another size than the picture. */
export function cutOut(p: Pixels, alpha: Plane | null, map: Plane, mine: number[]): { out: Pixels; box: Box } {
  const [W, H] = [p.width, p.height]
  const [kx, ky] = [W / map.w, H / map.h]
  const b = around({ ...map, d: map.d.map((v) => +mine.includes(v)) })!
  const inside: Box = [Math.floor(b[0] * kx), Math.floor(b[1] * ky), Math.min(Math.ceil(b[2] * kx), W), Math.min(Math.ceil(b[3] * ky), H)]
  const pad = Math.max(Math.round(Math.max(inside[2] - inside[0], inside[3] - inside[1]) * 0.06), 8)
  const box: Box = [Math.max(inside[0] - pad, 0), Math.max(inside[1] - pad, 0), Math.min(inside[2] + pad, W), Math.min(inside[3] + pad, H)]
  const out = crop(p, box)
  const [w, h] = [out.width, out.height]
  const [notMine, notOther] = [plane(w, h), plane(w, h)]
  for (let y = 0, i = 0; y < h; y++) {
    const row = Math.min(Math.floor((y + box[1] + 0.5) / ky), map.h - 1) * map.w
    for (let x = 0; x < w; x++, i++) {
      const l = map.d[row + Math.min(Math.floor((x + box[0] + 0.5) / kx), map.w - 1)]!
      const own = mine.includes(l)
      notMine.d[i] = +!own
      notOther.d[i] = +!(l && !own)
    }
  }
  const [toMine, toOther] = [distance2(notMine), distance2(notOther)]
  const r2 = Math.max(Math.max(W, H) * 0.006, 3) ** 2 // the soft edge of a part belongs to it
  const back = alpha ? [0, 0, 0] : typical(out, (i) => toMine[i]! > r2 && toOther[i]! > r2)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const other = toOther[i]! <= r2 && toOther[i]! < toMine[i]!
      if (other) out.data.set(back, i * 4)
      if (alpha) out.data[i * 4 + 3] = other ? 0 : alpha.d[(y + box[1]) * W + x + box[0]]!
    }
  return { out, box }
}

/** The middle value of each colour, which a pattern of dots does not change. White if there is nothing to see. */
function typical(p: Pixels, test: (i: number) => boolean): number[] {
  const seen = [0, 1, 2].map(() => new Uint32Array(256))
  let n = 0
  for (let i = 0; i < p.width * p.height; i++) {
    if (!test(i)) continue
    n++
    for (let c = 0; c < 3; c++) seen[c]![p.data[i * 4 + c]!]!++
  }
  return seen.map((s) => {
    if (!n) return 255
    let v = 0
    for (let sum = s[0]!; sum * 2 < n; sum += s[++v]!);
    return v
  })
}

/** The brush work that belongs to a piece, moved to where it is there. `most`: the long side of the new editor. */
export function strokesFor(strokes: Stroke[], map: Plane, mine: number[], full: Size, box: Box, most: number): Stroke[] {
  const k = full[0] / map.w
  const z = most / Math.max(box[2] - box[0], box[3] - box[1])
  const round = (v: number) => Math.round(v * 10) / 10
  const move = ([x, y]: readonly [number, number]): [number, number] => [round((x * k - box[0]) * z), round((y * k - box[1]) * z)]
  return strokes.filter((s) => {
    const r = s.box || s.area ? 0 : s.radius
    const xs = s.box ? [s.box[0], s.box[2]] : s.points.map((q) => q[0])
    const ys = s.box ? [s.box[1], s.box[3]] : s.points.map((q) => q[1])
    if (!xs.length) return false
    const [x0, y0, x1, y1] = [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r]
    if (x1 * k < box[0] || y1 * k < box[1] || x0 * k > box[2] || y0 * k > box[3]) return false
    if (s.mode === 'erase') return true
    // what was brought back for another part must not come back here
    let own = false
    cover(map.w, map.h, s, 1, (i) => (own ||= mine.includes(map.d[i]!)))
    return own
  }).map((s) => ({
    ...s, radius: round(s.radius * k * z), points: s.points.map(move),
    ...(s.box && { box: [...move([s.box[0], s.box[1]]), ...move([s.box[2], s.box[3]])] as Box }),
  }))
}
