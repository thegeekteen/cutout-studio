import type { Extra, Frame, PhotoSettings } from '../../types'
import { blurred } from './blur'
import { bordered } from './border'
import * as codec from './codec'
import { hex } from './colour'
import { type Files, Refused } from './files'
import { draw, hide, placed } from './extras'
import { fonts } from './fonts'
import { framed, planned, sizeOf, WHOLE } from './frame'
import { NO_LIGHT, shade, tone } from './light'
import { onto } from './onto'
import { crop, over, type Pixels, type Size } from './pixels'
import { resize } from './resize'

// The finished photo: the picture itself, its light, the crop, and what is behind it. All of it is quick, so
// it is done anew each time, from what the models have made.

export const VIEW = 3200 // long side of what the page shows of a photo

/** What there is of a photo, and what is wanted of it. */
export interface Asked {
  s: PhotoSettings
  full: Size // at this quality, before cropping
  large: boolean // made larger by the model
  cut: boolean // with its cutout
  frame: Frame | null
  extras: Extra[]
  input: Size
}

/** For the page. `whole`: before cropping. `bare`: without its light and what is behind it; that is `ground`, without its light too. `clean`: without text and drawings. */
export type Part = 'look' | 'whole' | 'bare' | 'ground' | 'clean'
export function partOf(a: Asked, part: Part): Asked {
  if (part !== 'look') a = { ...a, extras: [], s: { ...a.s, border: 0, round: 0, size_px: null } }
  if (part === 'whole') return { ...a, frame: null, s: { ...a.s, edges: 0 } }
  if (part === 'ground') return { ...a, s: { ...a.s, ...NO_LIGHT } }
  if (part === 'bare') return { ...a, s: { ...a.s, ...NO_LIGHT, background: a.cut ? 'remove' : 'keep' } }
  return a
}

/** As large as it takes to fill this, and the middle of it. */
function filling(p: Pixels, [w, h]: Size): Pixels {
  const k = Math.max(w / p.width, h / p.height)
  const q = resize(p, [Math.max(Math.round(p.width * k), w), Math.max(Math.round(p.height * k), h)], 'lanczos', true)
  const [x, y] = [(q.width - w) >> 1, (q.height - h) >> 1]
  return q.width === w && q.height === h ? q : crop(q, [x, y, x + w, y + h])
}

/** Text and drawings. Without a canvas, in the tests, only parts are hidden. */
async function add(p: Pixels, a: Asked) {
  const place = placed(a.frame ?? WHOLE, a.input, p.width)
  hide(p, a.extras, place)
  if (typeof OffscreenCanvas === 'undefined' || a.extras.every((e) => e.kind === 'hide')) return
  await fonts()
  const g = new OffscreenCanvas(p.width, p.height).getContext('2d')
  if (!g) throw new Refused('This picture is too large for this device.')
  draw(g, a.extras, place)
  over(p, g.getImageData(0, 0, p.width, p.height), 0, 0)
}

/** The finished photo, or one of at most this many pixels long for looking at. */
export async function finished(files: Files, id: string, a: Asked, most = Infinity, only?: Part): Promise<Pixels> {
  const open = async (name: string) => {
    const b = await files.read(`pictures/${id}/${name}`)
    return b && codec.read(b)
  }
  const there = async (name: string) => {
    const p = await open(name)
    if (!p) throw new Refused('That picture is gone.')
    return p
  }
  const { s, frame } = a
  const kept = frame ? sizeOf(frame, a.full) : a.full
  const { inner, edge } = planned(kept, s.border, Math.min(most, s.size_px ?? Infinity))
  const k = Math.max(...inner) / Math.max(...kept)
  const size: Size = frame ? [Math.max(Math.round(a.full[0] * k), 1), Math.max(Math.round(a.full[1] * k), 1)] : inner
  const name = a.large ? 'large' : 'input'
  const quick = Number.isFinite(most) && Math.max(...size) <= VIEW ? await open(`${name}_view.png`) : null
  let out = resize(quick ?? (await there(`${name}.png`)), size, 'lanczos', true)
  const cropped = (p: Pixels) => (frame ? framed(p, frame, inner) : p)
  let ground: Pixels | null = null
  if (a.cut) {
    const art = resize(await there('art.png'), size)
    for (let i = 3; i < out.data.length; i += 4) out.data[i] = art.data[i]!
    if (s.background === 'blur') ground = cropped(tone(blurred(out, s.blur), s)) // of the photo with its own colours
    for (let i = 0; i < out.data.length; i += 4) {
      // the edge has its own colours, without the old background; everywhere else the photo is sharper
      if (art.data[i + 3]! < 250) for (let c = 0; c < 3; c++) out.data[i + c] = art.data[i + c]!
    }
  }
  out = cropped(tone(out, s))
  if (a.cut && s.background === 'picture') ground = filling(await there('back.jpg'), [out.width, out.height])
  if (only === 'ground' && ground) return ground
  if (ground) onto(out, ground)
  else if (a.cut && s.background === 'color') onto(out, hex(s.color))
  shade(out, s)
  if (a.extras.length) await add(out, a)
  return bordered(out, edge, hex(s.border_color), s.round)
}
