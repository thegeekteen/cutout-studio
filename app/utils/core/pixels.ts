/** A picture in memory: 8 bits, red green blue alpha, colours not premultiplied. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

export type Size = [width: number, height: number]
export type Box = [x0: number, y0: number, x1: number, y1: number]

/** One value for each pixel: a yes or no, or how see-through it is. */
export interface Plane {
  w: number
  h: number
  d: Uint8Array
}

export const plane = (w: number, h: number): Plane => ({ w, h, d: new Uint8Array(w * h) })
export const blank = (width: number, height: number): Pixels => ({ width, height, data: new Uint8Array(width * height * 4) })

export function alphaOf(p: Pixels): Plane {
  const out = plane(p.width, p.height)
  for (let i = 0, q = 3; i < out.d.length; i++, q += 4) out.d[i] = p.data[q]!
  return out
}

export const where = (p: Plane, test: (v: number) => boolean): Plane => {
  const yes = Uint8Array.from({ length: 256 }, (_, v) => +test(v))
  return { w: p.w, h: p.h, d: p.d.map((v) => yes[v]!) }
}

export function crop(p: Pixels, [x0, y0, x1, y1]: Box): Pixels {
  const out = blank(x1 - x0, y1 - y0)
  for (let y = y0; y < y1; y++) out.data.set(p.data.subarray((y * p.width + x0) * 4, (y * p.width + x1) * 4), (y - y0) * out.width * 4)
  return out
}

/** Around everything that is not 0. */
export function around(p: Plane): Box | null {
  let [x0, y0, x1, y1] = [p.w, p.h, 0, 0]
  for (let y = 0, i = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++, i++)
      if (p.d[i]) {
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        y1 = y + 1
      }
  return x1 ? [x0, y0, x1, y1] : null
}

/** Puts `top` over `under`, its top left corner at x, y. What sticks out is left off. */
export function over(under: Pixels, top: Pixels, x: number, y: number) {
  const [a, b] = [under.data, top.data]
  const [x0, x1] = [Math.max(-x, 0), Math.min(top.width, under.width - x)]
  for (let j = Math.max(-y, 0); j < Math.min(top.height, under.height - y); j++)
    for (let i = x0, q = (j * top.width + x0) * 4, o = ((y + j) * under.width + x + x0) * 4; i < x1; i++, q += 4, o += 4) {
      const s = b[q + 3]!
      if (!s) continue
      const d = a[o + 3]!
      if (s === 255 || !d) {
        a[o] = b[q]!
        a[o + 1] = b[q + 1]!
        a[o + 2] = b[q + 2]!
        a[o + 3] = s
        continue
      }
      const rest = (d * (255 - s)) / 255
      const all = s + rest
      for (let c = 0; c < 3; c++) a[o + c] = (b[q + c]! * s + a[o + c]! * rest) / all + 0.5
      a[o + 3] = all + 0.5
    }
}
