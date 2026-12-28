import type { Pixels, Size } from './pixels'
import { resize } from './resize'

/** Three passes of a plain average come very close to a real blur. `d` has four values for each pixel. */
function average(d: Float32Array, w: number, h: number, r: number) {
  const line = new Float32Array(Math.max(w, h) * 4)
  const run = (start: number, step: number, n: number) => {
    const sum = [0, 0, 0, 0]
    const add = (i: number, sign: number) => {
      if (i < 0 || i >= n) return // nothing out there, and it does not count
      for (let c = 0; c < 4; c++) sum[c]! += sign * d[start + i * step + c]!
    }
    for (let i = 0; i < r; i++) add(i, 1)
    for (let i = 0; i < n; i++) {
      add(i + r, 1)
      add(i - r - 1, -1)
      for (let c = 0; c < 4; c++) line[i * 4 + c] = sum[c]!
    }
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) d[start + i * step + c] = line[i * 4 + c]!
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) run(y * w * 4, 4, w)
    for (let x = 0; x < w; x++) run(x * 4, w * 4, h)
  }
}

/** The background of a cutout out of focus. The subject does not count, so it leaves no glow around itself. `much`: 1 to 100. */
export function blurred(p: Pixels, much: number): Pixels {
  const size: Size = [p.width, p.height]
  const wide = Math.max((Math.max(...size) * 0.04 * much) / 100, 0.5)
  const k = Math.min(3 / wide, 1) // what is blurred does not need all its pixels
  const back: Pixels = { ...p, data: new Uint8Array(p.data) }
  for (let i = 3; i < back.data.length; i += 4) back.data[i] = 255 - back.data[i]!
  const small = k < 1 ? resize(back, [Math.max(Math.round(size[0] * k), 1), Math.max(Math.round(size[1] * k), 1)]) : back
  const { width: w, height: h, data } = small
  const d = new Float32Array(data.length)
  for (let i = 0; i < d.length; i += 4) {
    const a = data[i + 3]! + 0.01 // where there is only subject, at least something
    for (let c = 0; c < 3; c++) d[i + c] = data[i + c]! * a
    d[i + 3] = a
  }
  average(d, w, h, Math.max(Math.round((Math.sqrt(4 * (wide * k) ** 2 + 1) - 1) / 2), 1))
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = Math.min(Math.max(d[i + c]! / d[i + 3]!, 0), 255) + 0.5
    data[i + 3] = 255
  }
  return k < 1 ? resize(small, size, 'bicubic', true) : small
}
