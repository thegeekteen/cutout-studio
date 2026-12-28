import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { Core, type Made } from '../../app/utils/core/core'
import { bytes, MemoryFiles, Refused } from '../../app/utils/core/files'
import { direct, jobs, LIMITS } from '../../app/utils/core/jobs'
import { alphaOf, blank, type Pixels, type Size, where } from '../../app/utils/core/pixels'
import { decode, encode } from '../../app/utils/core/png'
import { resize } from '../../app/utils/core/resize'
import { distance2, parts } from '../../app/utils/core/shapes'
import { type Models, SIZES } from '../../app/utils/core/studio'
import { unzip } from '../../app/utils/core/zip'
import type { Change, Extra, Frame, Kind, Patch, PhotoSettings, Picture, Project, Settings, SheetItem } from '../../app/types'

// The rules of the app, with stand-ins for the two models and storage in memory.

const old = { ...SIZES }
beforeAll(() => void Object.assign(SIZES, { master: 800, enough: 700, editor: 800 }))
afterAll(() => void Object.assign(SIZES, old))

/** Enlarges plainly, and calls everything red the subject. */
class FakeModels implements Models {
  jobs: string[] = []
  fail = false
  gate: Promise<void> = Promise.resolve()
  open: () => void = () => {}
  shut() {
    this.gate = new Promise((r) => (this.open = r))
  }
  private async wait(stop: AbortSignal) {
    await this.gate
    if (stop.aborted) throw new Error('cancelled')
    if (this.fail) throw new Error('boom')
  }
  async enlarge(p: Pixels, to: Size, _: unknown, stop: AbortSignal) {
    this.jobs.push('enlarge')
    await this.wait(stop)
    return resize(p, to)
  }
  async mask(p: Pixels, stop: AbortSignal) {
    this.jobs.push('mask')
    await this.wait(stop)
    const s = resize(p, [1024, 1024])
    const out = new Float32Array(1024 * 1024)
    for (let i = 0; i < out.length; i++) out[i] = +(s.data[i * 4]! - s.data[i * 4 + 1]! > 80)
    return out
  }
}

type Colour = [number, number, number, number]
function draw(w: number, h: number, back: Colour, ...boxes: [Colour, number, number, number, number][]): Pixels {
  const p = blank(w, h)
  for (const [c, x0, y0, x1, y1] of [[back, 0, 0, w, h] as const, ...boxes]) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p.data.set(c, (y * w + x) * 4)
  return p
}
// a red block on white, with a tail the "model" misses
const figure = (w = 300, h = 400) => encode(draw(w, h, [255, 255, 255, 255], [[200, 20, 20, 255], 80, 80, 220, Math.min(320, h)], [[10, 10, 10, 255], 20, 200, 80, 206]))
const logo = (w: number, h: number, ...box: [number, number, number, number]) => encode(draw(w, h, [0, 0, 0, 0], [[0, 90, 200, 255], ...box]))

let files: MemoryFiles
let models: FakeModels
let core: Core
let here: string
const started: Core[] = []
const start = async (on = files) => {
  const c = new Core(on, direct(on), models)
  started.push(c)
  await c.start()
  return c
}
beforeEach(async () => {
  for (const c of started.splice(0)) c.close()
  files = new MemoryFiles()
  models = new FakeModels()
  core = await start()
  here = await project()
  return () => models.open()
})
const project = async (name = 'Party') => (await core.newProject(name)).id
const add = async (name: string, data?: Blob, kind: Kind = 'sticker', to = here, start?: Change) => {
  const r = await core.add(data ?? (await figure()), name, kind, to, start)
  if (r.rejected.length) throw new Error(r.rejected[0]!.reason)
  return r.pictures[0]!
}
const wait = (id: string, status = 'ready', c = core): Promise<Picture> =>
  vi.waitFor(async () => {
    const p = await c.one(id)
    expect(p.status).toBe(status)
    return p
  }, { timeout: 15000, interval: 10 })
const done = async (...a: Parameters<typeof add>) => wait((await add(...a)).id)
const three = async () => [(await done('a.png')).id, (await done('b.png', await figure(400, 300))).id, (await done('c.png')).id] as [string, string, string]
const opened = async (m: Made | Blob) => (await decode(await bytes(m instanceof Blob ? m : m.data)))!
const at = (p: Pixels, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
const long = (p: Pixels) => Math.max(p.width, p.height)
const near = (a: number, b: number, by: number) => expect(Math.abs(a - b), `${a} is not ${b}`).toBeLessThanOrEqual(by)
const dpiOf = async (m: Made) => {
  const d = await bytes(m.data)
  const i = new TextDecoder('latin1').decode(d.subarray(0, 100)).indexOf('pHYs')
  return new DataView(d.buffer).getUint32(i + 4) * 0.0254
}
/** From 0 to 1, one step for each of them. */
const rising = (steps: number[], all: number) => expect(steps).toEqual(Array.from({ length: all + 1 }, (_, i) => i / all))
const names = async (m: Made) => [...(await unzip(m.data)).keys()]

test('from picture to download', async () => {
  const p = await done('Mickey.png')
  expect([p.name, p.pieces, p.fits_page, p.error, p.missing.length]).toEqual(['Mickey', 1, true, null, 1])
  const m = await core.download(p.id)
  const i = await opened(m)
  expect(m.name).toBe('Mickey.png')
  near(await dpiOf(m), 300, 0.1)
  near(i.width, p.width_in! * 300, 3)
  near(i.height, p.height_in! * 300, 3)
  const q = await core.change(p.id, { settings: { size_in: 3 } })
  near(q.height_in!, 3, 0.01)
  expect(q.revision).toBeGreaterThan(p.revision)
  near(long(await opened(await core.download(p.id))), 900, 3)
  near(long(await opened(await core.view('preview', p.id))), 1000, 3)
})

test('files that cannot be used', async () => {
  const no = async (b: Blob) => (await core.add(b, 'x.png', 'sticker', here)).rejected[0]?.reason
  expect(await no(new Blob(['hello']))).toMatch(/Only JPG/)
  expect(await no(await encode(blank(20, 20)))).toMatch(/too small/)
  expect(await no((await figure()).slice(0, 300))).toMatch(/not a picture I can read/)
  const tight = new Core(files, direct(files), models, { ...LIMITS, file: 100, pixels: 1000 })
  await tight.start()
  expect((await tight.add(await figure(), 'x.png', 'sticker', here)).rejected[0]!.reason).toMatch(/60 MB/)
  expect(await files.list('pictures')).toEqual([])
})

test('the brush survives closing the page, and can be undone', async () => {
  const p = await done('a.png')
  const before = p.width_in! / p.height_in!
  const after = await core.paint(p.id, [{ mode: 'restore', smart: true, radius: 1, points: [], box: p.missing[0]! }])
  expect(after.width_in! / after.height_in!).toBeGreaterThan(before * 1.1)
  expect(after.strokes_count).toBe(1)
  const again = await start()
  expect((await again.one(p.id)).width_in).toBe(after.width_in)
  expect((await again.strokes(p.id)).strokes).toHaveLength(1)
  expect((await core.change(p.id, { nothing_missing: true })).missing).toEqual([])
  expect((await core.paint(p.id, [])).width_in).toBe(p.width_in)
})

test('one part can be left out, without the others', async () => {
  const two = draw(300, 400, [255, 255, 255, 255], [[200, 20, 20, 255], 80, 80, 220, 320], [[10, 10, 10, 255], 20, 200, 80, 206], [[10, 10, 10, 255], 220, 120, 280, 128])
  const p = await done('a.png', await encode(two))
  expect(p.missing).toHaveLength(2)
  const [first, second] = p.missing
  expect((await core.change(p.id, { not_missing: first! })).missing).toEqual([second])
  const again = await start()
  expect((await again.one(p.id)).missing).toEqual([second])
  expect((await again.change(p.id, { nothing_missing: true })).missing).toEqual([])
})

test('erasing everything is not a crash', async () => {
  const p = await done('a.png')
  const q = await core.paint(p.id, [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 5000, 5000] }])
  expect([q.width_in, q.pieces]).toEqual([null, 0])
  expect((await core.view('preview', p.id)).size).toBeGreaterThan(0)
  await expect(core.download(p.id)).rejects.toThrow(/nothing left/)
})

test('settings for several, and one zip', async () => {
  const ids: string[] = []
  for (const n of ['hero.png', 'hero.png', 'Ünï.png']) ids.push((await done(n)).id)
  await core.change(ids[1]!, { settings: { outline_mm: 2 } })
  let got = await core.changeSome(here, 'sticker', ids, { size_in: 2, color: '#ff0000' })
  expect(got.pictures.map((p) => (p.settings as Settings).outline_mm)).toEqual([5, 2, 5]) // its own thickness stays
  await expect(core.changeSome(here, 'sticker', ids, { color: 'red' })).rejects.toThrow(/not valid/)
  expect(got.defaults.sticker).toMatchObject({ size_in: 2, color: '#ff0000', outline_mm: 5 })
  got = await core.changeSome(here, 'sticker', ids.slice(2), { smooth: 0 })
  expect(got.pictures.map((p) => (p.settings as Settings).smooth)).toEqual([50, 50, 0])
  const steps: number[] = []
  const z = await core.downloadSome(here, 'sticker', false, null, (f) => steps.push(f))
  rising(steps, (await unzip(z.data)).size)
  expect((await names(z)).sort()).toEqual(['hero (2).png', 'hero.png', 'Ünï.png'])
  near(long(await opened(await (await unzip(z.data)).get('hero.png')!())), 600, 3)
  expect((await add('later.png')).settings).toMatchObject({ size_in: 2, smooth: 0 })
})

test('see-through and large pictures do not need the models', async () => {
  const p = await done('logo.png', await logo(750, 500, 100, 100, 600, 400))
  expect(models.jobs).toEqual([])
  expect([p.missing, p.pieces]).toEqual([[], 1])
  await core.change(p.id, { settings: { outline: false, size_in: 5 } })
  const i = await opened(await core.download(p.id))
  near(i.width, 1500, 8)
  near(i.height, 900, 8)
  expect(at(i, 750, 450)).toEqual([0, 90, 200, 255])
})

test('a failure is shown, and can be tried again', async () => {
  models.fail = true
  const p = await wait((await add('a.png')).id, 'failed')
  expect(p.error).toMatch(/boom/)
  await expect(core.view('preview', p.id)).rejects.toThrow(/not ready/)
  models.fail = false
  await core.retry(p.id)
  await wait(p.id)
  const real = jobs.cleanUp
  jobs.cleanUp = async () => { throw new Error('zero') }
  const q = await wait((await add('b.png')).id, 'failed')
  expect(q.error).toMatch(/zero/)
  jobs.cleanUp = real
  await core.retry(q.id)
  await wait(q.id)
})

test('once more from the start keeps settings and brush', async () => {
  const p = await done('a.png')
  await core.paint(p.id, [{ mode: 'restore', smart: true, radius: 1, points: [], box: p.missing[0]! }])
  await core.change(p.id, { settings: { size_in: 2 } })
  const was = await core.one(p.id)
  models.jobs.length = 0
  await core.again([p.id])
  const now = await wait(p.id)
  expect(models.jobs).toEqual(['enlarge', 'mask'])
  expect([now.width_in, now.strokes_count, now.settings]).toEqual([was.width_in, 1, was.settings])
  expect(now.revision).toBeGreaterThan(was.revision)
})

test('doing a finished picture again does not make it a new one', async () => {
  // the page offers to cancel new pictures, and cancelling removes them
  const [ready, look] = [(await done('a.png')).id, (await photo('cat.png', { quality: 4 })).id]
  models.shut()
  const never = (await add('b.png')).id
  expect((await core.one(never)).fresh).toBe(true)
  await core.again([ready, look])
  for (const id of [ready, look]) expect(await core.one(id)).toMatchObject({ status: 'queued', fresh: false })
  const copies = (await core.list((await core.duplicate(here)).id)).pictures
  expect(copies.map((p) => [p.name, p.fresh]).sort()).toEqual([['a', false], ['b', true], ['cat', false]])
  models.open()
  for (const id of [ready, look, never]) expect((await wait(id)).fresh).toBe(false)
})

test('names', async () => {
  const [a] = [await add('a.png'), await add('b.png')]
  expect((await core.change(a.id, { name: 'b' })).name).toBe('b (2)')
  expect((await core.change(a.id, { name: '../x' })).name).not.toContain('/')
  for (const bad of [{ outline_mm: 99 }, { color: 'red' }, { nope: 1 }]) await expect(core.change(a.id, { settings: bad as never })).rejects.toThrow(Refused)
})

test('removing many, and cancelling', async () => {
  models.shut()
  const ids: string[] = []
  for (let i = 0; i < 5; i++) ids.push((await add(`${i}.png`)).id)
  await wait(ids[0]!, 'processing')
  await core.remove([...ids.slice(0, 3), 'unknown'])
  expect((await core.list(here)).pictures.map((p) => p.id)).toEqual(ids.slice(3))
  models.open()
  await wait(ids[3]!), await wait(ids[4]!)
  await vi.waitFor(async () => expect((await files.list('pictures')).sort()).toEqual(ids.slice(3).sort())) // nothing stays behind
})

test('the next picture starts while one is being finished', async () => {
  const real = jobs.cleanUp
  let go = () => {}
  const held = new Promise<void>((r) => (go = r))
  jobs.cleanUp = async (...a) => (await held, real(...a))
  const [a, b] = [await add('a.png'), await add('b.png')]
  await vi.waitFor(() => expect(models.jobs).toEqual(['enlarge', 'mask', 'enlarge', 'mask']))
  expect((await core.one(a.id)).status).toBe('processing')
  go()
  await wait(a.id), await wait(b.id)
  jobs.cleanUp = real
})

// ---------- sheets ----------

const solid = (p: Pixels) => where(alphaOf(p), (v) => v > 127)
async function pagesOf(id: string) {
  const all = await unzip((await core.downloadSheet(id, true)).data)
  const of = (end: string) => [...all.keys()].filter((n) => n.endsWith(end)).sort().map((n) => all.get(n)!())
  return { pngs: await Promise.all((await Promise.all(of('.png'))).map(opened)), svgs: await Promise.all((await Promise.all(of('.svg'))).map((b) => b.text())) }
}

test.each([[3, 'size', 2.5], [0, 'size', 4], [5, 'fit', 3]] as const)('arranged stickers never overlap: gap %d, %s %d', async (gap, mode, size) => {
  const ids = await three()
  let s = await core.newSheet(here, [...ids, ...ids, ...ids, ...ids], 'letter')
  await core.changeSheet(s.id, { gap_mm: gap })
  s = await core.arrange(s.id, mode, size)
  expect(s.items).toHaveLength(12)
  expect(s.items.filter((i) => i.touches || i.corner || i.outside)).toEqual([])
  if (mode === 'fit') {
    expect(s.pages).toBe(1)
    expect(s.items[0]!.size_in).toBeGreaterThan(1.5)
  }
  const { pngs, svgs } = await pagesOf(s.id)
  expect([pngs.length, svgs.length]).toEqual([s.pages, s.pages])
  pngs.forEach((p, n) => {
    expect(p.width).toBeLessThanOrEqual(2232)
    expect(p.height).toBeLessThanOrEqual(2982)
    near(p.width, s.page_sizes[n]!.width_in * 300, 8)
    near(p.height, s.page_sizes[n]!.height_in * 300, 8)
    const all = parts(solid(p), true)
    expect(all.count).toBe(s.items.filter((i) => i.page === n + 1).length)
    expect(svgs[n]!.split('M').length - 1).toBe(all.count)
    for (let k = 1; k <= all.count; k++) {
      // the gap around it is really there
      const away = distance2({ w: p.width, h: p.height, d: Uint8Array.from(all.label, (l) => +(l !== k)) })
      let least = Infinity
      for (let i = 0; i < away.length; i++) if (all.label[i] && all.label[i] !== k) least = Math.min(least, away[i]!)
      expect(Math.sqrt(least)).toBeGreaterThanOrEqual((gap / 25.4) * 300 - 2)
    }
  })
}, 60000)

test('a sheet is kept with every change', async () => {
  const s = await core.newSheet(here, await three(), 'letter')
  Object.assign(s.items[0]!, { x: 3.5, y: 8, angle: 33.5, size_in: 2 })
  const got = await core.changeSheet(s.id, { name: 'Party', items: s.items, pages: 2 })
  const again = await start()
  const back = await again.sheet(s.id)
  expect([back.name, back.pages, back.items]).toEqual(['Party', 2, got.items])
  expect((await again.listSheets(here)).map((q) => q.name)).toEqual(['Party'])
  expect((await core.view('sheet', s.id)).size).toBeGreaterThan(0)
  await core.removeSheet(s.id)
  expect(await core.listSheets(here)).toEqual([])
  expect(await files.list('sheets')).toEqual([])
})

test('a moved sticker prints where it was put', async () => {
  const p = await done('a.png')
  let s = await core.newSheet(here, [p.id], 'letter')
  const i = await opened(await core.view('sticker', p.id, 3)) // what the editor shows
  near(i.width / i.height, s.items[0]!.w / s.items[0]!.h, 0.01)
  const one = { ...s.items[0]!, x: 4, y: 5, angle: 0 }
  s = await core.changeSheet(s.id, { items: [one, { ...one, id: 'second', x: 2, y: 2, angle: 90 }] })
  const all = parts(solid(await opened(await core.downloadSheet(s.id, false))), true)
  expect(all.count).toBe(2)
  const middle = (k: number) => [(all.box[k * 4]! + all.box[k * 4 + 2]!) / 2, (all.box[k * 4 + 1]! + all.box[k * 4 + 3]!) / 2] as const
  const [a, b] = [middle(1), middle(2)].sort((x, y) => x[0] - y[0]) as [readonly [number, number], readonly [number, number]]
  near(b[0] - a[0], 600, 4)
  near(b[1] - a[1], 900, 4)
})

test('problems on a sheet are reported', async () => {
  const s = await core.newSheet(here, await three(), 'letter')
  const [a, b, c] = s.items as [SheetItem, SheetItem, SheetItem]
  Object.assign(a, { x: 3.5, y: 3, angle: 0 }), Object.assign(b, { x: 4, y: 3.5, angle: 0 }), Object.assign(c, { x: 7, y: 9.5, angle: 0 })
  const now = (await core.changeSheet(s.id, { items: [a, b, c] })).items
  expect(now.map((i) => [i.touches, i.outside, i.corner])).toEqual([[true, false, false], [true, false, false], [false, true, true]])
  await expect(core.arrange(s.id, 'size', 20)).rejects.toThrow(/Too big/)
})

test('adding moves nothing, and removed pictures leave the sheet', async () => {
  const ids = await three()
  const s = await core.newSheet(here, ids.slice(0, 2), 'letter')
  const turned = [{ ...s.items[0]!, angle: 20, x: 3.5, y: 2.5 }, { ...s.items[1]!, x: 3.5, y: 7 }]
  await core.changeSheet(s.id, { items: turned })
  const got = await core.addToSheet(s.id, Array(5).fill(ids[2]), 2)
  const place = (i: SheetItem) => [i.id, i.x, i.y, i.angle, i.page]
  expect(got.items.slice(0, 2).map(place)).toEqual(turned.map(place))
  expect(got.items).toHaveLength(7)
  expect(got.items.some((i) => i.touches)).toBe(false)
  await core.remove([ids[2]])
  expect((await core.sheet(s.id)).items).toHaveLength(2)
  await core.remove(ids)
  await expect(core.downloadSheet(s.id, false)).rejects.toThrow(/nothing on this sheet/)
  expect((await core.view('sheet', s.id)).size).toBeGreaterThan(0)
})

test('cut lines and chosen downloads', async () => {
  const [a, b] = [await done('a.png'), await done('b.png')]
  const line = await core.cutLine(a.id)
  expect([line.name, line.data.type]).toEqual(['a.svg', 'image/svg+xml'])
  expect((await names(await core.downloadSome(here, 'sticker', true, [b.id]))).sort()).toEqual(['b.png', 'b.svg'])
})

// ---------- photos ----------

const photo = async (name = 'cat.png', settings?: Partial<PhotoSettings>, data?: Blob) => {
  const p = await add(name, data, 'photo')
  if (settings) await core.changeSome(here, 'photo', [p.id], settings)
  return wait(p.id)
}
const sized = async (m: Made) => { const p = await opened(m); return [p.width, p.height] }

test('a new photo stays as it came, whatever was chosen before', async () => {
  core.allow(false) // the models are still on their way
  models.shut()
  await add('sticker.png')
  const p = await add('cat.png', undefined, 'photo')
  expect(p).toMatchObject({ status: 'ready', fresh: false, output: [300, 400], settings: { quality: 1, background: 'keep' } })
  expect([(await core.download(p.id)).name, models.jobs]).toEqual(['cat.jpg', []])
  await core.changeSome(here, 'photo', [p.id], { quality: 4, background: 'color', color: '#00ff00' })
  expect(await core.one(p.id)).toMatchObject({ status: 'queued', fresh: false }) // "Cancel" would remove a fresh one
  const next = { status: 'ready', settings: { quality: 1, background: 'keep', color: '#00ff00' } }
  expect(await add('b.png', undefined, 'photo')).toMatchObject(next)
  expect(await add('c.png', undefined, 'photo', await project('Next'))).toMatchObject(next)
  // changed back before its turn
  expect(await core.change(p.id, { settings: { quality: 1, background: 'keep' } })).toMatchObject({ status: 'ready' })
  // an older version kept the quality and the background as well
  const q = JSON.parse(await files.all.get(`projects/${here}.json`)!.text())
  Object.assign(q.defaults.photo, { quality: 4, background: 'remove' })
  await files.write(`projects/${here}.json`, JSON.stringify(q))
  await files.write('defaults_photo.json', JSON.stringify(q.defaults.photo))
  const again = await start()
  for (const id of [here, (await again.newProject('Later')).id]) expect((await again.list(id)).defaults.photo).toMatchObject(next.settings)
})

test('settings chosen before the first picture', async () => {
  let got = await core.changeSome(here, 'sticker', [], { size_in: 2, outline: false })
  expect(got).toMatchObject({ pictures: [], defaults: { sticker: { size_in: 2, outline: false } } })
  const a = await add('a.png')
  expect(a.settings).toMatchObject({ size_in: 2, outline: false })
  got = await core.changeSome(here, 'sticker', [], { size_in: 3 })
  expect(got.pictures[0]!.settings).toMatchObject({ size_in: 2 }) // what is there stays
  expect((await add('b.png')).settings).toMatchObject({ size_in: 3 })
  // for photos the page sends them along, and they are not kept
  const large = await add('a.png', undefined, 'photo', here, { quality: 2 })
  expect(large).toMatchObject({ status: 'queued', fresh: true, settings: { quality: 2 } })
  expect(await wait(large.id)).toMatchObject({ output: [600, 800] })
  expect(await add('b.png', undefined, 'photo')).toMatchObject({ status: 'ready', settings: { quality: 1, background: 'keep' } })
  expect((await core.list(here)).defaults.photo).toMatchObject({ quality: 1, background: 'keep' })
  await expect(add('c.png', undefined, 'photo', here, { quality: 3 as 2 })).rejects.toThrow(/not valid/)
})

test('going back to the original stops the models', async () => {
  models.shut()
  const { id } = await add('cat.png', undefined, 'photo')
  const set = (quality: 1 | 4) => core.change(id, { settings: { quality } })
  await set(4)
  await wait(id, 'processing')
  await vi.waitFor(() => expect(models.jobs).toEqual(['enlarge']))
  await set(1)
  models.open()
  expect(await wait(id)).toMatchObject({ error: null, output: [300, 400] })
  expect(await files.read(`pictures/${id}/large.png`)).toBeNull()
  // and asked for again before it has stopped, it is done after all
  models.shut()
  await set(4)
  await vi.waitFor(() => expect(models.jobs).toHaveLength(2))
  await set(1)
  await set(4)
  models.open()
  expect(await wait(id)).toMatchObject({ error: null, output: [1200, 1600] })
  expect(models.jobs).toHaveLength(3)
})

test('a photo is only improved', async () => {
  const p = await photo('cat.png', { quality: 4 })
  expect(models.jobs).toEqual(['enlarge'])
  expect(p).toMatchObject({ kind: 'photo', input: [300, 400], output: [1200, 1600], see_through: false, editor_width: null })
  const m = await core.download(p.id)
  expect([m.name, await sized(m)]).toEqual(['cat.jpg', [1200, 1600]])
  const v = await opened(await core.view('look', p.id, 400))
  expect([v.width, v.height]).toEqual([300, 400])
  for (const [what, size] of [['preview'], ['sticker', 3], ['base']] as [string, number?][]) await expect(core.view(what, p.id, size)).rejects.toThrow(Refused)
  await expect(core.cutLine(p.id)).rejects.toThrow(/only for a sticker/)
  await expect(core.newSheet(here, [p.id], 'letter')).rejects.toThrow(/finished sticker/)
  // half the size needs no model, and neither does going back to the original
  for (const [quality, size] of [[2, [600, 800]], [1, [300, 400]]] as const) {
    expect((await core.change(p.id, { settings: { quality } })).status).toBe('ready')
    expect(await sized(await core.download(p.id))).toEqual(size)
  }
  expect(models.jobs).toEqual(['enlarge'])
})

test('the background of a photo is done only when asked', async () => {
  let p = await photo('cat.png', { quality: 1 })
  expect(models.jobs).toEqual([])
  expect((await core.change(p.id, { settings: { background: 'remove' } })).status).not.toBe('ready')
  p = await wait(p.id)
  expect(models.jobs).toEqual(['mask'])
  expect([p.kind === 'photo' && p.see_through, p.fresh, Math.max(p.editor_width!, p.editor_height!)]).toEqual([true, false, 800])
  let m = await core.download(p.id)
  let i = await opened(m)
  expect([m.name, i.width, i.height, at(i, 5, 5)[3]]).toEqual(['cat.png', 300, 400, 0])
  at(i, 150, 200).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
  // a colour is only paint; more quality later keeps the brush work
  await core.paint(p.id, [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 5000, 400] }])
  await core.change(p.id, { settings: { background: 'color', color: '#0000ff', quality: 2 } })
  await wait(p.id)
  expect(models.jobs).toEqual(['mask', 'enlarge'])
  m = await core.download(p.id)
  i = await opened(m)
  expect([m.name, i.width, i.height]).toEqual(['cat.jpg', 600, 800])
  at(i, 300, 200).forEach((v, c) => near(v, [0, 0, 255, 255][c]!, 6))
  at(i, 300, 600).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
})

test('an improved logo stays see-through', async () => {
  const p = await photo('logo.png', { quality: 4 }, await logo(200, 100, 40, 20, 160, 80))
  expect(models.jobs).toEqual(['enlarge'])
  const i = await opened(await core.download(p.id))
  expect([i.width, i.height, at(i, 3, 3)[3]]).toEqual([800, 400, 0])
  at(i, 400, 200).forEach((v, c) => near(v, [0, 90, 200, 255][c]!, 3))
})

test('a very large photo stays within the limits', async () => {
  const was = { ...SIZES }
  SIZES.photoMost = 700 * 700
  expect(await photo('a.png', { quality: 4 })).toMatchObject({ output: [606, 808] }) // as far as the limit goes, not four times
  SIZES.photoLarge = 100 * 100
  models.jobs.length = 0
  expect(await photo('b.png', { quality: 4 })).toMatchObject({ output: [300, 400] })
  expect(models.jobs).toEqual([])
  Object.assign(SIZES, was)
})

test('a sticker made of a photo', async () => {
  const p = await photo('cat.png', { background: 'remove', quality: 4 })
  await core.paint(p.id, [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 5000, 400] }])
  models.jobs.length = 0
  let s = await core.makeSticker(p.id)
  expect([s.kind, s.name]).toEqual(['sticker', 'cat'])
  s = await wait(s.id)
  expect([models.jobs, s.strokes_count]).toEqual([['mask'], 1]) // not enlarged again
  expect(s.width_in! / s.height_in!).toBeGreaterThan(0.8) // the erased half is gone here too
  await expect(core.makeSticker(s.id)).rejects.toThrow(/already/)
  await core.remove([p.id])
  expect((await core.download(s.id)).data.size).toBeGreaterThan(0)
})

test('a crop is done last, and needs no model', async () => {
  const p = await photo('cat.png', { background: 'color', color: '#0000ff', quality: 4 }) // the red block is at 80 to 220 across, 80 to 320 down
  models.jobs.length = 0
  const frame: Frame = { flip: false, turn: 1, tilt: 0, box: [0.2, 0, 0.8, 1] } // 80 to 320 of the old height
  const q = await core.change(p.id, { frame })
  expect(q).toMatchObject({ status: 'ready', frame, whole: [1200, 1600], output: [960, 1200] })
  const i = await opened(await core.download(p.id))
  expect([i.width, i.height]).toEqual([960, 1200])
  at(i, 480, 600).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
  at(i, 480, 100).forEach((v, c) => near(v, [0, 0, 255, 255][c]!, 6))
  expect(await sized({ name: '', data: await core.view('look', p.id, 400) })).toEqual([320, 400])
  expect(await sized({ name: '', data: await core.view('whole', p.id, 400) })).toEqual([300, 400])
  // it stays when the settings change and after reopening, and belongs to this photo only
  await core.changeSome(here, 'photo', [p.id], { quality: 1 })
  expect(await (await start()).one(p.id)).toMatchObject({ frame, output: [240, 300] })
  expect(await photo('b.png')).toMatchObject({ frame: null })
  expect(await core.change(p.id, { frame: null })).toMatchObject({ frame: null, output: [300, 400] })
  expect(models.jobs).toEqual([])
  await expect(core.change(p.id, { frame: { ...frame, box: [0.5, 0, 0.2, 1] } })).rejects.toThrow(/not valid/)
  await expect(core.change((await done('c.png')).id, { frame })).rejects.toThrow(/only for a photo/)
})

test('a sticker made of a cropped photo has only that part, with its brush work', async () => {
  const p = await photo('cat.png', { background: 'remove', quality: 1 })
  // the editor is twice the size of the photo here: the upper half of the red block goes
  await core.paint(p.id, [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 600, 400] }])
  await core.change(p.id, { frame: { flip: false, turn: 2, tilt: 0, box: [0, 0, 0.5, 1] } }) // the right half, upside down
  const s = await wait((await core.makeSticker(p.id)).id)
  expect(s).toMatchObject({ kind: 'sticker', name: 'cat', input: [150, 400], strokes_count: 1, touched: false })
  await core.change(s.id, { settings: { outline: false, size_in: 3 } })
  const i = await opened(await core.download(s.id))
  near(i.width / i.height, 70 / 120, 0.02) // 150 to 220 across, 200 to 320 down
})

test('light changes the photo, not the colour behind it, and not the next photo', async () => {
  const p = await photo('cat.png', { background: 'color', color: '#808080', quality: 1 })
  models.jobs.length = 0
  await core.changeSome(here, 'photo', [p.id], { look: 'mono', light: 40 })
  const i = await opened(await core.download(p.id))
  expect(at(i, 5, 5)).toEqual([128, 128, 128, 255])
  const [r, g, b] = at(i, 150, 200)
  expect(new Set([r, g, b]).size).toBe(1)
  at(await opened(await core.view('bare', p.id, 400)), 150, 200).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
  // a sticker looks like the photo it is made of
  const s = await core.makeSticker(p.id)
  expect(new Set(at(await opened(await core.view('before', s.id)), 150, 200).slice(0, 3)).size).toBe(1)
  await expect(core.change(p.id, { settings: { look: 'x' as never } })).rejects.toThrow(/not valid/)
  const [auto] = await core.autoLight([p.id])
  expect(auto).toMatchObject({ status: 'ready', settings: { look: 'mono' } })
  expect(await photo('b.png')).toMatchObject({ settings: { look: 'none', light: 0, color: '#808080' } })
})

test('another background: blurred, or a picture', async () => {
  const p = await photo('cat.png', { background: 'blur', quality: 1, blur: 60 })
  let i = await opened(await core.download(p.id))
  at(i, 150, 200).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
  at(i, 76, 260).forEach((v) => near(v, 255, 3)) // next to the red block, and no red in it
  // a picture has to be there first
  expect(await core.change(p.id, { settings: { background: 'picture' } })).toMatchObject({ back: false, settings: { background: 'blur' } })
  await expect(core.setBack([p.id], new Blob(['hello']))).rejects.toThrow(/Only JPG/)
  const green = await encode(draw(400, 100, [250, 0, 0, 255], [[0, 200, 0, 255], 100, 0, 300, 100])) // red at both ends: those do not fit
  const q = await photo('b.png', { background: 'keep' })
  expect(await core.setBack([p.id, q.id], green)).toMatchObject([{ back: true, see_through: false }, { back: true }])
  for (const id of [p.id, q.id]) {
    await wait(id)
    i = await opened(await core.download(id))
    at(i, 5, 200).forEach((v, c) => near(v, [0, 200, 0, 255][c]!, 6))
    at(i, 150, 200).forEach((v, c) => near(v, [200, 20, 20, 255][c]!, 6))
  }
  // it stays when the photo is made again, goes along in a copy, and the next photo starts without
  await core.touch(p.id, [{ box: [0, 0, 4, 4], d: new Uint8Array(16).fill(1), data: new Uint8Array(64) }])
  expect((await wait(p.id)).status).toBe('ready')
  await core.download(p.id)
  const copy = (await core.list((await core.duplicate(here)).id)).pictures[1]!
  expect(await sized(await core.download(copy.id))).toEqual([300, 400])
  await core.changeSome(here, 'photo', [p.id], { background: 'picture' })
  expect((await core.list(here)).defaults.photo.background).toBe('keep')
  const s = await core.makeSticker(p.id)
  expect((await files.list(`pictures/${s.id}`)).filter((n) => n.startsWith('back'))).toEqual([])
})

test('a border, round corners, and how it is downloaded', async () => {
  const p = await photo('cat.png', { quality: 1 })
  expect(await core.change(p.id, { settings: { border: 10, border_color: '#0000ff' } })).toMatchObject({ output: [360, 460], edge: 30, ends: 'jpg', see_through: false })
  let m = await core.download(p.id)
  let i = await opened(m)
  expect([m.name, i.width, i.height, at(i, 0, 0), at(i, 29, 200), at(i, 30, 100)]).toEqual(['cat.jpg', 360, 460, [0, 0, 255, 255], [0, 0, 255, 255], [255, 255, 255, 255]])
  expect(await core.change(p.id, { settings: { round: 50 } })).toMatchObject({ ends: 'png', see_through: true })
  i = await opened(await core.download(p.id))
  expect([at(i, 0, 0)[3], at(i, 180, 2), at(i, 40, 40).slice(0, 3)]).toEqual([0, [0, 0, 255, 255], [0, 0, 255]])
  // chosen as JPG it cannot be see-through; the size is exactly what was asked for
  await core.change(p.id, { settings: { format: 'jpg', size_px: 200 }, frame: { flip: false, turn: 0, tilt: 5, box: [0.2, 0.2, 0.8, 0.7] } })
  m = await core.download(p.id)
  i = await opened(m)
  expect([m.name, Math.max(i.width, i.height), at(i, 0, 0)]).toEqual(['cat.jpg', 200, [255, 255, 255, 255]])
  expect(await core.one(p.id)).toMatchObject({ output: [i.width, i.height] })
  await core.changeSome(here, 'photo', [p.id], { border: 5, size_px: 100 })
  expect((await core.list(here)).defaults.photo).toMatchObject({ border: 0, size_px: 100 })
  await expect(core.change(p.id, { settings: { size_px: 3.5 } })).rejects.toThrow(/not valid/)
})

test('text and drawings: kept, checked, and what is hidden stays hidden', async () => {
  const p = await photo('cat.png', { quality: 2 })
  models.jobs.length = 0
  const extras: Extra[] = [
    { kind: 'hide', points: [[70, 70], [110, 330]], width: 1, color: '#000000' }, // over the left edge of the red block
    { kind: 'text', text: 'Hello', at: [150, 40], size: 30, angle: 0, color: '#ffffff', font: 'plain', style: 'outline' },
    { kind: 'pen', points: [[10, 10], [20, 30]], width: 4, color: '#ff0000' },
  ]
  expect(await core.setExtras(p.id, extras)).toMatchObject({ extras_count: 3, status: 'ready' })
  expect(await (await start()).extras(p.id)).toEqual(extras)
  const mixed = (c: number[]) => expect(c[1]! > 30 && c[1]! < 245, `${c}`).toBe(true) // neither red nor white
  mixed(at(await opened(await core.download(p.id)), 164, 400))
  expect(at(await opened(await core.view('clean', p.id, 800)), 164, 400)[1]).toBeLessThan(25)
  // it stays with the photo when that is cropped and turned, and goes along to a sticker
  await core.change(p.id, { frame: { flip: true, turn: 0, tilt: 0, box: [0.2, 0, 1, 1] } })
  mixed(at(await opened(await core.download(p.id)), 600 - 120 - 164, 400))
  expect(models.jobs).toEqual([])
  const s = await core.makeSticker(p.id)
  mixed(at(await opened(await core.view('before', s.id)), 300 - 60 - 82, 200))
  await expect(core.setExtras(p.id, [{ ...extras[1]!, at: [NaN, 0] } as Extra])).rejects.toThrow(/not valid/)
  expect(await core.setExtras(p.id, [{ ...extras[1]!, text: ' ' } as Extra])).toMatchObject({ extras_count: 0 })
})

test('settings of a photo changed while it is worked on', async () => {
  models.shut()
  const { id } = await add('a.png', undefined, 'photo')
  await core.change(id, { settings: { quality: 4 } })
  await wait(id, 'processing')
  await core.change(id, { settings: { background: 'remove' } })
  models.open()
  const p = await wait(id)
  expect([models.jobs, !!p.editor_width]).toEqual([['enlarge', 'mask'], true])
})

test('photos and stickers keep apart', async () => {
  const [a, b] = [await done('a.png'), await photo('a.png', { quality: 2 })]
  expect([a.name, b.name]).toEqual(['a', 'a'])
  await core.changeSome(here, 'photo', [a.id, b.id], { color: '#00ff00' })
  expect((await core.list(here)).pictures.map((p) => p.settings.color)).toEqual(['#ffffff', '#00ff00'])
  expect(await names(await core.downloadSome(here, 'sticker', false, null))).toEqual(['a.png'])
  expect(await names(await core.downloadSome(here, 'photo', false, null))).toEqual(['a.jpg'])
  await expect(core.change(b.id, { settings: { outline: true } })).rejects.toThrow(/not valid/)
  const got = await (await start()).list(here)
  expect(got.pictures.map((p) => p.kind)).toEqual(['sticker', 'photo'])
  expect(got.defaults.photo).toMatchObject({ quality: 1, background: 'keep', color: '#00ff00' })
})

// ---------- projects ----------

const texts = async (test: (path: string) => boolean) => Object.fromEntries(await Promise.all([...files.all].filter(([p]) => test(p)).map(async ([p, b]) => [p, await b.text()] as const)))

test('everything from before there were projects goes into one', async () => {
  const ids = await three()
  const s = await core.newSheet(here, ids, 'letter')
  for (const [p, b] of [...files.all]) {
    if (/^projects/.test(p)) files.all.delete(p)
    if (!/picture\.json$|^sheets/.test(p)) continue
    const { project: _, ...rest } = JSON.parse(await b.text())
    await files.write(p, JSON.stringify(rest))
  }
  const before = await texts((p) => /\.png$/.test(p))
  for (let round = 0; round < 2; round++) {
    models.jobs.length = 0
    const c = await start()
    const [q, ...more] = await c.listProjects()
    expect(more).toEqual([])
    expect(q).toMatchObject({ name: 'My first project', stickers: 3, sheets: 1, ready: 3, busy: 0 })
    expect((await c.list(q!.id)).pictures.map((p) => p.id)).toEqual(ids)
    expect((await c.sheet(s.id)).items).toEqual(s.items)
    expect(models.jobs).toEqual([])
  }
  expect(await texts((p) => /\.png$/.test(p))).toEqual(before)
})

test('a damaged project file hides nothing', async () => {
  const ids = await three()
  const other = await project('Other')
  await core.newSheet(here, ids, 'letter')
  await files.write(`projects/${here}.json`, '{oops')
  for (let round = 0; round < 2; round++) {
    const got = Object.fromEntries((await (await start()).listProjects()).map((q) => [q.name, q]))
    expect(Object.keys(got).sort()).toEqual(['Found pictures', 'Other'])
    expect(got.Other!.id).toBe(other)
    expect(got['Found pictures']).toMatchObject({ stickers: 3, sheets: 1 })
  }
})

test('projects keep apart', async () => {
  const two = await project('Dogs')
  expect((await core.renameProject(two, 'party')).name).toBe('party (2)')
  const [a, b] = [await done('a.png'), await done('a.png', undefined, 'sticker', two)]
  const both = [a.id, b.id]
  await core.changeSome(two, 'sticker', both, { outline_mm: 2 })
  const thick = (p: Picture) => (p.settings as Settings).outline_mm
  expect([thick(await core.one(a.id)), thick(await core.one(b.id))]).toEqual([5, 2])
  expect([thick(await add('n.png')), thick(await add('n.png', undefined, 'sticker', two))]).toEqual([5, 2])
  expect((await core.list(await project('Third'))).defaults.sticker.outline_mm).toBe(2) // as used last anywhere
  const s = [await core.newSheet(here, both, 'letter'), await core.newSheet(two, both, 'letter')]
  expect(s.map((x) => [x.name, x.pictures])).toEqual([['Sheet 1', [a.id]], ['Sheet 1', [b.id]]])
  expect((await core.listSheets(two)).map((x) => x.id)).toEqual([s[1]!.id])
  expect(await names(await core.downloadSome(two, 'sticker', false, both))).toEqual(['a.png'])
  expect((await core.listProjects())[0]!.id).toBe(two) // worked on last
  const again = await start()
  expect([(await again.list(here)).pictures.length, (await again.list(two)).pictures.length]).toEqual([2, 2])
  await expect(core.list('nope')).rejects.toThrow(/gone/)
})

test('deleting a project while the queue runs', async () => {
  await core.newSheet(here, await three(), 'letter')
  const other = await project('Other')
  models.shut()
  const first = await add('0.png')
  await add('1.png')
  const kept = await add('k.png', undefined, 'sticker', other)
  await wait(first.id, 'processing')
  await core.removeProject(here)
  expect((await core.listProjects()).map((q) => q.id)).toEqual([other])
  models.open()
  await wait(kept.id)
  await vi.waitFor(async () => expect([await files.list('pictures'), await files.list('sheets'), await files.list('projects')]).toEqual([[kept.id], [], [`${other}.json`]]))
  await expect(add('a.png')).rejects.toThrow(/gone/)
})

test('moving', async () => {
  const ids = await three()
  const two = await project('Dogs')
  await done('a.png', undefined, 'sticker', two)
  const s = await core.newSheet(here, ids, 'letter')
  const was = (await core.listSheets(here))[0]!.revision
  expect((await core.move([ids[0], 'unknown'], two)).stickers).toBe(2)
  expect((await core.list(two)).pictures.map((p) => p.name)).toEqual(['a (2)', 'a']) // in the order they were added
  const now = (await core.listSheets(here))[0]!
  expect(now.pictures).toEqual(ids.slice(1).sort())
  expect(now.revision).not.toBe(was)
  await core.move([ids[0]], here) // by mistake: back to its place
  expect((await core.sheet(s.id)).items).toEqual(s.items)
  await expect(core.move(ids, 'nope')).rejects.toThrow(/gone/)
  models.shut()
  const busy = await add('z.png')
  await wait(busy.id, 'processing')
  expect((await core.move([busy.id], two)).busy).toBeGreaterThan(0)
  models.open()
  expect((await wait(busy.id)).project).toBe(two)
})

const same = (ps: Picture[]) => ps.map(({ id: _, project: __, ...rest }) => rest)

test('a duplicate is a real copy', async () => {
  const ids = await three()
  await photo('cat.png', { background: 'remove' })
  await core.paint(ids[0], [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 5000, 300] }])
  const s = await core.newSheet(here, ids, 'letter')
  models.jobs.length = 0
  const copy = await core.duplicate(here)
  expect(copy).toMatchObject({ name: 'Party copy', stickers: 3, photos: 1, sheets: 1, busy: 0 })
  expect(models.jobs).toEqual([])
  const [old, made] = [(await core.list(here)).pictures, (await core.list(copy.id)).pictures]
  expect(same(made)).toEqual(same(old))
  expect(made.some((p) => old.some((q) => q.id === p.id))).toBe(false)
  const items = (await core.sheet((await core.listSheets(copy.id))[0]!.id)).items
  expect(items.map((i) => [i.x, i.y])).toEqual(s.items.map((i) => [i.x, i.y]))
  const file = async (id: string) => (await bytes((await core.download(id)).data)).join()
  const was = await file(ids[0])
  expect(await file(made[0]!.id)).toBe(was)
  await core.paint(made[0]!.id, [])
  expect(await file(made[0]!.id)).not.toBe(was)
  expect(await file(ids[0])).toBe(was)
  await core.removeProject(here)
  expect((await core.download(made[1]!.id)).data.size).toBeGreaterThan(0)
  expect(same((await (await start()).list(copy.id)).pictures).slice(1)).toEqual(same(made).slice(1))
}, 60000)

test('a duplicate with unfinished pictures', async () => {
  models.shut()
  const first = await add('a.png')
  await add('b.png')
  await wait(first.id, 'processing')
  const copy = await core.duplicate(here)
  expect(copy.busy).toBe(2)
  models.open()
  for (const p of (await core.list(copy.id)).pictures) expect((await wait(p.id)).width_in).toBeTruthy()
})

test('no room for a duplicate: nothing is left of it', async () => {
  const ids = await three()
  const real = files.write.bind(files)
  let n = 0
  files.write = async (path, data) => {
    if (++n > 15) throw new Refused('There is no room left')
    return real(path, data)
  }
  await expect(core.duplicate(here)).rejects.toThrow(/room/)
  files.write = real
  expect((await files.list('pictures')).sort()).toEqual([...ids].sort())
  expect(await core.listProjects()).toHaveLength(1)
})

test('a whole project in one zip', async () => {
  const ids = await three()
  await photo()
  let pages = 0
  for (let i = 0; i < 2; i++) {
    const s = await core.newSheet(here, Array(12).fill(ids).flat(), 'letter')
    pages = s.pages
    await core.changeSheet(s.id, { name: 'Fun' })
  }
  expect(pages).toBeGreaterThan(1)
  const steps: number[] = []
  const all = await names(await core.downloadProject(here, true, (f) => steps.push(f)))
  rising(steps, 3 + 1 + 2 * pages)
  for (const n of ['Stickers/a.png', 'Stickers/a.svg', 'Photos/cat.jpg', 'Sheets/Fun page 1.png', 'Sheets/Fun page 1.svg', 'Sheets/Fun (2) page 2.png']) expect(all).toContain(n)
  expect(new Set(all).size).toBe(all.length)
  // cancelled after the first picture: the pages at the end are not made any more
  const draw = vi.spyOn(core['sheets'], 'draw')
  await expect(core.downloadProject(here, false, (f) => { if (f) throw new Error('cancelled') })).rejects.toThrow('cancelled')
  expect(draw).not.toHaveBeenCalled()
  await expect(core.saveBackup((f) => { if (f) throw new Error('cancelled') })).rejects.toThrow('cancelled')
  await expect(core.downloadProject(await project('Empty'), false)).rejects.toThrow(/Nothing is finished/)
}, 60000)

// ---------- splitting ----------

describe('several subjects in one picture', () => {
  const RED: Colour = [200, 20, 20, 255], PINK: Colour = [220, 60, 90, 255], WHITE: Colour = [255, 255, 255, 255]
  // two blocks whose boxes overlap, a bit that floats beside the first, and a small mark
  const pair = (back = WHITE) => encode(draw(800, 600, back, [RED, 60, 60, 260, 400], [RED, 260, 340, 420, 400], [PINK, 320, 80, 620, 300], [RED, 266, 100, 290, 140], [RED, 100, 540, 130, 570]))
  const has = (p: Pixels, [r, g, b]: Colour) => {
    let n = 0
    for (let i = 0; i < p.data.length; i += 4) n += +(p.data[i + 3]! > 200 && Math.hypot(p.data[i]! - r, p.data[i + 1]! - g, p.data[i + 2]! - b) < 20)
    return n
  }

  test('each one becomes a sticker without its neighbours', async () => {
    const p = await done('Six faces v1.2.png', await pair())
    await core.change(p.id, { settings: { outline: false, size_in: 3 } })
    const s = await core.sections(p.id, [])
    expect(s.parts.map((q) => q.on)).toEqual([true, true, false])
    near(s.parts[0]!.box[2], 420, 3) // with its lower arm, which reaches below the other one
    expect(s.map.d[110 * s.map.w + 271]).toBe(1) // the floating bit went with its neighbour
    const r = await core.split(p.id, s.revision, [], [[1], [2]])
    expect([r.pictures.map((q) => q.name), r.rejected]).toEqual([['Six faces v1.2 1', 'Six faces v1.2 2'], []])
    const [a, b] = await Promise.all(r.pictures.map((q) => wait(q.id)))
    expect((a!.settings as Settings).size_in).toBe(3)
    const [x, y] = [await opened(await core.download(a!.id)), await opened(await core.download(b!.id))]
    expect(has(x, RED)).toBeGreaterThan(10000)
    expect(has(x, PINK)).toBe(0)
    expect(has(y, PINK)).toBeGreaterThan(10000)
    expect(has(y, RED)).toBe(0)
    near(y.width / y.height, 300 / 220, 0.03)
    expect(await opened((await files.read(`pictures/${a!.id}/input.png`))!).then((i) => has(i, PINK))).toBe(0)
    expect((await core.list(here)).pictures.map((q) => q.name)).toEqual(['Six faces v1.2', 'Six faces v1.2 1', 'Six faces v1.2 2'])
    const more = await core.split(p.id, s.revision, [], [[1, 2]])
    expect(more.pictures[0]!.name).toBe('Six faces v1.2 3')
    const both = await opened(await core.download((await wait(more.pictures[0]!.id)).id))
    expect([has(both, RED) > 5000, has(both, PINK) > 5000]).toEqual([true, true])
  }, 30000)

  test('a line separates what touches', async () => {
    const p = await done('a.png', await encode(draw(800, 600, WHITE, [RED, 100, 100, 400, 500], [PINK, 400, 150, 700, 450])))
    expect((await core.sections(p.id, [])).parts).toHaveLength(1)
    const line: [number, number][] = [[400, 120], [740, 120], [740, 480], [400, 480]]
    const s = await core.sections(p.id, [line])
    expect(s.parts.map((q) => q.on)).toEqual([true, true])
    const r = await core.split(p.id, s.revision, [line], [[2]])
    const got = await opened(await core.download((await wait(r.pictures[0]!.id)).id))
    expect(has(got, PINK)).toBeGreaterThan(10000)
    expect(has(got, RED)).toBe(0)
  }, 30000)

  test('its own transparency stays', async () => {
    models.jobs.length = 0
    const p = await done('a.png', await pair([0, 0, 0, 0]))
    const s = await core.sections(p.id, [])
    const r = await core.split(p.id, s.revision, [], [[2]])
    const q = await wait(r.pictures[0]!.id)
    expect(models.jobs).not.toContain('mask')
    expect(has(await opened(await core.download(q.id)), RED)).toBe(0)
  }, 30000)

  test('brush work goes along', async () => {
    const BLACK: Colour = [10, 10, 10, 255] // the "model" misses it
    const p = await done('a.png', await encode(draw(800, 600, WHITE, [RED, 60, 60, 300, 400], [PINK, 400, 80, 620, 300], [BLACK, 620, 200, 700, 240])))
    await core.paint(p.id, [
      { mode: 'restore', smart: true, radius: 24, points: [[610, 220], [690, 220]] },
      { mode: 'erase', smart: false, radius: 1, points: [[50, 300], [310, 300], [310, 410], [50, 410]], area: true },
    ])
    const s = await core.sections(p.id, [])
    const r = await core.split(p.id, s.revision, [], [[1], [2]])
    const [a, b] = await Promise.all(r.pictures.map((q) => wait(q.id)))
    near(a!.width_in! / a!.height_in!, 1, 0.05)
    expect(a!.strokes_count).toBe(1)
    expect(has(await opened(await core.download(b!.id)), BLACK)).toBeGreaterThan(1000)
  }, 30000)

  test('not when the picture has changed, or for parts that are not there', async () => {
    const p = await done('a.png', await pair())
    const s = await core.sections(p.id, [])
    for (const g of [[], [[]], [[9]]]) await expect(core.split(p.id, s.revision, [], g)).rejects.toThrow(/not there/)
    await core.paint(p.id, [{ mode: 'erase', smart: false, radius: 20, points: [[100, 100]] }])
    await expect(core.split(p.id, s.revision, [], [[1]])).rejects.toThrow(/has changed/)
    expect((await core.list(here)).pictures).toHaveLength(1)
  })
})

// ---------- backup ----------

describe('touching up', () => {
  /** A square of one colour. */
  const square = (c: Colour, x: number, y: number, n = 30): Patch => ({ box: [x, y, x + n, y + n], d: new Uint8Array(n * n).fill(255), data: draw(n, n, c).data })
  const blue: Colour = [20, 20, 200, 255]
  const same = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 12)
  const has = (p: Pixels, c: Colour) => Array.from({ length: p.width * p.height }, (_, i) => i).some((i) => p.data[i * 4 + 3]! > 250 && same([...p.data.subarray(i * 4, i * 4 + 3)], c))

  test('reaches the sticker, keeps settings and brush, and can be taken back', async () => {
    const p = await done('a.png')
    await core.paint(p.id, [{ mode: 'restore', smart: true, radius: 1, points: [], box: p.missing[0]! }])
    await core.change(p.id, { settings: { size_in: 2 } })
    const was = await core.one(p.id)
    const [first, thumb, look] = await Promise.all([core.view('input', p.id), core.view('thumb', p.id), core.download(p.id).then(opened)])
    await core.touch(p.id, [square([150, 20, 20, 255], 130, 130), square([240, 60, 60, 255], 140, 140, 10)])
    const now = await wait(p.id)
    expect([now.settings, now.strokes_count, now.touched, now.fresh]).toEqual([was.settings, 1, true, false])
    expect(now.revision).toBeGreaterThan(was.revision)
    const input = await opened(await core.view('input', p.id))
    expect([at(input, 132, 132), at(input, 145, 145), at(input, 129, 129)]).toEqual([[150, 20, 20, 255], [240, 60, 60, 255], [200, 20, 20, 255]]) // in this order
    expect(has(look, [150, 20, 20, 255])).toBe(false)
    expect(has(await opened(await core.download(p.id)), [150, 20, 20, 255])).toBe(true)
    expect((await core.view('thumb', p.id)).size).not.toBe(thumb.size)
    expect(await bytes(await core.view('before', p.id))).toEqual(await bytes(first))
    // a second time: still the very first picture is kept
    await core.touch(p.id, [square([150, 20, 20, 255], 90, 90)])
    await wait(p.id)
    await core.touch(p.id, null)
    const back = await wait(p.id)
    expect([back.touched, back.width_in, back.strokes_count]).toEqual([false, was.width_in, 1])
    expect((await opened(await core.view('input', p.id))).data).toEqual((await opened(first)).data)
    expect((await files.list(`pictures/${p.id}`)).filter((n) => n.startsWith('input_first'))).toEqual([])
  })

  test('a photo that needs no model is ready at once', async () => {
    const id = (await photo('cat.png', { quality: 1 })).id
    models.jobs.length = 0
    expect(await core.touch(id, [square(blue, 100, 100)])).toMatchObject({ status: 'ready', touched: true })
    const p = await opened(await core.download(id))
    expect(same(at(p, 110, 110), blue)).toBe(true)
    expect(models.jobs).toEqual([])
    expect(at(await opened(await core.view('before', id)), 110, 110)).toEqual([200, 20, 20, 255])
  })

  test('an enlarged photo is enlarged again, and so is a sticker made of it', async () => {
    const id = (await photo('cat.png', { quality: 4 })).id
    await core.touch(id, [square(blue, 100, 100)])
    const p = await wait(id)
    expect(p).toMatchObject({ output: [1200, 1600] })
    expect(same(at(await opened(await core.download(id)), 460, 460), blue)).toBe(true)
    const s = await wait((await core.makeSticker(id)).id)
    expect(s.touched).toBe(true)
    await core.touch(s.id, null)
    expect((await wait(s.id)).touched).toBe(false)
    expect((await core.one(id)).touched).toBe(true)
  })

  test('its own transparency stays', async () => {
    const p = await done('logo.png', await logo(800, 400, 100, 100, 700, 300))
    await core.touch(p.id, [square(blue, 80, 150, 60)])
    await wait(p.id)
    const i = await opened(await core.view('input', p.id))
    expect([at(i, 85, 160)[3], at(i, 120, 160)]).toEqual([0, blue])
    expect(at(await opened(await core.view('thumb', p.id)), 2, 2)[3]).toBe(0)
  })

  test('survives reopening, once more from the start, a duplicate and a backup', async () => {
    const id = (await done('a.png')).id
    await core.touch(id, [square(blue, 130, 130)])
    await wait(id)
    const now = async (c: Core, i: string) => [(await c.one(i)).touched, at(await opened(await c.view('input', i)), 140, 140), at(await opened(await c.view('before', i)), 140, 140)]
    const right = [true, blue, [200, 20, 20, 255]]
    expect(await now(await start(), id)).toEqual(right)
    await core.again([id])
    await wait(id)
    expect(await now(core, id)).toEqual(right)
    const copy = (await core.list((await core.duplicate(here)).id)).pictures[0]!
    expect(await now(core, copy.id)).toEqual(right)
    const other = await start(new MemoryFiles())
    await other.openBackup((await core.saveBackup()).data)
    const q = (await other.listProjects()).find((r) => r.stickers)!
    expect(await now(other, (await other.list(q.id)).pictures[0]!.id)).toEqual(right)
  }, 60000)

  test('a sticker on a sheet keeps its place', async () => {
    const ids = await three()
    const s = await core.newSheet(here, ids, 'letter')
    await core.touch(ids[0], [square(blue, 130, 130)])
    await core.sheet(s.id)
    await wait(ids[0])
    const now = await core.sheet(s.id)
    expect(now.items.map((i) => [i.picture, i.x, i.y])).toEqual(s.items.map((i) => [i.picture, i.x, i.y]))
  })

  test('not while it is being worked on, and closing the page then loses nothing', async () => {
    const id = (await done('a.png')).id
    models.shut()
    expect(await core.touch(id, [square(blue, 130, 130)])).toMatchObject({ fresh: false, touched: true })
    await expect(core.touch(id, [square(blue, 90, 90)])).rejects.toThrow(/not ready/)
    models.open()
    const again = await start()
    expect((await wait(id, 'ready', again)).touched).toBe(true)
    await wait(id)
  })
})

describe('backup', () => {
  test('into an empty browser, and next to what is there', async () => {
    const ids = await three()
    await core.paint(ids[0], [{ mode: 'erase', smart: false, radius: 1, points: [], box: [0, 0, 5000, 300] }])
    await photo()
    const s = await core.newSheet(here, ids, 'letter')
    const steps: number[] = []
    const saved = await core.saveBackup((f) => steps.push(f))
    rising(steps, (await core.list(here)).pictures.length)
    expect(saved.name).toMatch(/^Cutout Studio backup \d{4}-\d\d-\d\d\.zip$/)
    models.jobs.length = 0
    const old = (await core.list(here)).pictures
    const empty = new MemoryFiles()
    const other = await start(empty)
    for (const [c, projects] of [[other, 1], [core, 2]] as const) {
      expect(await c.openBackup(saved.data)).toBe(1)
      const all = await c.listProjects()
      expect(all).toHaveLength(projects)
      const q = all.find((p: Project) => p.id !== here)!
      const got = (await c.list(q.id)).pictures
      expect(same(got)).toEqual(same(old))
      const [sheet] = await c.listSheets(q.id)
      expect((await c.sheet(sheet!.id)).items.map((i) => [i.x, i.y])).toEqual(s.items.map((i) => [i.x, i.y]))
      expect((await c.download(got[0]!.id)).data.size).toBeGreaterThan(0)
    }
    expect(models.jobs).toEqual([])
  }, 60000)

  test('something else is refused and leaves nothing', async () => {
    await done('a.png')
    const before = [...files.all.keys()].sort()
    await expect(core.openBackup(new Blob(['no']))).rejects.toThrow(/not a backup/)
    await expect(core.openBackup((await core.downloadSome(here, 'sticker', false, null)).data)).rejects.toThrow(/no projects/)
    expect([...files.all.keys()].sort()).toEqual(before)
  })
})
