import type { Rgb } from './colour'
import { blank, type Pixels } from './pixels'

/** How much of the pixel at x, y is inside a rounded box from `b` to `w - b`, `h - b`. */
function inside(x: number, y: number, w: number, h: number, b: number, r: number) {
  const dx = Math.max(b + r - x - 0.5, x + 0.5 - (w - b - r), 0)
  const dy = Math.max(b + r - y - 0.5, y + 0.5 - (h - b - r), 0)
  if (!r) return +(x >= b && y >= b && x < w - b && y < h - b)
  return Math.min(Math.max(r + 0.5 - Math.sqrt(dx * dx + dy * dy), 0), 1)
}

/** A border of `b` pixels around a photo, and corners rounded by `round` percent: 100 is as round as it goes. */
export function bordered(p: Pixels, b: number, colour: Rgb, round: number): Pixels {
  if (!b && !round) return p
  const [w, h] = [p.width + 2 * b, p.height + 2 * b]
  const out = blank(w, h)
  const { data } = out
  for (let i = 0; i < data.length; i += 4) {
    data[i] = colour[0]
    data[i + 1] = colour[1]
    data[i + 2] = colour[2]
    data[i + 3] = 255
  }
  for (let y = 0; y < p.height; y++) data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((y + b) * w + b) * 4)
  const r = (Math.min(w, h) / 2) * (round / 100)
  const inner = Math.max(r - b, 0)
  const far = Math.ceil(r)
  if (far) for (let y = 0; y < h; y++) {
    if (y >= far && y < h - far) continue
    for (let x = 0; x < w; x++) {
      if (x >= far && x < w - far) continue
      const o = (y * w + x) * 4
      const photo = inside(x, y, w, h, b, inner)
      if (b && photo < 1) {
        // here the photo ends within the pixel, and the border begins
        const a = (data[o + 3]! / 255) * photo
        for (let c = 0; c < 3; c++) data[o + c] = data[o + c]! * a + colour[c]! * (1 - a) + 0.5
        data[o + 3] = 255
      }
      data[o + 3] = data[o + 3]! * inside(x, y, w, h, 0, r) + 0.5
    }
  }
  return out
}
