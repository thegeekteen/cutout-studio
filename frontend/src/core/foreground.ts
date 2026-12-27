import type { Pixels, Plane } from './pixels'
import { plane } from './pixels'
import { growSquare } from './shapes'

// The colours of the subject alone, at an edge where they are mixed with the old background.
//
// The method of T. Germer et al., "Fast Multi-Level Foreground Estimation" (2020), as in pymatting (MIT), but
// worked out only near see-through pixels: everywhere else the picture itself is the answer.

const REGULAR = 1e-5
const NEAR = 4

interface Level {
  w: number
  h: number
  at: Int32Array // where the pixel's numbers are, or -1
  f: Float32Array // three for each pixel near an edge
  b: Float32Array
}

/** The picture with `alpha`, and with the background taken out of the colours. */
export function withCleanColours(rgb: Pixels, alpha: Plane): Pixels {
  const { w: W, h: H, d: A } = alpha
  const src = rgb.data
  const out = new Uint8Array(W * H * 4)
  const mean = { f: [0, 0, 0], b: [0, 0, 0] }
  let [nf, nb, mixed] = [0, 0, false]
  for (let i = 0, q = 0; i < A.length; i++, q += 4) {
    const a = A[i]!
    if (a > 229) {
      nf++
      for (let c = 0; c < 3; c++) mean.f[c]! += src[q + c]!
    } else if (a < 26) {
      nb++
      for (let c = 0; c < 3; c++) mean.b[c]! += src[q + c]!
    }
    if (!a) continue
    mixed ||= a < 255
    out[q] = src[q]!
    out[q + 1] = src[q + 1]!
    out[q + 2] = src[q + 2]!
    out[q + 3] = a
  }
  if (!mixed) return { width: W, height: H, data: out }

  let last: Level = {
    w: 1, h: 1, at: new Int32Array(1),
    f: Float32Array.from(mean.f, (v) => v / 255 / (nf + 1e-5)), b: Float32Array.from(mean.b, (v) => v / 255 / (nb + 1e-5)),
  }
  const levels = Math.max(Math.ceil(Math.log2(Math.max(W, H))), 1)
  for (let n = 0; n <= levels; n++) {
    const w = Math.max(Math.round(W ** (n / levels)), 1)
    const h = Math.max(Math.round(H ** (n / levels)), 1)
    const fromX = Int32Array.from({ length: w }, (_, x) => Math.min(Math.floor((x * W) / w), W - 1))
    const fromY = Int32Array.from({ length: h }, (_, y) => Math.min(Math.floor((y * H) / h), H - 1))
    const lastX = Int32Array.from({ length: w }, (_, x) => Math.min(Math.floor((x * last.w) / w), last.w - 1))
    const lastY = Int32Array.from({ length: h }, (_, y) => Math.min(Math.floor((y * last.h) / h), last.h - 1))
    const small = Math.max(w, h) <= 256
    let active = plane(w, h)
    if (small) active.d.fill(1)
    else {
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i++) {
          const a = A[fromY[y]! * W + fromX[x]!]!
          active.d[i] = +(a > 0 && a < 255)
        }
      active = growSquare(active, NEAR)
    }
    const at = new Int32Array(w * h).fill(-1)
    let count = 0
    for (let i = 0; i < at.length; i++) if (active.d[i]) at[i] = count++
    const [f, b] = [new Float32Array(count * 3), new Float32Array(count * 3)]
    const place = new Int32Array(count)
    const a = new Float32Array(count)
    const near = new Int32Array(count * 4)
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const k = at[i]!
        if (k < 0) continue
        const p = fromY[y]! * W + fromX[x]!
        place[k] = p * 4
        a[k] = A[p]! / 255
        const old = last.at[lastY[y]! * last.w + lastX[x]!]! * 3
        for (let c = 0; c < 3; c++) {
          // what lies outside the known part of the smaller copy is either subject or background: itself
          f[k * 3 + c] = old < 0 ? src[p * 4 + c]! / 255 : last.f[old + c]!
          b[k * 3 + c] = old < 0 ? src[p * 4 + c]! / 255 : last.b[old + c]!
        }
        const pick = (j: number) => (at[j]! < 0 ? k : at[j]!)
        near[k * 4] = pick(x ? i - 1 : i)
        near[k * 4 + 1] = pick(x + 1 < w ? i + 1 : i)
        near[k * 4 + 2] = pick(y ? i - w : i)
        near[k * 4 + 3] = pick(y + 1 < h ? i + w : i)
      }
    for (let round = Math.max(w, h) <= 32 ? 10 : 2; round; round--)
      for (let k = 0; k < count; k++) {
        const a0 = a[k]!
        const a1 = 1 - a0
        let [a00, a11] = [a0 * a0, a1 * a1]
        const a01 = a0 * a1
        const p = place[k]!
        const r = src[p]! / 255, g = src[p + 1]! / 255, bl = src[p + 2]! / 255
        let f0 = a0 * r, f1 = a0 * g, f2 = a0 * bl
        let b0 = a1 * r, b1 = a1 * g, b2 = a1 * bl
        for (let e = k * 4; e < k * 4 + 4; e++) {
          const j = near[e]!
          const da = REGULAR + Math.abs(a0 - a[j]!)
          a00 += da
          a11 += da
          const q = j * 3
          f0 += da * f[q]!, f1 += da * f[q + 1]!, f2 += da * f[q + 2]!
          b0 += da * b[q]!, b1 += da * b[q + 1]!, b2 += da * b[q + 2]!
        }
        const inv = 1 / (a00 * a11 - a01 * a01)
        const q = k * 3
        f[q] = clip((a11 * f0 - a01 * b0) * inv), f[q + 1] = clip((a11 * f1 - a01 * b1) * inv), f[q + 2] = clip((a11 * f2 - a01 * b2) * inv)
        b[q] = clip((a00 * b0 - a01 * f0) * inv), b[q + 1] = clip((a00 * b1 - a01 * f1) * inv), b[q + 2] = clip((a00 * b2 - a01 * f2) * inv)
      }
    last = { w, h, at, f, b }
    if (n === levels)
      for (let k = 0; k < count; k++) {
        const p = place[k]!
        if (!out[p + 3]) continue
        for (let c = 0; c < 3; c++) out[p + c] = f[k * 3 + c]! * 255 + 0.5
      }
  }
  return { width: W, height: H, data: out }
}

const clip = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
