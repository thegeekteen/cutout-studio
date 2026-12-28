import type { Sheet as Full, SheetBrief, SheetChange, SheetItem } from '../../types'
import { Refused } from './files'
import * as im from './imaging'
import { around, type Plane, plane, type Size } from './pixels'
import { crc32 } from './png'
import { growSquare } from './shapes'
import { cleanName, newId, now, type Picture, type Studio } from './studio'
import { turnPlane } from './turn'

// Sticker sheets: saved documents of which sticker sits where, how large and how turned.
//
// Positions are inches from the top left of the printable area to the middle of the sticker, angles are
// clockwise degrees. A sticker keeps the outline and brush work of its picture, so a later change to the
// picture shows on every sheet.

const GRID = 24 // squares per inch while looking for free places
export const FINE = 96 // squares per inch for sizes and for "do these touch"; a multiple of GRID
const CORNER = 0.7 // inches kept free in every corner for the marks a cutting machine needs
const MOST = 400 // stickers on one sheet

/** A sticker's shape at one size, not turned. */
export interface Stencil {
  size: Size
  solid: Plane // at FINE, 0 or 1
}
type Spot = [page: number, x: number, y: number, angle: number]
export type Item = Pick<SheetItem, 'id' | 'picture' | 'page' | 'x' | 'y' | 'size_in' | 'angle'>
export interface Sheet {
  id: string
  project: string | null
  name: string
  added: number
  paper: im.Paper
  gap_mm: number
  corners: boolean
  pages: number
  items: Item[]
  revision: number
}

// ---------- finding free places ----------

/** A square counts as used if any of it is. */
function coarse(solid: Plane): Plane {
  const n = FINE / GRID
  const out = plane(Math.ceil(solid.w / n), Math.ceil(solid.h / n))
  for (let y = 0, i = 0; y < solid.h; y++) for (let x = 0; x < solid.w; x++, i++) if (solid.d[i]) out.d[Math.floor(y / n) * out.w + Math.floor(x / n)] = 1
  return out
}

/** With a disc around every square; `m` squares larger on each side. */
function grown(mask: Plane, m: number): Plane {
  const out = plane(mask.w + 2 * m, mask.h + 2 * m)
  const reach = Array.from({ length: 2 * m + 1 }, (_, i) => Math.round(Math.sqrt(m * m - (i - m) ** 2)))
  for (let y = 0, i = 0; y < mask.h; y++)
    for (let x = 0; x < mask.w; x++, i++)
      if (mask.d[i])
        for (let j = 0; j <= 2 * m; j++) {
          const row = (y + j) * out.w + x + m
          out.d.fill(1, row - reach[j]!, row + reach[j]! + 1)
        }
  return out
}

// one square extra: both stickers sit up to half a square off when printed
const margin = (gap: number) => Math.ceil(gap * im.MM * GRID) + 1

/** Rows of single bits, so that 32 squares are compared at once. */
class Field {
  readonly words: number
  readonly d: Uint32Array
  constructor(readonly w: number, readonly h: number) {
    this.words = Math.ceil(w / 32)
    this.d = new Uint32Array(this.words * h)
  }
  mark(p: Plane, x: number, y: number) {
    for (let j = Math.max(-y, 0); j < Math.min(p.h, this.h - y); j++)
      for (let i = Math.max(-x, 0); i < Math.min(p.w, this.w - x); i++) if (p.d[j * p.w + i]) this.d[(y + j) * this.words + ((x + i) >> 5)]! |= 1 << ((x + i) & 31)
  }
}

interface Shape {
  size: Size
  margin: number
  area: number
  turns: { w: number; h: number; grown: Plane; bits: Field[] }[] // the four quarter turns; bits: moved right by 0 to 31 squares
}

export function shapeOf(s: Stencil, gap: number): Shape {
  const mask = coarse(s.solid)
  const m = margin(gap)
  const around = grown(mask, m)
  return {
    size: s.size, margin: m, area: mask.d.reduce((a, b) => a + b, 0),
    turns: [0, 1, 2, 3].map((k) => {
      const t = turnPlane(mask, 360 - 90 * k)
      const bits = Array.from({ length: 32 }, (_, by) => {
        const f = new Field(t.w + by, t.h)
        f.mark(t, by, 0)
        return f
      })
      return { w: t.w, h: t.h, grown: turnPlane(around, 360 - 90 * k), bits }
    }),
  }
}

export function emptyPage(paper: im.Paper, corners: boolean): Field {
  const [w, h] = im.PAPERS[paper].map((v) => Math.floor((v - im.FIT_MARGIN) * GRID)) as Size
  const f = new Field(w, h)
  if (corners) {
    const c = Math.round(CORNER * GRID)
    const square = { w: c, h: c, d: new Uint8Array(c * c).fill(1) }
    for (const x of [0, w - c]) for (const y of [0, h - c]) f.mark(square, x, y)
  }
  return f
}

/** The free spot nearest the top of the page. Marks it as used. */
function place(used: Field, s: Shape): [number, number, number] | null {
  let best: { bottom: number; x: number; y: number; k: number } | null = null
  s.turns.forEach((t, k) => {
    if (t.h > used.h || t.w > used.w) return
    for (let y = 0; y <= used.h - t.h; y++) {
      if (best && y + t.h > best.bottom) return
      for (let x = 0; x <= used.w - t.w; x++) {
        const f = t.bits[x & 31]!
        const first = x >> 5
        let free = true
        for (let j = 0, o = y * used.words + first, i = 0; free && j < t.h; j++, o += used.words) for (let n = 0; n < f.words; n++, i++) if (used.d[o + n]! & f.d[i]!) { free = false; break }
        if (!free) continue
        if (!best || y + t.h < best.bottom || x < best.x) best = { bottom: y + t.h, x, y, k }
        return
      }
    }
  })
  if (!best) return null
  const { x, y, k } = best as { x: number; y: number; k: number }
  used.mark(s.turns[k]!.grown, x - s.margin, y - s.margin)
  const [w, h] = k % 2 ? [s.size[1], s.size[0]] : s.size
  return [x / GRID + w / 2, y / GRID + h / 2, (360 - 90 * k) % 360]
}

/** For every shape where it goes, or null when it does not fit on any page. */
export function pack(shapes: Shape[], pages: Field[], blank: () => Field, most = 99): (Spot | null)[] {
  const spots: (Spot | null)[] = shapes.map(() => null)
  const full = new Map<Shape, Set<number>>() // pages that had no room: no need to look again
  const order = shapes.map((_, i) => i).sort((a, b) => shapes[b]!.area - shapes[a]!.area || a - b)
  for (const n of order) {
    const s = shapes[n]!
    let no = full.get(s)
    if (!no) full.set(s, (no = new Set()))
    for (let i = 0; i < most; i++) {
      if (no.has(i)) continue
      const fresh = i === pages.length
      const field = fresh ? blank() : pages[i]!
      const spot = place(field, s)
      if (spot) {
        if (fresh) pages.push(field)
        spots[n] = [i, ...spot]
        break
      }
      no.add(i)
      if (fresh) {
        for (let j = i; j < most; j++) no.add(j)
        break
      }
    }
  }
  return spots
}

// ---------- saved sheets ----------

const four = (v: number) => Math.round(v * 1e4) / 1e4

export class Sheets {
  all = new Map<string, Sheet>()
  private kept = new Map<string, Promise<Stencil>>() // moving a sticker needs all of them: keep the recent ones

  constructor(private studio: Studio) {}

  async load() {
    for (const f of await this.studio.files.list('sheets')) {
      const s = (await this.studio.json(`sheets/${f}`)) as Sheet | null
      if (s?.id && Array.isArray(s.items) && !this.all.has(s.id)) this.all.set(s.id, s)
    }
  }

  get(id: string): Sheet {
    const s = this.all.get(id)
    if (!s) throw new Refused('That sheet is gone.')
    return s
  }

  /** Only from the sheet's own project: a sticker that is moved away leaves the sheet. */
  private picture(s: Sheet, id: string): Picture | null {
    const p = this.studio.pictures.get(id)
    return p && p.saved.project === s.project && p.ready && p.kind === 'sticker' && p.facts.content ? p : null
  }

  async save(s: Sheet) {
    s.revision++
    const path = `sheets/${s.id}.json`
    if (this.all.has(s.id)) await this.studio.files.write(path, JSON.stringify(s))
    if (!this.all.has(s.id)) await this.studio.files.remove(path) // deleted meanwhile
  }

  /** The stickers whose picture is still there. */
  live = (s: Sheet) => s.items.filter((i) => this.picture(s, i.picture))
  filled = (s: Sheet) => [...new Set(this.live(s).map((i) => i.page))].sort((a, b) => a - b)

  private stencil(p: Picture, size: number): Promise<Stencil> {
    const key = `${p.id} ${p.saved.revision} ${size.toFixed(3)}`
    let made = this.kept.get(key)
    if (!made) made = this.studio.pool.run('stencil', p.id, p.content(), { ...p.settings, size_in: size }, FINE)
    this.kept.delete(key)
    this.kept.set(key, made)
    made.catch(() => this.kept.delete(key))
    if (this.kept.size > 600) this.kept.delete(this.kept.keys().next().value!)
    return made
  }

  private async shapes(wanted: [string, number][], gap: number): Promise<(id: string, size: number) => Shape> {
    const all = new Map<string, Shape>()
    await Promise.all(wanted.map(async ([id, size]) => {
      const key = `${id} ${size}`
      if (all.has(key)) return
      all.set(key, null as never)
      all.set(key, shapeOf(await this.stencil(this.studio.get(id), size), gap))
    }))
    return (id, size) => all.get(`${id} ${size}`)!
  }

  /** Leaves out a picture that is removed at this very moment. */
  private async stencils(items: Item[]) {
    const all = await Promise.all(items.map(async (i) => {
      try {
        return [i, await this.stencil(this.studio.get(i.picture), i.size_in)] as const
      } catch {
        return null
      }
    }))
    return all.filter((v) => v !== null)
  }

  async create(ids: string[], paper: im.Paper, project: string): Promise<Sheet> {
    const numbers = [...this.all.values()].filter((s) => s.project === project).map((s) => Number(/^Sheet (\d+)$/.exec(s.name)?.[1] ?? 0))
    const s: Sheet = {
      id: newId(), project, name: `Sheet ${1 + Math.max(...numbers, 0)}`, added: now(), paper, gap_mm: 3, corners: true, pages: 1, items: [], revision: 0,
    }
    await this.add(s, ids, 3, false)
    this.all.set(s.id, s)
    await this.save(s)
    return s
  }

  async update(s: Sheet, { name, paper, gap_mm, corners, pages, items }: SheetChange) {
    if (name !== undefined) s.name = cleanName(name)
    if (paper !== undefined) s.paper = paper
    if (gap_mm !== undefined) s.gap_mm = gap_mm
    if (corners !== undefined) s.corners = corners
    if (pages !== undefined) s.pages = pages
    if (items) s.items = items.slice(0, MOST).map(({ id, picture, page, x, y, size_in, angle }) => ({
      id, picture, page, x, y, angle: ((angle % 360) + 360) % 360, size_in: Math.min(Math.max(size_in, 0.5), im.MAX_IN),
    }))
    s.pages = Math.max(s.pages, ...s.items.map((i) => i.page))
    await this.save(s)
  }

  /** For a copied project. `ids`: which picture became which. */
  async copy(s: Sheet, project: string, ids: Map<string, string>) {
    const made: Sheet = { ...structuredClone(s), id: newId(), project }
    made.items = made.items.filter((i) => ids.has(i.picture)).map((i) => ({ ...i, picture: ids.get(i.picture)! }))
    this.all.set(made.id, made)
    await this.save(made)
  }

  async remove(s: Sheet) {
    this.all.delete(s.id)
    await this.studio.files.remove(`sheets/${s.id}.json`)
  }

  /** Puts new stickers in free places; nothing that is there already moves. */
  async add(s: Sheet, ids: string[], size: number, save = true) {
    const fresh = ids.filter((i) => this.picture(s, i))
    if (!fresh.length) throw new Refused('Choose at least one finished sticker.')
    if (s.items.length + fresh.length > MOST) throw new Refused(`A sheet holds up to ${MOST} stickers.`)
    const blank = () => emptyPage(s.paper, s.corners)
    const there = await this.stencils(this.live(s))
    const shape = await this.shapes(fresh.map((i) => [i, size]), s.gap_mm)
    const pages = Array.from({ length: s.pages }, blank)
    const m = margin(s.gap_mm)
    for (const [i, st] of there) {
      const solid = turnPlane(st.solid, i.angle)
      const at = (v: number, side: number) => Math.floor((v - side / FINE / 2) * GRID) - m - 1
      // its squares do not line up with the page's: one more square of room
      pages[i.page - 1]?.mark(grown(coarse(solid), m + 1), at(i.x, solid.w), at(i.y, solid.h))
    }
    const spots = pack(fresh.map((i) => shape(i, size)), pages, blank)
    fresh.forEach((picture, n) => {
      const [page, x, y, angle] = spots[n] ?? [0, im.PAPERS[s.paper][0] / 2, im.PAPERS[s.paper][1] / 2, 0]
      s.items.push({ id: newId().slice(0, 10), picture, page: page + 1, x: four(x), y: four(y), size_in: size, angle })
    })
    s.pages = Math.max(pages.length, 1)
    if (save) await this.save(s)
  }

  /** Lays everything out anew. keep: at their sizes. size: all this size. fit: as large as one page allows. */
  async arrange(s: Sheet, mode: 'keep' | 'size' | 'fit', size_in: number) {
    const items = this.live(s)
    if (!items.length) throw new Refused('There is nothing on this sheet yet.')
    const blank = () => emptyPage(s.paper, s.corners)
    const attempt = async (size: number | null, most = 99) => {
      const shape = await this.shapes(items.map((i) => [i.picture, size ?? i.size_in]), s.gap_mm)
      return { spots: pack(items.map((i) => shape(i.picture, size ?? i.size_in)), [], blank, most), size }
    }
    let done: Awaited<ReturnType<typeof attempt>> | null = null
    if (mode === 'fit') {
      let [low, high] = [0.75, Math.max(...im.PAPERS[s.paper])]
      for (let n = 0; n < 7; n++) {
        const size = Math.round((low + high) * 50) / 100
        const tried = await attempt(size, 1)
        if (tried.spots.includes(null)) high = size
        else [low, done] = [size, tried]
      }
      done ??= await attempt(1)
    } else done = await attempt(mode === 'size' ? size_in : null)
    const { spots, size } = done
    if (spots.includes(null)) {
      const names = new Set(items.filter((_, n) => !spots[n]).map((i) => this.picture(s, i.picture)?.saved.name).filter(Boolean))
      throw new Refused(`Too big for the page: ${[...names].sort().slice(0, 5).join(', ')}. Make it smaller first.`)
    }
    s.items = items.map((i, n) => {
      const [page, x, y, angle] = spots[n]!
      return { ...i, page: page + 1, x: four(x), y: four(y), angle, size_in: size ?? i.size_in }
    })
    s.pages = Math.max(...s.items.map((i) => i.page))
    await this.save(s)
  }

  // ---------- looking at it ----------

  brief(s: Sheet): SheetBrief {
    const items = this.live(s)
    // a new number for every change, also in the pictures or which of them are here: the page keeps a preview by it
    const there = items.map((i) => [i.picture, this.studio.pictures.get(i.picture)!.saved.revision])
    const revision = crc32(new TextEncoder().encode(JSON.stringify([s.revision, there])))
    return { id: s.id, project: s.project!, name: s.name, pages: s.pages, count: items.length, revision, pictures: [...new Set(items.map((i) => i.picture))].sort() }
  }

  /** With real sizes, and what would go wrong when printing and cutting. */
  async full(sheet: Sheet): Promise<Full> {
    const s = structuredClone(sheet)
    const placed = await this.stencils(this.live(s))
    const [W, H] = im.PAPERS[s.paper].map((v) => Math.round(v * FINE)) as Size
    const items: SheetItem[] = []
    const page_sizes: Full['page_sizes'] = []
    for (let page = 1; page <= s.pages; page++) {
      const here = placed.filter(([i]) => i.page === page)
      const taken = new Uint16Array(W * H)
      const touching = new Set<number>()
      const from = items.length
      let [X0, Y0, X1, Y1] = [Infinity, Infinity, -Infinity, -Infinity]
      here.forEach(([i, st], n) => {
        const mark = n + 1
        const solid = turnPlane(st.solid, i.angle)
        const [x, y] = [Math.round(i.x * FINE - solid.w / 2), Math.round(i.y * FINE - solid.h / 2)]
        const b = around(solid) ?? [0, 0, solid.w, solid.h]
        const box = [x + b[0], y + b[1], x + b[2], y + b[3]] as const
        ;[X0, Y0, X1, Y1] = [Math.min(X0, box[0]), Math.min(Y0, box[1]), Math.max(X1, box[2]), Math.max(Y1, box[3])]
        // half a millimetre apart still counts as touching: it would cut as one
        const near = growSquare(solid, 2)
        let corner = false
        const c = Math.round(CORNER * FINE) - 2
        for (let v = Math.max(-y, 0); v < Math.min(solid.h, H - y); v++)
          for (let u = Math.max(-x, 0), q = v * solid.w + u, o = (y + v) * W + x + u; u < Math.min(solid.w, W - x); u++, q++, o++) {
            if (near.d[q] && taken[o]) touching.add(mark).add(taken[o]!)
            if (solid.d[q]) corner ||= s.corners && (y + v < c || y + v >= H - c) && (x + u < c || x + u >= W - c)
          }
        for (let v = Math.max(-y, 0); v < Math.min(solid.h, H - y); v++) for (let u = Math.max(-x, 0); u < Math.min(solid.w, W - x); u++) if (solid.d[v * solid.w + u]) taken[(y + v) * W + x + u] = mark
        items.push({ ...i, w: four(st.size[0]), h: four(st.size[1]), touches: false, corner, outside: box[0] < -1 || box[1] < -1 || box[2] > W + 1 || box[3] > H + 1 })
      })
      for (const n of touching) items[from + n - 1]!.touches = true
      const inches = (a: number, b: number, most: number) => (here.length ? Math.round((Math.max(Math.min(b, most) - Math.max(a, 0), 0) / FINE) * 100) / 100 : 0)
      page_sizes.push({ width_in: inches(X0, X1, W), height_in: inches(Y0, Y1, H) })
    }
    return { ...this.brief(s), paper: s.paper, gap_mm: s.gap_mm, corners: s.corners, items, page_sizes }
  }

  draw(s: Sheet, page: number, dpi: number, whole = false, svg = false) {
    const items = this.live(s).filter((i) => i.page === page).map((i) => {
      const p = this.studio.get(i.picture)
      return { id: p.id, content: p.content(), settings: { ...p.settings }, size_in: i.size_in, x: i.x, y: i.y, angle: i.angle }
    })
    return this.studio.pool.run('page', s.paper, items, dpi, whole, svg)
  }
}
