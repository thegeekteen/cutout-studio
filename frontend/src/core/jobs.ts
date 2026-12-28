import type { Frame, Mark, Patch, PhotoSettings, Settings, Stroke } from '../types'
import * as codec from './codec'
import { bytes, copyFile, type Files, Refused } from './files'
import { withCleanColours } from './foreground'
import { follow, framed, sizeOf } from './frame'
import { heal } from './heal'
import * as im from './imaging'
import { alphaOf, type Box, blank, crop, over, type Pixels, type Plane, plane, type Size, where } from './pixels'
import { encode } from './png'
import { resize } from './resize'
import { cutOut, type Line, sections, strokesFor } from './split'
import { marksIn, marksLike } from './spots'
import { turn } from './turn'

// The heavy steps on one picture. They run in workers, several at a time, and leave their results in files.

export const EDITOR = 1500 // long side of the pictures the brush works on
export const PREVIEW = 1000
export const VIEW = 3200 // long side of what the page shows of a photo
export const LIMITS = { editor: EDITOR, file: 60 * 1024 * 1024, pixels: 120_000_000 } // the tests make them smaller

export type Kind = 'sticker' | 'photo'
export interface Facts {
  own_alpha: boolean // came with a see-through background
  input: Size
  master?: Size
  editor?: Size
  plain?: boolean
  missing?: Box[]
  content?: Size | null // of what is left of the cutout, in master pixels
  cut?: boolean
  large?: boolean
  done?: boolean
  touched?: boolean // input.png is not how it came any more; that is in input_first.png
}
export interface Shown {
  pieces: number
  finish: im.Finish | null
}
interface Item {
  id: string
  content: Size
  settings: Settings
  size_in: number
  x: number
  y: number
  angle: number
}

const at = (id: string, name: string) => `pictures/${id}/${name}`
const open = async (files: Files, path: string): Promise<Pixels> => {
  const b = await files.read(path)
  if (!b) throw new Refused('That picture is gone.')
  return codec.read(b)
}
const grey = (p: Pixels): Plane => {
  const out = plane(p.width, p.height)
  for (let i = 0; i < out.d.length; i++) out.d[i] = p.data[i * 4]!
  return out
}
const within = (p: Pixels, most: number): Pixels => {
  const k = most / Math.max(p.width, p.height)
  return k < 1 ? resize(p, [Math.max(Math.round(p.width * k), 1), Math.max(Math.round(p.height * k), 1)]) : p
}
const kindOf = (d: Uint8Array) => {
  const s = String.fromCharCode(...d.subarray(0, 12))
  return s.startsWith('\x89PNG') ? '.png' : s.startsWith('\xff\xd8\xff') ? '.jpg' : s.startsWith('RIFF') && s.endsWith('WEBP') ? '.webp' : null
}

async function drawing(files: Files, id: string, content: Size, settings: Settings, dpi: number, small: boolean) {
  const little = await open(files, at(id, 'art_small.png'))
  const f = im.finish(little, content, settings)
  const art = small ? little : await open(files, at(id, 'art.png'))
  return { ...im.render(art, f.drawn, settings, dpi * f.zoom), size: f.size }
}

/** The finished photo, or a smaller one for looking at. */
async function finishedPhoto(files: Files, id: string, s: PhotoSettings, full: Size, large: boolean, cut: boolean, seeThrough: boolean, frame: Frame | null, most?: number) {
  const k = most ? Math.min(most / Math.max(...(frame ? sizeOf(frame, full) : full)), 1) : 1
  const size: Size = [Math.max(Math.round(full[0] * k), 1), Math.max(Math.round(full[1] * k), 1)]
  const name = large ? 'large' : 'input'
  const quick = most && Math.max(...size) <= VIEW ? await files.read(at(id, `${name}_view.png`)) : null
  const out = resize(quick ? await codec.read(quick) : await open(files, at(id, `${name}.png`)), size, 'lanczos', true)
  const done = () => (frame ? framed(out, frame) : out)
  if (!cut) return done()
  const art = resize(await open(files, at(id, 'art.png')), size)
  const back = im.hex(s.color)
  for (let i = 0; i < out.data.length; i += 4) {
    const a = art.data[i + 3]!
    // the edge has its own colours, without the old background; everywhere else the photo is sharper
    if (a < 250) for (let c = 0; c < 3; c++) out.data[i + c] = art.data[i + c]!
    if (seeThrough) out.data[i + 3] = a
    else if (a < 255) for (let c = 0; c < 3; c++) out.data[i + c] = (out.data[i + c]! * a + back[c]! * (255 - a)) / 255 + 0.5
  }
  return done()
}

/** Base cutout and brush strokes: the art that gets its outline and size. */
async function shape(files: Files, id: string, kind: Kind, facts: Facts, strokes: Stroke[], base?: Pixels, rgb?: Pixels, smart?: Plane) {
  base ??= await open(files, at(id, 'base.png'))
  if (strokes.length) {
    rgb ??= await open(files, at(id, 'big.png'))
    smart ??= alphaOf(await open(files, at(id, 'smart.png')))
    base = im.applyStrokes(rgb, base, smart, strokes, facts.master![0] / facts.editor![0])
  }
  if (kind === 'photo') {
    await files.write(at(id, 'art.png'), await encode(base))
    return facts.content
  }
  const box = im.contentBox(base)
  if (!box) return null
  const art = crop(base, box)
  await files.write(at(id, 'art.png'), await encode(art))
  await files.write(at(id, 'art_small.png'), await encode(within(art, PREVIEW * 1.2)))
  return [art.width, art.height] as Size
}

/** The several subjects in a cutout, with the brush work, at the size of the editor. */
async function found(files: Files, id: string, strokes: Stroke[], lines: Line[]) {
  let base = await open(files, at(id, 'editor_base.png'))
  if (strokes.length) base = im.applyStrokes(await open(files, at(id, 'editor_source.png')), base, alphaOf(await open(files, at(id, 'editor_smart.png'))), strokes, 1)
  return sections(alphaOf(base), lines)
}

/** The picture as it is now, with the transparency it came with. */
async function current(files: Files, id: string, own_alpha: boolean): Promise<Pixels> {
  const p = await open(files, at(id, 'input.png'))
  if (own_alpha) grey(await open(files, at(id, 'input_alpha.png'))).d.forEach((v, i) => { p.data[i * 4 + 3] = v })
  return p
}

export const jobs = {
  /** A new file: checks it, and puts what the rest needs next to it. */
  async take(files: Files, id: string, file: Blob, kind: Kind, limits = LIMITS): Promise<Pick<Facts, 'own_alpha' | 'input'>> {
    if (file.size > limits.file) throw new Refused('This file is larger than 60 MB.')
    const ending = kindOf(await bytes(file.slice(0, 12)))
    if (!ending) throw new Refused('Only JPG, PNG and WebP pictures work here.')
    let p: Pixels
    try {
      p = await codec.read(file)
    } catch (e) {
      if (e instanceof Refused) throw e
      throw new Refused('This is not a picture I can read (JPG, PNG or WebP).', { cause: e })
    }
    if (Math.min(p.width, p.height) < 32) throw new Refused('This picture is too small.')
    if (p.width * p.height > limits.pixels) throw new Refused('This picture is too large.')
    const alpha = alphaOf(p)
    let [through, solid] = [0, false]
    for (const v of alpha.d) {
      through += +(v < 10)
      solid ||= v > 200
    }
    const own_alpha = through / alpha.d.length > 0.01 && solid
    const thumb = within(p, 500)
    const flat = blank(p.width, p.height)
    flat.data.fill(255)
    over(flat, p, 0, 0)
    await files.write(at(id, `original${ending}`), file)
    await files.write(at(id, 'input.png'), await encode(flat))
    if (kind === 'photo' && Math.max(p.width, p.height) > VIEW) await files.write(at(id, 'input_view.png'), await encode(within(flat, VIEW)))
    if (own_alpha) await files.write(at(id, 'input_alpha.png'), await encode(alpha))
    await files.write(at(id, 'thumb.png'), await encode(thumb))
    return { own_alpha, input: [p.width, p.height] }
  },

  read: (files: Files, id: string, name: string) => open(files, at(id, name)),

  async save(files: Files, id: string, name: string, p: Pixels, withView = false) {
    await files.write(at(id, `${name}.png`), await encode(p))
    if (withView && Math.max(p.width, p.height) > VIEW) await files.write(at(id, `${name}_view.png`), await encode(within(p, VIEW)))
  },

  /** One picture at another size, for the steps after. */
  async fit(files: Files, id: string, from: string, to: string, size: Size) {
    const p = resize(await open(files, at(id, from)), size, 'lanczos', true)
    await files.write(at(id, to), await encode(p))
    return p
  },

  /** The model's answer, or the transparency the picture came with. */
  async mask(files: Files, id: string, size: Size, answer: Float32Array | null) {
    const m = answer ? im.maskFrom(answer, Math.sqrt(answer.length), size) : grey(resize(await open(files, at(id, 'input_alpha.png')), size, 'bicubic', true))
    await files.write(at(id, 'mask.png'), await encode(m))
  },

  async cleanUp(files: Files, id: string, kind: Kind, facts: Facts, strokes: Stroke[], most = EDITOR): Promise<Partial<Facts>> {
    const rgb = await open(files, at(id, 'big.png'))
    const size: Size = [rgb.width, rgb.height]
    let a = grey(await open(files, at(id, 'mask.png')))
    if (kind === 'sticker') a = im.crisp(a) // the blade needs a hard edge
    if (!(kind === 'photo' && facts.own_alpha)) a = im.dropSpecks(a)
    const colours = im.byColour(rgb, a)
    const base = withCleanColours(rgb, a)
    const smart = withCleanColours(rgb, colours.smart)
    const e = Math.min(most / Math.max(...size), 1)
    const editor: Size = [Math.max(Math.round(size[0] * e), 1), Math.max(Math.round(size[1] * e), 1)]
    const missing = facts.own_alpha ? [] : im.missingParts(a, colours).map((b) => b.map((v, i) => Math.round((v * editor[i % 2]!) / size[i % 2]! * 10) / 10) as Box)
    for (const [name, p] of [
      ['base', base], ['smart', smart], ['editor_source', resize(rgb, editor, 'lanczos', true)], ['editor_base', resize(base, editor)], ['editor_smart', resize(smart, editor)],
    ] as const) await files.write(at(id, `${name}.png`), await encode(p))
    const more = { master: size, editor, plain: colours.plain && !facts.own_alpha, missing, cut: true }
    const content = await shape(files, id, kind, { ...facts, ...more }, strokes, base, rgb, colours.smart)
    return { ...more, ...(content !== undefined && { content }) }
  },

  shape: (files: Files, id: string, kind: Kind, facts: Facts, strokes: Stroke[]) => shape(files, id, kind, facts, strokes),

  // ---------- touching up ----------

  heal: async (_: Files, p: Pixels, hole: Plane) => heal(p, hole),
  marksIn: async (_: Files, p: Pixels, area: Mark, more: number) => marksIn(p, area, more),
  marksLike: async (_: Files, p: Pixels, sample: Mark, more: number) => marksLike(p, sample, more),
  current: async (files: Files, id: string) => encode(await current(files, id, true)),

  /** Puts filled spots into the picture, in this order; or, without any, puts back how it came. */
  async touch(files: Files, id: string, own_alpha: boolean, patches: Patch[] | null) {
    const names = ['', '_view'].map((v) => [at(id, `input${v}.png`), at(id, `input_first${v}.png`)] as const)
    if (!patches) {
      for (const [now, first] of names) await copyFile(files, first, now)
    } else {
      const p = await open(files, at(id, 'input.png'))
      if (!(await files.read(names[0]![1]))) for (const [now, first] of [...names].reverse()) await copyFile(files, now, first)
      for (const { box: [x0, y0, x1, y1], d, data } of patches)
        for (let y = y0, i = 0; y < y1; y++)
          for (let x = x0; x < x1; x++, i++) if (d[i]) p.data.set(data.subarray(i * 4, i * 4 + 3), (y * p.width + x) * 4)
      await files.write(names[0]![0], await encode(p))
      if (await files.read(names[1]![0])) await files.write(names[1]![0], await encode(within(p, VIEW)))
    }
    await files.write(at(id, 'thumb.png'), await encode(within(await current(files, id, own_alpha), 500)))
    if (!patches) for (const [, first] of names) await files.remove(first)
  },

  sections: (files: Files, id: string, strokes: Stroke[], lines: Line[]) => found(files, id, strokes, lines),

  /** Each group of parts as a file of its own, made of the picture as it came, with its brush work. */
  async pieces(files: Files, id: string, facts: Facts, strokes: Stroke[], lines: Line[], groups: number[][], most = EDITOR) {
    const { parts, map } = await found(files, id, strokes, lines)
    if (!groups.length || groups.some((g) => !g.length || g.some((n) => !parts[n - 1]))) throw new Refused('Those parts are not there.')
    const input = await open(files, at(id, 'input.png'))
    const alpha = facts.own_alpha ? grey(await open(files, at(id, 'input_alpha.png'))) : null
    const all: { data: Blob; strokes: Stroke[] }[] = []
    for (const g of groups) {
      const { out, box } = cutOut(input, alpha, map, g)
      all.push({ data: await encode(out), strokes: strokesFor(strokes, map, g, facts.input, box, most) })
    }
    return all
  },

  /** The preview, the number of pieces and the size. */
  async show(files: Files, id: string, content: Size | null, settings: Settings): Promise<Shown> {
    if (!content) {
      await files.write(at(id, 'preview.png'), await encode(blank(8, 8)))
      return { pieces: 0, finish: null }
    }
    const art = await open(files, at(id, 'art_small.png'))
    const finish = im.finish(art, content, settings)
    const { out, pieces } = im.render(art, finish.drawn, settings, (PREVIEW / Math.max(...finish.size)) * finish.zoom)
    await files.write(at(id, 'preview.png'), await encode(out))
    return { pieces, finish }
  },

  /** The finished sticker at one size, for the sheet editor. */
  async sticker(files: Files, id: string, content: Size, settings: Settings, dpi: number) {
    return encode((await drawing(files, id, content, settings, dpi, dpi <= 220)).out)
  },

  /** Its bare shape at one size, not turned. */
  async stencil(files: Files, id: string, content: Size, settings: Settings, dpi: number): Promise<{ size: Size; solid: Plane }> {
    const { out, size } = await drawing(files, id, content, settings, dpi, true)
    return { size, solid: where(alphaOf(out), (v) => v > 100) }
  },

  look: async (files: Files, id: string, s: PhotoSettings, full: Size, large: boolean, cut: boolean, seeThrough: boolean, frame: Frame | null, most: number) =>
    codec.view(await finishedPhoto(files, id, s, full, large, cut, seeThrough, frame, most)),

  async photoFile(files: Files, id: string, s: PhotoSettings, full: Size, large: boolean, cut: boolean, seeThrough: boolean, frame: Frame | null) {
    const p = await finishedPhoto(files, id, s, full, large, cut, seeThrough, frame)
    return seeThrough ? encode(p) : codec.jpeg(p)
  },

  /** The kept part of a photo as a file of its own, without its settings but with its brush work. */
  async kept(files: Files, id: string, own_alpha: boolean, frame: Frame, strokes: Stroke[], most = EDITOR) {
    const p = await current(files, id, own_alpha)
    return { data: await encode(framed(p, frame)), strokes: follow(strokes, frame, [p.width, p.height], most) }
  },

  /** What is wanted of the finished sticker: the picture, its cut line, or both. */
  async stickerFile(files: Files, id: string, content: Size, settings: Settings, png: boolean, svg: boolean) {
    const { out } = await drawing(files, id, content, settings, im.DPI, false)
    return { png: png ? await encode(out, im.DPI) : null, svg: svg ? im.cutLine(alphaOf(out), im.DPI) : null }
  },

  /** One page of a sheet, cut down to what is on it unless `whole`. */
  async page(files: Files, paper: im.Paper, items: Item[], dpi: number, whole: boolean, svg: boolean) {
    const [W, H] = im.PAPERS[paper].map((v) => Math.round(v * dpi)) as Size
    const sheet = blank(W, H)
    const made = new Map<string, Pixels>()
    for (const i of items) {
      const key = `${i.id} ${i.size_in}`
      let one = made.get(key)
      if (!one) {
        one = (await drawing(files, i.id, i.content, { ...i.settings, size_in: i.size_in }, dpi, dpi <= 220)).out
        if (items.filter((j) => j.id === i.id && j.size_in === i.size_in).length > 1) made.set(key, one)
      }
      one = turn(one, i.angle)
      over(sheet, one, Math.round(i.x * dpi - one.width / 2), Math.round(i.y * dpi - one.height / 2))
    }
    const box = whole ? null : im.contentBox(sheet)
    const out = box ? crop(sheet, box) : sheet
    return { png: await encode(out, whole ? undefined : dpi), svg: svg ? im.cutLine(alphaOf(out), dpi) : null }
  },

  async copy(files: Files, from: string, to: string, names: string[] | null) {
    const there = await files.list(`pictures/${from}`)
    // its picture.json is written last: without one, a folder is cleaned up at the next start
    for (const n of there) if (n !== 'picture.json' && (!names || names.some((m) => n.startsWith(m)))) await copyFile(files, at(from, n), at(to, n))
  },
}
export type Jobs = typeof jobs
type Args<K extends keyof Jobs> = Parameters<Jobs[K]> extends [Files, ...infer A] ? A : never
export type Made<K extends keyof Jobs> = Awaited<ReturnType<Jobs[K]>>

export interface Pool {
  run<K extends keyof Jobs>(name: K, ...args: Args<K>): Promise<Made<K>>
}
/** In this very thread; for the tests. */
export const direct = (files: Files): Pool => ({
  run: async (name, ...args) => (jobs[name] as (...a: unknown[]) => unknown)(files, ...args) as never,
})
