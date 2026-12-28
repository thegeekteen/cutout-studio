import type { DrawnItem, Extra, Font, Frame, TextItem } from '../../types'
import { hex } from './colour'
import { Refused } from './files'
import { css } from './fonts'
import { mapped, sizeOf } from './frame'
import type { Box, Pixels, Size } from './pixels'

// Text, drawings and hidden parts. They are kept in pixels of the photo as it came, so they stay with what is
// under them when the photo is cropped, turned or made larger. Text always stands upright.

type Point = readonly [number, number]
type Canvas = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** From the photo as it came to a finished one of this width, and back. `k`: how much larger that is. */
export function placed(frame: Frame, input: Readonly<Size>, width: number) {
  const k = width / sizeOf(frame, input)[0]
  return { k, ...mapped(frame, input, k) }
}
export type Place = ReturnType<typeof placed>

export const isText = (e: Extra): e is TextItem => e.kind === 'text'

/** The box around some points, with room at each side. */
export function around(points: Point[], room = 0): Box {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
  return [Math.min(...xs) - room, Math.min(...ys) - room, Math.max(...xs) + room, Math.max(...ys) + room]
}

/** Makes one part unreadable, for good: large blocks of one colour each. */
export function pixelate(p: Pixels, box: Box): Pixels {
  const [x0, y0, x1, y1] = [Math.max(Math.floor(box[0]), 0), Math.max(Math.floor(box[1]), 0), Math.min(Math.ceil(box[2]), p.width), Math.min(Math.ceil(box[3]), p.height)]
  const block = Math.max(Math.round(Math.max(Math.min(x1 - x0, y1 - y0) / 5, Math.max(p.width, p.height) / 60)), 2)
  for (let v = y0; v < y1; v += block)
    for (let u = x0; u < x1; u += block) {
      const [right, low] = [Math.min(u + block, x1), Math.min(v + block, y1)]
      const sum = [0, 0, 0, 0]
      for (let y = v; y < low; y++) for (let x = u; x < right; x++) {
        const i = (y * p.width + x) * 4
        const a = p.data[i + 3]!
        for (let c = 0; c < 3; c++) sum[c]! += p.data[i + c]! * a
        sum[3]! += a
      }
      if (!sum[3]) continue
      const one = [sum[0]! / sum[3], sum[1]! / sum[3], sum[2]! / sum[3]].map(Math.round)
      for (let y = v; y < low; y++) for (let x = u; x < right; x++) p.data.set(one, (y * p.width + x) * 4) // what is see-through stays so
    }
  return p
}
export function hide(p: Pixels, extras: Extra[], place: Place): Pixels {
  for (const e of extras) if (e.kind === 'hide') pixelate(p, around(e.points.map(place.to)))
  return p
}

// ---------- drawing ----------

const LINE = 1.22
/** Black or white, whichever can be read on it. */
const against = (colour: string) => {
  const [r, g, b] = hex(colour)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? '#14231f' : '#ffffff'
}

/** The width and height of a text, at size 1. */
export function measure(g: Canvas, t: TextItem): Size {
  g.save()
  g.font = css(t.font, 100)
  const lines = t.text.split('\n')
  const w = Math.max(...lines.map((l) => g.measureText(l).width)) / 100
  g.restore()
  const room = t.style === 'box' ? 0.5 : 0.2
  return [w + room, lines.length * LINE + (t.style === 'box' ? 0.25 : 0)]
}

function text(g: Canvas, t: TextItem, { to, k }: Place) {
  const size = t.size * k
  g.translate(...to(t.at))
  g.rotate((t.angle * Math.PI) / 180)
  if (t.style === 'box') {
    const [w, h] = measure(g, t)
    g.fillStyle = t.color
    g.beginPath()
    g.roundRect((-w / 2) * size, (-h / 2) * size, w * size, h * size, size * 0.22)
    g.fill()
  }
  g.font = css(t.font, size)
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.lineJoin = 'round'
  const lines = t.text.split('\n')
  const each = (way: (line: string, x: number, y: number) => void) => lines.forEach((l, i) => way(l, 0, ((i - (lines.length - 1) / 2) * LINE + 0.35) * size))
  if (t.style === 'outline') {
    g.strokeStyle = against(t.color)
    g.lineWidth = size * 0.16
    each((l, x, y) => g.strokeText(l, x, y))
  }
  g.fillStyle = t.style === 'box' ? against(t.color) : t.color
  each((l, x, y) => g.fillText(l, x, y))
}

function drawn(g: Canvas, d: DrawnItem, { to, k }: Place) {
  const pts = d.points.map(to)
  const [a, b] = [pts[0]!, pts.at(-1)!]
  const w = Math.max(d.width * k, 0.5)
  g.strokeStyle = g.fillStyle = d.color
  g.lineWidth = w
  g.lineCap = g.lineJoin = 'round'
  if (d.kind === 'marker') g.globalAlpha = 0.45
  g.beginPath()
  if (d.kind === 'box' || d.kind === 'oval') {
    const [x0, y0, x1, y1] = around([a, b])
    if (d.kind === 'box') g.rect(x0, y0, x1 - x0, y1 - y0)
    else g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, 7)
  } else if (d.kind === 'arrow') {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const [x, y] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
    const head = Math.min(w * 4, long)
    const neck: Point = [b[0] - x * head * 0.8, b[1] - y * head * 0.8]
    g.moveTo(...a)
    g.lineTo(...neck)
    g.stroke()
    g.beginPath()
    g.moveTo(...b)
    g.lineTo(b[0] - x * head - y * head * 0.55, b[1] - y * head + x * head * 0.55)
    g.lineTo(b[0] - x * head + y * head * 0.55, b[1] - y * head - x * head * 0.55)
    g.closePath()
    g.fill()
    g.lineWidth = w * 0.5
  } else {
    g.moveTo(...a)
    if (pts.length === 1) g.lineTo(a[0] + 0.01, a[1])
    // through the middles, so that a drawn line is round and not angular
    for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i]!, (pts[i]![0] + pts[i + 1]![0]) / 2, (pts[i]![1] + pts[i + 1]![1]) / 2)
    g.lineTo(...b)
  }
  g.stroke()
}

/** Everything but the hidden parts: those change the photo itself. */
export function draw(g: Canvas, extras: Extra[], place: Place) {
  for (const e of extras) {
    if (e.kind === 'hide') continue
    g.save()
    if (isText(e)) text(g, e, place)
    else drawn(g, e, place)
    g.restore()
  }
}

// ---------- what the page sends ----------

const KINDS = ['pen', 'marker', 'line', 'arrow', 'box', 'oval', 'hide']
const FONTS: Font[] = ['plain', 'script', 'poster', 'serif']
export function checked(extras: Extra[]): Extra[] {
  const colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
  const point = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)
  const size = (v: unknown) => typeof v === 'number' && v > 0 && v < 1e5
  const good = (e: Extra) => colour(e.color) && (isText(e)
    ? typeof e.text === 'string' && e.text.length <= 2000 && point(e.at) && size(e.size) && Number.isFinite(e.angle) && FONTS.includes(e.font) && ['plain', 'outline', 'box'].includes(e.style)
    : KINDS.includes(e.kind) && size(e.width) && Array.isArray(e.points) && e.points.length > 0 && e.points.every(point))
  if (!Array.isArray(extras) || extras.length > 1000 || !extras.every(good)) throw new Refused('Those drawings are not valid.')
  return extras.filter((e) => !isText(e) || e.text.trim())
}
