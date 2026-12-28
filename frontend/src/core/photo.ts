import type { Frame, PhotoSettings } from '../types'
import * as codec from './codec'
import { hex } from './colour'
import { type Files, Refused } from './files'
import { framed, sizeOf } from './frame'
import { NO_LIGHT, shade, tone } from './light'
import { onto } from './onto'
import type { Pixels, Size } from './pixels'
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
}

/** For the page. `whole`: before cropping. `bare`: also without its light and what is behind it. */
export type Part = 'look' | 'whole' | 'bare'
export function partOf(a: Asked, part: Part): Asked {
  if (part === 'whole') return { ...a, frame: null, s: { ...a.s, edges: 0 } }
  if (part === 'bare') return { ...a, s: { ...a.s, ...NO_LIGHT, background: a.cut ? 'remove' : 'keep' } }
  return a
}

/** The finished photo, or one of at most this many pixels long for looking at. */
export async function finished(files: Files, id: string, a: Asked, most = Infinity): Promise<Pixels> {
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
  const k = Math.min(most / Math.max(...(frame ? sizeOf(frame, a.full) : a.full)), 1)
  const size: Size = [Math.max(Math.round(a.full[0] * k), 1), Math.max(Math.round(a.full[1] * k), 1)]
  const name = a.large ? 'large' : 'input'
  const quick = Number.isFinite(most) && Math.max(...size) <= VIEW ? await open(`${name}_view.png`) : null
  let out = resize(quick ?? (await there(`${name}.png`)), size, 'lanczos', true)
  if (a.cut) {
    const art = resize(await there('art.png'), size)
    for (let i = 0; i < out.data.length; i += 4) {
      const v = art.data[i + 3]!
      // the edge has its own colours, without the old background; everywhere else the photo is sharper
      if (v < 250) for (let c = 0; c < 3; c++) out.data[i + c] = art.data[i + c]!
      out.data[i + 3] = v
    }
  }
  tone(out, s)
  if (frame) out = framed(out, frame)
  if (a.cut && s.background === 'color') onto(out, hex(s.color))
  return shade(out, s)
}
