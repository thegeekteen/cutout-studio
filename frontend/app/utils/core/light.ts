import type { Light, LookName } from '../../types'
import type { Pixels } from './pixels'

// Brightness, contrast, colour, and ready-made looks. The page runs the same code while you drag a slider.

export const NO_LIGHT: Light = { light: 0, contrast: 0, shadows: 0, highlights: 0, vivid: 0, warm: 0, edges: 0, look: 'none' }

/** A look is a push on the same sliders, and for some a tint: what black, grey and white become. */
interface Look extends Partial<Omit<Light, 'look'>> {
  tint?: [black: number, white: number, bend: number][] // for red, green and blue
}
export const LOOKS: Record<LookName, Look> = {
  none: {},
  vivid: { vivid: 35, contrast: 22, shadows: 8 },
  sunny: { warm: 45, light: 10, vivid: 10 },
  cool: { warm: -45, contrast: 10 },
  faded: { vivid: -28, contrast: -8, tint: [[0.09, 0.96, 1], [0.08, 0.95, 1], [0.12, 0.93, 1]] },
  mono: { vivid: -100, contrast: 25 },
  old: { vivid: -100, contrast: 5, tint: [[0.07, 1, 0.85], [0.045, 0.95, 1], [0.03, 0.82, 1.15]] },
  drama: { vivid: -18, contrast: 45, shadows: 15, highlights: -20, edges: 35 },
}

const between = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high)

/** The sliders and the look together. */
function sum(s: Light): Omit<Light, 'look'> & Pick<Look, 'tint'> {
  const look = LOOKS[s.look]
  const add = (k: 'light' | 'contrast' | 'shadows' | 'highlights' | 'vivid' | 'warm') => between(s[k] + (look[k] ?? 0), -100, 100)
  return {
    light: add('light'), contrast: add('contrast'), shadows: add('shadows'), highlights: add('highlights'), vivid: add('vivid'), warm: add('warm'),
    edges: between(s.edges + (look.edges ?? 0), 0, 100), tint: look.tint,
  }
}
export const plain = (s: Light) => s.look === 'none' && !s.light && !s.contrast && !s.shadows && !s.highlights && !s.vivid && !s.warm && !s.edges

/** What one value from 0 to 1 becomes. Never falls where it should rise, so nothing turns inside out. */
function curve(s: Omit<Light, 'look'>) {
  const bend = 2 ** (-s.light / 100)
  const dark = (s.shadows / 100) * (s.shadows > 0 ? 2 : 0.9)
  const bright = (-s.highlights / 100) * (s.highlights > 0 ? 0.9 : 2)
  const c = s.contrast / 100
  return (v: number) => {
    let x = v ** bend
    x += dark * x * (1 - x) ** 3
    x -= bright * (1 - x) * x ** 3
    if (c > 0) x += c * ((x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2) - x)
    else x = 0.5 + (x - 0.5) * (1 + 0.7 * c)
    return between(x, 0, 1)
  }
}

/** Changes the picture itself. See-through stays see-through. */
export function tone(p: Pixels, s: Light): Pixels {
  if (plain(s)) return p
  const all = sum(s)
  const f = curve(all)
  const w = all.warm / 100
  const channel = (g: (x: number) => number) => Float32Array.from({ length: 256 }, (_, v) => 255 * g(f(v / 255)))
  const red = channel((x) => (w > 0 ? x ** (1 - 0.18 * w) : x * (1 + 0.22 * w)))
  const green = channel((x) => x)
  const blue = channel((x) => (w > 0 ? x * (1 - 0.25 * w) : x ** (1 + 0.18 * w)))
  const k = 1 + (all.vivid / 100) * (all.vivid > 0 ? 0.8 : 1)
  const [reds, greens, blues] = [0, 1, 2].map((c) => {
    const [black, white, bend] = all.tint?.[c] ?? [0, 1, 1]
    return Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * (black + (white - black) * (v / 255) ** bend)))
  }) as [Uint8Array, Uint8Array, Uint8Array]
  const { data } = p
  const at = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0)
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const r = red[data[i]!]!
    const g = green[data[i + 1]!]!
    const b = blue[data[i + 2]!]!
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b
    data[i] = reds[at(grey + (r - grey) * k)]!
    data[i + 1] = greens[at(grey + (g - grey) * k)]!
    data[i + 2] = blues[at(grey + (b - grey) * k)]!
  }
  return p
}

/** Darker towards the corners. */
export function shade(p: Pixels, s: Light): Pixels {
  const much = (sum(s).edges / 100) * 0.75
  if (!much) return p
  const { width: w, height: h, data } = p
  const across = Float32Array.from({ length: w }, (_, x) => ((x + 0.5) / w - 0.5) ** 2 * 2)
  for (let y = 0, i = 0; y < h; y++) {
    const down = ((y + 0.5) / h - 0.5) ** 2 * 2
    for (let x = 0; x < w; x++, i += 4) {
      const t = (Math.sqrt(across[x]! + down) - 0.35) / 0.65 // 1 in the corners
      if (t <= 0) continue
      const k = 1 - much * t * t * (3 - 2 * t)
      data[i] = data[i]! * k + 0.5
      data[i + 1] = data[i + 1]! * k + 0.5
      data[i + 2] = data[i + 2]! * k + 0.5
    }
  }
  return p
}

/** What the sliders should say for this picture. Careful: a good photo hardly changes. */
export function auto(p: Pixels): Light {
  const count = new Uint32Array(256)
  let [n, r, b, grey, colour, white, all] = [0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < p.data.length; i += 4) {
    if (p.data[i + 3]! < 128) continue
    const [x, y, z] = [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!]
    const v = Math.round(0.2126 * x + 0.7152 * y + 0.0722 * z)
    all++
    if (Math.min(x, y, z) > 243) white++
    if (v < 5 || v > 250) continue // a white background says nothing about the light
    count[v]!++
    n++
    const [low, high] = [Math.min(x, y, z), Math.max(x, y, z)]
    colour += (high - low) / high
    if (high - low < 60) { // nearly grey: here a tint shows
      r += x
      b += z
      grey++
    }
  }
  if (n < 100) return { ...NO_LIGHT }
  const share = (part: number) => {
    let [v, left] = [0, part * n]
    while (v < 255 && (left -= count[v]!) > 0) v++
    return v / 255
  }
  const [dark, middle, bright] = [share(0.01), share(0.5), share(0.99)]
  const goal = middle + (0.47 - middle) * 0.55
  const light = between(-100 * Math.log2(Math.log(goal) / Math.log(middle)), -12, 45) // too bright is seldom wrong
  const contrast = between((0.88 - (bright - dark)) * 110, 0, 45)
  const warm = grey > n * 0.08 && white < all * 0.03 ? // where white is white, there is no tint
    between(((b - r) / grey / 255) * 160, -22, 22) : 0
  const vivid = between((0.32 - colour / n) * 70, 0, 15)
  const step = (v: number) => (Math.abs(v) < 3 ? 0 : Math.round(v))
  return { ...NO_LIGHT, light: step(light), contrast: step(contrast), warm: step(warm), vivid: colour / n < 0.03 ? 0 : step(vivid) } // black and white stays so
}
