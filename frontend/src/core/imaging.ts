import type { Settings, Stroke } from '../types'
import { withCleanColours } from './foreground'
import { alphaOf, around, blank, type Box, crop, over, type Pixels, type Plane, plane, type Size, where } from './pixels'
import { resize, resizeFloat } from './resize'
import { areaOf, blur, distance2, fillHoles, growSquare, outlines, parts, pieces, shrink, simplify, soften, within } from './shapes'

// Everything done to a picture after the two models: cutout, brush strokes, outline, sizes.
//
// "Master" is the enlarged picture (3000 px on the long side); all lasting results are kept at that size and
// scaled to the finished size only when drawing.

export const DPI = 300
export const MM = 1 / 25.4
export const PAPERS = { letter: [7.44, 9.94], a4: [7.2, 10.62] } as const // largest Print Then Cut area, inches
export const MAX_IN = 23
export const FIT_MARGIN = 0.02 // "fit to page" stays this far inside, so rounding in Design Space cannot tip it over

// ---------- cutout ----------

/** The model's answer at the size of the picture. */
export function maskFrom(answer: Float32Array, side: number, to: Size): Plane {
  const m = resizeFloat(answer, [side, side], to, 'bicubic')
  const out = plane(...to)
  for (let i = 0; i < m.length; i++) out.d[i] = Math.min(Math.max(m[i]!, 0), 1) * 255 + 0.5
  return out
}

/** A soft edge gives the Cricut a ragged cut, so squeeze the model's edge. */
export function crisp(mask: Plane): Plane {
  const to = Uint8Array.from({ length: 256 }, (_, v) => Math.round(Math.min(Math.max((v / 255 - 0.25) / 0.5, 0), 1) * 255))
  return { ...mask, d: mask.d.map((v) => to[v]!) }
}

export function dropSpecks(a: Plane, floor = 400, share = 0.002): Plane {
  const p = parts(where(a, (v) => v > 25), false)
  let most = 0
  for (let l = 1; l <= p.count; l++) most = Math.max(most, p.area[l]!)
  if (!p.count) return a
  const least = Math.max(floor, most * share)
  return { ...a, d: a.d.map((v, i) => (p.label[i] && p.area[p.label[i]!]! >= least ? v : 0)) }
}

// ---------- telling background from subject by colour ----------

export interface Colours {
  smart: Plane // how surely this pixel is NOT background, going by colour alone
  plain: boolean // the background is plain enough for `smart` to mean something
}

type Lab = [number, number, number]
const LINEAR = Float64Array.from({ length: 256 }, (_, v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
const CUBE = Float64Array.from({ length: 4097 }, (_, i) => ((i /= 4096) > 0.008856 ? Math.cbrt(i) : 7.787 * i + 16 / 116))
const root = (t: number) => {
  if (t < 0.02) return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
  const i = Math.min(Math.floor(t * 4096), 4095)
  return CUBE[i]! + (CUBE[i + 1]! - CUBE[i]!) * (t * 4096 - i)
}
function lab(d: Pixels['data'], i: number, out: Lab) {
  const r = LINEAR[d[i]!]!, g = LINEAR[d[i + 1]!]!, b = LINEAR[d[i + 2]!]!
  const x = root((0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.950456)
  const y = root(0.212671 * r + 0.71516 * g + 0.072169 * b)
  const z = root((0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.088754)
  out[0] = 116 * y - 16
  out[1] = 500 * (x - y)
  out[2] = 200 * (y - z)
}

/** Two typical colours. Starts from the average and what is farthest from it. */
function twoColours(all: Lab[]): { a: Lab; b: Lab; share: number } {
  const far = (p: Lab, q: Lab) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
  const mean = (of: Lab[]): Lab => {
    const s: Lab = [0, 0, 0]
    for (const p of of) for (let c = 0; c < 3; c++) s[c]! += p[c]!
    return s.map((v) => v / Math.max(of.length, 1)) as Lab
  }
  const farthest = (p: Lab) => all.reduce((best, q) => (far(p, q) > far(p, best) ? q : best), all[0]!)
  const middle = mean(all)
  let best = { a: middle, b: middle, share: 0, cost: Infinity }
  const f = farthest(middle)
  for (let [a, b] of [[middle, f], [f, farthest(f)]] as [Lab, Lab][]) {
    let [mine, cost]: [Lab[], number] = [[], 0]
    for (let round = 0; round < 20; round++) {
      mine = []
      const rest: Lab[] = []
      cost = 0
      for (const p of all) {
        const [da, db] = [far(p, a), far(p, b)]
        ;(db < da ? mine : rest).push(p)
        cost += Math.min(da, db)
      }
      if (!mine.length || !rest.length) break
      const [na, nb] = [mean(rest), mean(mine)]
      const moved = Math.max(far(na, a), far(nb, b))
      a = na
      b = nb
      if (moved < 0.25) break
    }
    if (cost < best.cost) best = { a, b, share: Math.min(mine.length, all.length - mine.length) / all.length, cost }
  }
  return best
}

/** Compares every pixel with the background colours found along the picture's border.
 *
 * Two background colours are allowed, and every mix of them, because of checkerboards. A moderately darker,
 * colourless pixel counts as background too: that is a floor shadow. */
export function byColour(rgb: Pixels, a: Plane): Colours {
  const { w, h } = a
  const m = Math.max(Math.round(Math.max(h, w) * 0.02), 2)
  const outside = (edge: boolean) => {
    const at: number[] = []
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) if (a.d[i]! <= 5 && (!edge || y < m || y >= h - m || x < m || x >= w - m)) at.push(i)
    return at
  }
  let at = outside(true)
  if (at.length < 500) at = outside(false)
  if (at.length < 500) return { smart: { w, h, d: new Uint8Array(w * h).fill(255) }, plain: false }
  const step = Math.max(Math.floor(at.length / 20000), 1)
  const sample: Lab[] = []
  for (let i = 0; i < at.length; i += step) {
    const p: Lab = [0, 0, 0]
    lab(rgb.data, at[i]! * 4, p)
    sample.push(p)
  }
  let { a: c0, b: c1, share } = twoColours(sample)
  if (share < 0.05) {
    // a few stray pixels are not a second colour
    const middle = (c: number) => {
      const v = sample.map((p) => p[c]!).sort((x, y) => x - y)
      return (v[(v.length - 1) >> 1]! + v[v.length >> 1]!) / 2
    }
    c0 = c1 = [middle(0), middle(1), middle(2)]
  }
  const [l0, l1, l2] = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]]
  const long = Math.max(l0 * l0 + l1 * l1 + l2 * l2, 1e-6)
  const score = (p: Lab) => {
    const [x, y, z] = [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]]
    const t = Math.min(Math.max((x * l0 + y * l1 + z * l2) / long, 0), 1)
    const d = x - t * l0
    return Math.hypot(y - t * l1, z - t * l2) + 0.4 * Math.max(-d - 22, 0) + 1.5 * Math.max(d - 2, 0)
  }
  const sorted = sample.map(score).sort((x, y) => x - y)
  const plain = sorted[Math.floor((sorted.length - 1) * 0.9)]! < 6
  const raw = plane(w, h)
  const p: Lab = [0, 0, 0]
  const { data } = rgb
  for (let i = 0, q = 0, seen = -1, value = 0; i < raw.d.length; i++, q += 4) {
    const colour = (data[q]! << 16) | (data[q + 1]! << 8) | data[q + 2]!
    if (colour !== seen) {
      lab(data, q, p)
      value = Math.min(Math.max((score(p) - 6) / 10, 0), 1) * 255 + 0.5
      seen = colour
    }
    raw.d[i] = value
  }
  const smart = dropSpecks(raw, 250, 0)
  const holes = fillHoles(where(smart, (v) => v > 127), 1500) // pale highlights inside hair
  for (let i = 0; i < holes.d.length; i++) if (holes.d[i]) smart.d[i] = 255
  return { smart, plain }
}

/** Boxes around areas that do not look like background but were left out.
 *
 * Only areas touching the cutout count: a tail or a coil of hair is attached to somebody, while glare on a
 * wall, a watermark or a thing in the background is not. */
export function missingParts(a: Plane, c: Colours): Box[] {
  if (!c.plain) return []
  const { w, h } = a
  const near = growSquare(where(a, (v) => v > 25), 7)
  const left = plane(w, h)
  let subject = 0
  for (let i = 0; i < left.d.length; i++) {
    left.d[i] = +(c.smart.d[i]! > 153 && !near.d[i])
    subject += +(a.d[i]! > 127)
  }
  const p = parts(left, true)
  const beside = growSquare(near, 4)
  const attached = new Uint8Array(p.count + 1)
  for (let i = 0; i < beside.d.length; i++) if (beside.d[i]) attached[p.label[i]!] = 1
  const least = Math.max(700, subject * 0.0003)
  const pad = 24
  const found: { size: number; box: Box }[] = []
  for (let l = 1; l <= p.count; l++) {
    if (!attached[l] || p.area[l]! < least) continue
    const [x0, y0, x1, y1] = p.box.subarray(l * 4, l * 4 + 4) as unknown as Box
    found.push({ size: p.area[l]!, box: [Math.max(x0 - pad, 0), Math.max(y0 - pad, 0), Math.min(x1 + pad, w), Math.min(y1 + pad, h)] })
  }
  return found.sort((x, y) => y.size - x.size).slice(0, 6).map((f) => f.box)
}

// ---------- brush ----------

/** Calls `paint` with how much of each pixel the stroke covers. `k` turns editor pixels into master pixels. */
export function cover(w: number, h: number, s: Stroke, k: number, paint: (i: number, much: number) => void) {
  if (s.box) {
    const [x0, y0, x1, y1] = s.box.map((v) => Math.round(v * k)) as Box
    for (let y = Math.max(y0, 0); y < Math.min(y1, h); y++) for (let x = Math.max(x0, 0); x < Math.min(x1, w); x++) paint(y * w + x, 1)
    return
  }
  const pts = s.points.map(([x, y]) => [Math.round(x * k), Math.round(y * k)] as const)
  if (s.area) {
    const FINE = 4 // lines per pixel
    const y0 = Math.max(Math.min(...pts.map((p) => p[1])), 0)
    const y1 = Math.min(Math.max(...pts.map((p) => p[1])), h - 1)
    for (let y = y0; y <= y1; y++) {
      const row = new Float32Array(w)
      for (let f = 0; f < FINE; f++) {
        const at = y + (f + 0.5) / FINE - 0.5
        const cross: number[] = []
        pts.forEach(([ax, ay], i) => {
          const [bx, by] = pts[(i + 1) % pts.length]!
          if (ay <= at !== by <= at) cross.push(ax + ((at - ay) / (by - ay)) * (bx - ax))
        })
        cross.sort((p, q) => p - q)
        for (let i = 0; i + 1 < cross.length; i += 2) {
          const [l, r] = [Math.max(cross[i]! + 0.5, 0), Math.min(cross[i + 1]! + 0.5, w)]
          for (let x = Math.floor(l); x < r; x++) row[x]! += (Math.min(x + 1, r) - Math.max(x, l)) / FINE
        }
      }
      for (let x = 0; x < w; x++) if (row[x]! > 0) paint(y * w + x, Math.min(row[x]!, 1))
    }
    return
  }
  const r = Math.max(Math.round(s.radius * k), 1) + 0.5
  let [X0, Y0, X1, Y1] = [w, h, 0, 0]
  for (const [x, y] of pts) {
    X0 = Math.min(X0, Math.floor(x - r)), Y0 = Math.min(Y0, Math.floor(y - r))
    X1 = Math.max(X1, Math.ceil(x + r) + 1), Y1 = Math.max(Y1, Math.ceil(y + r) + 1)
  }
  X0 = Math.max(X0, 0), Y0 = Math.max(Y0, 0), X1 = Math.min(X1, w), Y1 = Math.min(Y1, h)
  if (X1 <= X0 || Y1 <= Y0) return
  const W = X1 - X0
  const much = new Uint8Array(W * (Y1 - Y0)) // the whole stroke at once: it does not darken where it crosses itself
  for (let n = 0; n < Math.max(pts.length - 1, 1); n++) {
    const [ax, ay] = pts[n]!
    const [bx, by] = pts[n + 1] ?? pts[n]!
    const [dx, dy] = [bx - ax, by - ay]
    const long = dx * dx + dy * dy
    for (let y = Math.max(Math.floor(Math.min(ay, by) - r), Y0); y < Math.min(Math.ceil(Math.max(ay, by) + r) + 1, Y1); y++)
      for (let x = Math.max(Math.floor(Math.min(ax, bx) - r), X0); x < Math.min(Math.ceil(Math.max(ax, bx) + r) + 1, X1); x++) {
        const t = long ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / long, 0), 1) : 0
        const v = r + 0.5 - Math.sqrt((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2)
        if (v <= 0) continue
        const i = (y - Y0) * W + x - X0
        const c = v >= 1 ? 255 : v * 255
        if (c > much[i]!) much[i] = c
      }
  }
  for (let i = 0; i < much.length; i++) if (much[i]) paint((Math.floor(i / W) + Y0) * w + (i % W) + X0, much[i]! / 255)
}

/** Replays the brush on the untouched cutout. */
export function applyStrokes(rgb: Pixels, base: Pixels, smart: Plane, strokes: Stroke[], k: number): Pixels {
  if (!strokes.length) return base
  const { width: w, height: h } = base
  const a = Float32Array.from(alphaOf(base).d, (v) => v / 255)
  const touched = plane(w, h)
  for (const s of strokes)
    cover(w, h, s, k, (i, m) => {
      touched.d[i] = 1
      if (s.mode === 'erase') a[i]! *= 1 - m
      else a[i] = Math.max(a[i]!, s.smart ? (m * smart.d[i]!) / 255 : m)
    })
  const box = around(touched)
  if (!box) return base
  // only the painted area needs its edge colours worked out again
  const pad = 40
  const [x0, y0, x1, y1]: Box = [Math.max(box[0] - pad, 0), Math.max(box[1] - pad, 0), Math.min(box[2] + pad, w), Math.min(box[3] + pad, h)]
  const part = plane(x1 - x0, y1 - y0)
  for (let y = y0, i = 0; y < y1; y++) for (let x = x0; x < x1; x++, i++) part.d[i] = a[y * w + x]! * 255 + 0.5
  const fresh = withCleanColours(crop(rgb, [x0, y0, x1, y1]), part)
  const out: Pixels = { width: w, height: h, data: base.data.slice() }
  for (let y = y0, i = 0; y < y1; y++)
    for (let x = x0; x < x1; x++, i += 4) {
      const o = y * w + x
      if (touched.d[o]) out.data.set(fresh.data.subarray(i, i + 4), o * 4)
    }
  return out
}

/** Around everything visible. */
export const contentBox = (p: Pixels): Box | null => around(where(alphaOf(p), (v) => v > 25))

// ---------- finished size ----------

export type Paper = keyof typeof PAPERS
export type Style = Settings

export function fits(w: number, h: number, paper: Paper): boolean {
  const [pw, ph] = PAPERS[paper]
  const e = 0.005
  return (w <= pw + e && h <= ph + e) || (h <= pw + e && w <= ph + e)
}

export interface Finish {
  size: Size // finished inches, outline included
  drawn: Size // the size to draw it at before `zoom`
  zoom: number // makes up for what a smoothed outline loses at the tips
}

const largest = (w: number, h: number, pw: number, ph: number) => Math.max(Math.min(pw / w, ph / h), Math.min(ph / w, pw / h))

/** Inches, outline included, of a cutout measuring w x h pixels, with an unsmoothed outline. */
export function finishedSize(w: number, h: number, s: Style): Size {
  const o = s.outline ? 2 * s.outline_mm * MM : 0
  const [pw, ph] = PAPERS[s.paper]
  const k = s.size_in === null ? largest(w, h, pw - FIT_MARGIN - o, ph - FIT_MARGIN - o) : Math.max(s.size_in - o, 0.25) / Math.max(w, h)
  return [w * k + o, h * k + o]
}

export function finish(art: Pixels, content: Size, s: Style): Finish {
  const drawn = finishedSize(...content, s)
  if (!s.outline || !s.smooth) return { size: drawn, drawn, zoom: 1 }
  const dpi = 500 / Math.max(...drawn)
  const small = render(art, drawn, s, dpi).out
  const [w, h] = [small.width / dpi, small.height / dpi]
  const [pw, ph] = PAPERS[s.paper]
  const zoom = s.size_in === null ? largest(w, h, pw - FIT_MARGIN, ph - FIT_MARGIN) : s.size_in / Math.max(w, h)
  return { size: [w * zoom, h * zoom], drawn, zoom }
}

// ---------- drawing ----------

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number]
export { hex }

/** The finished sticker and how many pieces it cuts into. `art` is cropped to its content. */
export function render(art: Pixels, size: Size, s: Style, dpi: number): { out: Pixels; pieces: number } {
  const r = s.outline ? s.outline_mm * MM * dpi : 0
  const px = (v: number) => Math.max(Math.round(v), 1)
  const [tw, th] = [px(size[0] * dpi), px(size[1] * dpi)]
  const [aw, ah] = [px(size[0] * dpi - 2 * r), px(size[1] * dpi - 2 * r)]
  const fitted = resize(art, [aw, ah])
  if (!s.outline) return { out: fitted, pieces: pieces(where(alphaOf(fitted), (v) => v > 127)) }

  const rounding = Math.max(r / 2, 0.75 * MM * dpi) // extra, so the blade meets no tight notches
  const pad = Math.ceil(r + rounding) + 6
  const full = blank(tw + 2 * pad, th + 2 * pad)
  over(full, fitted, pad + Math.floor((tw - aw) / 2), pad + Math.floor((th - ah) / 2))
  const [w, h] = [full.width, full.height]
  const away = distance2(where(alphaOf(full), (v) => v <= 127))
  let shape = shrink(within(away, { w, h, d: full.data as Uint8Array }, r + rounding), rounding)
  // even when gaps are cut out, ones under 6 mm2 are too small for the blade
  shape = fillHoles(shape, s.fill_holes ? Infinity : 6 * (MM * dpi) ** 2)
  if (s.smooth) {
    // rounds off bumps from stray hairs, but always keeps some outline around the picture itself
    const soft = blur(Float32Array.from(shape.d), w, h, (s.smooth / 100) * 1.4 * r + 0.1)
    const least = (0.4 * r) ** 2
    for (let i = 0; i < soft.length; i++) shape.d[i] = +(soft[i]! > 0.5 || away[i]! <= least)
    if (s.fill_holes) shape = fillHoles(shape, Infinity)
  }
  const sigma = Math.max(0.34 * MM * dpi, 0.6)
  const soft = blur(Float32Array.from(shape.d), w, h, sigma)
  const [cr, cg, cb] = hex(s.color)
  const back = blank(w, h)
  const solid = plane(w, h)
  for (let i = 0, o = 0; i < soft.length; i++, o += 4) {
    const a = Math.min(Math.max((soft[i]! - 0.5) * 2.5 * sigma + 0.5, 0), 1)
    if (!a) continue
    back.data[o] = cr
    back.data[o + 1] = cg
    back.data[o + 2] = cb
    back.data[o + 3] = a * 255 + 0.5
    solid.d[i] = +(a > 0.5)
  }
  over(back, full, 0, 0)
  const box = (s.smooth && around(solid)) || ([pad, pad, pad + tw, pad + th] as Box)
  return { out: crop(back, box), pieces: pieces(solid) }
}

// ---------- cut line ----------

/** An SVG of the line around everything solid, in real inches.
 *
 * Its outer edge is the picture's own edge, so in Design Space it lines up when centred on it. */
export function cutLine(alpha: Plane, dpi: number): string {
  const { w, h } = alpha
  const big = plane((w + 4) * 2, (h + 4) * 2)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha.d[y * w + x]! > 127) {
        const o = (y + 2) * 2 * big.w + (x + 2) * 2
        big.d[o] = big.d[o + 1] = big.d[o + big.w] = big.d[o + big.w + 1] = 1
      }
  let lines = ''
  for (const raw of outlines(big)) {
    if (raw.length < 48 || areaOf(raw) < (0.04 * 2 * dpi) ** 2) continue // under 1 mm: nothing a blade can do
    const p = simplify(soften(raw, 5), 0.5)
    for (let i = 0; i < p.length; i += 2) lines += `${i ? 'L' : 'M'}${((p[i]! + 0.5) / 2 - 2).toFixed(2)} ${((p[i + 1]! + 0.5) / 2 - 2).toFixed(2)}`
    lines += 'Z'
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${(w / dpi).toFixed(4)}in" height="${(h / dpi).toFixed(4)}in" viewBox="0 0 ${w} ${h}">` +
    `<path d="${lines}" fill="none" stroke="#ff0000" stroke-width="1" fill-rule="evenodd"/></svg>\n`
  )
}


