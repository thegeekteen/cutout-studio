import type { Box, Change, Extra, Frame, Patch, PhotoSettings, Picture as Public, Settings, Stroke } from '../types'
import { type Files, Refused } from './files'
import { checked as checkedExtras } from './extras'
import { checked, planned, sizeOf, WHOLE } from './frame'
import * as im from './imaging'
import { EDITOR, type Ending, type Facts, type Kind, LIMITS, type Pool, type Shown } from './jobs'
import { LOOKS, NO_LIGHT, plain } from './light'
import type { Enlarger } from './models/runner'
import type { Asked } from './photo'
import type { Pixels, Size } from './pixels'

// The pictures: a folder each, a queue, and what can be done to them.

/** The tests make these smaller. */
export const SIZES = {
  master: 3000, // long side of the enlarged picture
  enough: 2000, // already this large: no need for the model
  editor: EDITOR,
  photoMost: 50_000_000, // pixels an improved photo may have
  photoLarge: 25_000_000, // a photo of this many pixels is not improved any further
}
export const DEFAULTS: { sticker: Settings; photo: PhotoSettings } = {
  sticker: { outline: true, outline_mm: 5, color: '#ffffff', smooth: 50, fill_holes: true, size_in: null, paper: 'letter' },
  photo: { quality: 1, background: 'keep', color: '#ffffff', blur: 40, border: 0, border_color: '#ffffff', round: 0, format: 'auto', size_px: null, ...NO_LIGHT },
}

/** These belong to the photo they were chosen for. New photos start as they came, so no model runs before it is asked to. */
const OWN = new Set(['quality', 'background', 'border', 'border_color', 'round', ...Object.keys(NO_LIGHT)])
/** The part of a change that new pictures start with too. */
export const lasting = (kind: Kind, change: Change): Change =>
  kind === 'sticker' ? change : Object.fromEntries(Object.entries(change).filter(([k]) => !OWN.has(k)))
/** What new pictures start with, from what was kept of it; older versions kept more. */
export const starting = (kept?: { sticker?: Change | null; photo?: Change | null } | null, otherwise = DEFAULTS): typeof DEFAULTS => ({
  sticker: { ...otherwise.sticker, ...kept?.sticker } as Settings,
  photo: { ...otherwise.photo, ...lasting('photo', kept?.photo ?? {}) } as PhotoSettings,
})

export const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)
export const now = () => Date.now() / 1000
export const cleanName = (name: string, otherwise = 'picture') =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || otherwise
export function freeName(name: string, taken: Iterable<string>): string {
  const all = new Set([...taken].map((t) => t.toLowerCase()))
  let free = name
  for (let n = 2; all.has(free.toLowerCase()); n++) free = `${name} (${n})`
  return free
}

const colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const number = (low: number, high: number) => (v: unknown) => typeof v === 'number' && v >= low && v <= high
const flag = (v: unknown) => typeof v === 'boolean'
const CHECKS: Record<Kind, Record<string, (v: unknown) => boolean>> = {
  sticker: {
    outline: flag, outline_mm: number(0.5, 10), color: colour, smooth: number(0, 100), fill_holes: flag,
    size_in: (v) => v === null || number(1, im.MAX_IN)(v), paper: (v) => v === 'letter' || v === 'a4',
  },
  photo: { quality: (v) => v === 1 || v === 2 || v === 4, background: (v) => ['keep', 'remove', 'color', 'blur', 'picture'].includes(v as string), color: colour, blur: number(1, 100),
    border: number(0, 30), border_color: colour, round: number(0, 100),
    format: (v) => ['auto', 'jpg', 'png', 'webp'].includes(v as string), size_px: (v) => v === null || (Number.isInteger(v) && number(16, 20000)(v)),
    light: number(-100, 100), contrast: number(-100, 100), shadows: number(-100, 100), highlights: number(-100, 100),
    vivid: number(-100, 100), warm: number(-100, 100), edges: number(0, 100), look: (v) => typeof v === 'string' && Object.hasOwn(LOOKS, v),
  },
}
export function merged<K extends Kind>(kind: K, old: (typeof DEFAULTS)[K], change: Change): (typeof DEFAULTS)[K] {
  for (const [k, v] of Object.entries(change)) if (!CHECKS[kind][k]?.(v)) throw new Refused('Those settings are not valid.')
  return { ...old, ...change } as (typeof DEFAULTS)[K]
}

/** What the queue needs of the models; the tests have a stand-in. */
export interface Models {
  enlarge(p: Pixels, to: Size, step: (f: number) => void, stop: AbortSignal): Promise<Pixels>
  mask(p: Pixels, stop: AbortSignal): Promise<Float32Array>
}

export interface Saved {
  id: string
  project: string | null
  kind: Kind
  name: string
  added: number
  status: Public['status']
  error: string | null
  settings: Settings | PhotoSettings
  strokes: Stroke[]
  frame?: Frame | null // photos only, and so are the next two
  extras?: Extra[]
  back?: boolean // there is a picture to put behind it
  revision: number
  facts: Facts
  shown?: Shown & { revision: number }
}

/** A sticker, or a photo: that one only gets a better quality, another background, or both. */
export class Picture {
  step: Public['step'] = null
  progress = 0
  readonly gone = new AbortController()
  /** Stops the models, but not the picture: what they were working on is not wanted any more. */
  unwanted = new AbortController()
  private last: Promise<unknown> = Promise.resolve()
  private showing: Promise<Shown> | null = null

  constructor(private files: Files, private pool: Pool, readonly saved: Saved) {}

  get id() { return this.saved.id }
  get kind() { return this.saved.kind }
  get facts() { return this.saved.facts }
  get ready() { return this.saved.status === 'ready' }
  get deleted() { return this.gone.signal.aborted }
  get settings() { return this.saved.settings as Settings }
  get photo() { return this.saved.settings as PhotoSettings }
  file = (name: string) => `pictures/${this.id}/${name}`

  /** One thing after the other: what changes the files of this picture, or needs them unchanged. */
  alone<T>(job: () => Promise<T>): Promise<T> {
    const mine = this.last.then(job)
    this.last = mine.catch(() => {})
    return mine
  }

  async save() {
    if (!this.deleted) await this.files.write(this.file('picture.json'), JSON.stringify(this.saved))
    if (this.deleted) await this.files.remove(this.file('picture.json')) // removed while it was being written
  }

  /** The number of pieces and the size, and a preview in its file; remembered until something changes. */
  show(): Promise<Shown> {
    const { saved } = this
    if (saved.shown?.revision === saved.revision) return Promise.resolve(saved.shown)
    this.showing ??= this.alone(async () => {
      this.showing = null
      const { revision } = saved
      const s = await this.pool.run('show', this.id, this.facts.content ?? null, { ...this.settings })
      saved.shown = { ...s, revision }
      await this.save()
      return s
    })
    return this.showing
  }

  content(): Size {
    if (this.deleted || !this.facts.content) throw new Refused('There is nothing left of this picture. Undo some erasing first.')
    return this.facts.content
  }

  // ---------- photos ----------

  /** The photo's size in pixels at 1, 2 or 4 times, within the limits. */
  grown(quality: number): Size {
    const [w, h] = this.facts.input
    const k = w * h > SIZES.photoLarge ? 1 : Math.min(quality, Math.sqrt(SIZES.photoMost / (w * h)))
    return [Math.round(w * Math.max(k, 1)), Math.round(h * Math.max(k, 1))]
  }
  wantsLarge = () => this.photo.quality > 1 && this.grown(4)[0] !== this.facts.input[0]
  /** A picture that came with a see-through background keeps it, also when only its quality changes. */
  wantsCut = () => this.photo.background !== 'keep' || this.facts.own_alpha
  /** Does this photo need one of the models for what is asked of it now? */
  lacks = () => this.kind === 'photo' && ((this.wantsLarge() && !this.facts.large) || (this.wantsCut() && !this.facts.cut))
  /** What a photo waits for now. One that needs no model is ready at once: it waits for no other picture, and not for the models to arrive. */
  line() {
    if (this.lacks()) return void (this.saved.status = 'queued')
    this.saved.status = 'ready'
    this.facts.done = true
  }
  seeThrough = () => this.wantsCut() && ['keep', 'remove'].includes(this.photo.background)
  ends = (): Ending => (this.photo.format === 'auto' ? (this.seeThrough() || this.photo.round ? 'png' : 'jpg') : this.photo.format)
  asked = (): Asked => ({ s: { ...this.photo }, full: this.grown(this.photo.quality), large: this.wantsLarge(), cut: this.wantsCut(), frame: this.saved.frame ?? null, extras: this.saved.extras ?? [], input: this.facts.input })

  // ---------- for the user ----------

  async made(svg = false, png = true): Promise<[name: string, data: Blob | string][]> {
    const { name } = this.saved
    return this.alone(async () => {
      if (this.deleted) throw new Refused('That picture is gone.')
      if (this.kind === 'photo') {
        const f = await this.pool.run('photoFile', this.id, this.asked(), this.ends())
        return [[`${name}.${f.ends}`, f.data]]
      }
      const f = await this.pool.run('stickerFile', this.id, this.content(), { ...this.settings }, png, svg)
      const out: [string, Blob | string][] = []
      if (f.png) out.push([`${name}.png`, f.png])
      if (f.svg) out.push([`${name}.svg`, f.svg])
      return out
    })
  }

  async public(): Promise<Public> {
    const { saved, facts } = this
    const photo = this.kind === 'photo'
    const shown = this.ready && !photo ? await this.show().catch(() => null) : null
    const size = shown?.finish?.size
    const whole = photo ? this.grown(this.photo.quality) : null
    const plan = whole && planned(saved.frame ? sizeOf(saved.frame, whole) : whole, this.photo.border, this.photo.size_px ?? undefined)
    const editable = this.ready && (!photo || this.wantsCut())
    const three = (v: number) => Math.round(v * 1000) / 1000
    return {
      id: this.id, project: saved.project!, kind: this.kind, name: saved.name, added: saved.added, status: saved.status, step: this.step,
      progress: three(this.progress), error: saved.error, settings: { ...saved.settings }, revision: saved.revision,
      fresh: !this.ready && !facts.done,
      input: facts.input,
      frame: saved.frame ?? null,
      extras_count: saved.extras?.length ?? 0,
      back: !!saved.back,
      whole,
      output: plan?.total ?? null,
      edge: plan?.edge ?? 0,
      ends: photo ? this.ends() : null,
      see_through: photo ? this.seeThrough() || this.photo.round > 0 : true,
      width_in: size ? three(size[0]) : null,
      height_in: size ? three(size[1]) : null,
      pieces: shown?.pieces ?? null,
      fits_page: size ? im.fits(...size, this.settings.paper) : null,
      editor_width: (editable && facts.editor?.[0]) || null,
      editor_height: (editable && facts.editor?.[1]) || null,
      missing: (editable && facts.missing) || [],
      plain_background: facts.plain ?? false,
      strokes_count: saved.strokes.length,
      touched: !!facts.touched,
    } as Public
  }
}

/** What is known about a picture before anything is made of it. */
const firstFacts = ({ own_alpha, input, touched }: Facts): Facts => ({ own_alpha, input, ...(touched && { touched }) })
/** The same for one that is made again. `done`: it is not a new picture, so "Cancel" leaves it alone. */
const againFacts = (p: Picture): Facts => ({ ...firstFacts(p.facts), ...((p.ready || p.facts.done) && { done: true }) })
const KEPT = ['original', 'input', 'thumb', 'back'] // what a picture starts with, and was given; everything else is made of it

export class Studio {
  pictures = new Map<string, Picture>()
  defaults = structuredClone(DEFAULTS)
  private wake: () => void = () => {}
  private closing = false
  private finishing = 0
  /** Set when the models may be used. */
  go = true

  constructor(readonly files: Files, readonly pool: Pool, private models: Models, private limits = LIMITS) {}

  async load() {
    await this.loadPictures(await this.files.list('pictures'))
    this.defaults = starting({ sticker: await this.json('defaults.json'), photo: await this.json('defaults_photo.json') })
  }

  /** Reads these from storage, and leaves the others alone. */
  async loadPictures(ids: string[]) {
    const found = [...this.pictures.values()]
    await Promise.all(ids.map(async (id) => {
      const saved = (await this.json(`pictures/${id}/picture.json`)) as Saved | null
      if (!saved?.id || !saved.facts?.input) return void (await this.files.remove(`pictures/${id}`)) // removed or added just before the page closed
      saved.kind ??= 'sticker'
      saved.settings = { ...DEFAULTS[saved.kind], ...saved.settings }
      saved.strokes ??= []
      if (saved.status === 'processing') saved.status = 'queued' // closed halfway
      found.push(new Picture(this.files, this.pool, saved))
    }))
    this.pictures = new Map(found.sort((a, b) => a.saved.added - b.saved.added).map((p) => [p.id, p]))
  }

  async json(path: string): Promise<Record<string, unknown> | null> {
    try {
      return JSON.parse(await (await this.files.read(path))!.text())
    } catch {
      return null
    }
  }

  close() {
    this.closing = true
    this.wake()
  }

  of = (project: string) => [...this.pictures.values()].filter((p) => p.saved.project === project).sort((a, b) => a.saved.added - b.saved.added)
  listing = (project: string) => Promise.all(this.of(project).map((p) => p.public()))
  get(id: string): Picture {
    const p = this.pictures.get(id)
    if (!p) throw new Refused('That picture is gone.')
    return p
  }

  // ---------- adding and removing ----------

  private names = new Map<string, number>() // being added: not in the list yet, but the name is taken
  private freeName(name: string, project: string, kind: Kind, but?: Picture) {
    return freeName(name, this.of(project).filter((p) => p !== but && p.kind === kind).map((p) => p.saved.name))
  }

  async add(filename: string, data: Blob, kind: Kind, project: string, settings: Settings | PhotoSettings, strokes: Stroke[] = [], limits = this.limits): Promise<Picture> {
    const id = newId()
    const added = Math.max(now(), ...this.names.values(), 0) + 1e-6
    this.names.set(id, added)
    try {
      const facts = await this.pool.run('take', id, data, kind, limits)
      const name = this.freeName(cleanName(filename.replace(/\.[^.]*$/, '')), project, kind)
      return await this.keep(this.fresh({ id, project, kind, name, added, settings: { ...settings }, strokes, facts }))
    } catch (e) {
      await this.files.remove(`pictures/${id}`)
      throw e
    } finally {
      this.names.delete(id)
    }
  }

  private fresh(s: Pick<Saved, 'id' | 'project' | 'kind' | 'name' | 'added' | 'settings' | 'facts'> & Partial<Saved>) {
    const p = new Picture(this.files, this.pool, { status: 'queued', error: null, strokes: [], revision: 0, ...s })
    if (p.kind === 'photo') p.line()
    return p
  }

  /** A sticker of the same picture. The photo stays, and what is already done for it is used again. */
  async stickerOf(photo: Picture, settings: Settings): Promise<Picture> {
    const id = newId()
    const { saved } = photo
    const light = photo.photo
    const { extras = [] } = saved
    if (saved.frame || !plain(light) || extras.some((e) => e.kind === 'hide')) {
      const { data, strokes } = await photo.alone(async () => {
        if (photo.deleted) throw new Refused('That picture is gone.')
        return this.pool.run('kept', photo.id, photo.facts.own_alpha, { ...light }, saved.frame ?? WHOLE, extras, saved.strokes, SIZES.editor)
      })
      return this.add(`${saved.name}.png`, data, 'sticker', saved.project!, settings, strokes, { ...this.limits, file: Infinity })
    }
    return photo.alone(async () => {
      if (photo.deleted) throw new Refused('That picture is gone.')
      await this.pool.run('copy', photo.id, id, [...KEPT.filter((k) => k !== 'back'), ...(photo.facts.large ? ['large.png'] : [])])
      // both brush editors are equally long, so the strokes fit
      return this.keep(this.fresh({
        id, project: saved.project, kind: 'sticker', name: this.freeName(saved.name, saved.project!, 'sticker'), added: now(),
        settings: { ...settings }, strokes: structuredClone(saved.strokes), facts: firstFacts(photo.facts),
      }))
    })
  }

  /** For another project; `keep` puts it in the list. */
  copyOf(p: Picture, project: string): Promise<Picture | null> {
    const id = newId()
    const done = p.ready
    const copy = async () => {
      if (p.deleted) return null
      const saved = structuredClone(p.saved)
      try {
        await this.pool.run('copy', p.id, id, done ? null : KEPT)
      } catch (e) {
        await this.files.remove(`pictures/${id}`)
        if (p.deleted) return null
        throw e
      }
      if (!done) {
        saved.facts = againFacts(p)
        saved.status = saved.status === 'failed' ? 'failed' : 'queued'
      }
      const made = new Picture(this.files, this.pool, { ...saved, id, project })
      if (made.ready && made.lacks()) made.saved.status = 'queued' // its settings had just been changed
      return made
    }
    return done ? p.alone(copy) : copy() // the first files change only while it is ready
  }

  async move(p: Picture, project: string) {
    p.saved.name = this.freeName(p.saved.name, project, p.kind)
    p.saved.project = project
    await p.save()
  }

  async keep(p: Picture): Promise<Picture> {
    this.pictures.set(p.id, p)
    try {
      await p.save()
    } catch (e) {
      this.pictures.delete(p.id)
      throw e
    }
    this.wake()
    return p
  }

  /** Gone at once for the user; a running step notices by itself, the files go after. */
  remove(pictures: Picture[]) {
    for (const p of pictures) {
      this.pictures.delete(p.id)
      p.gone.abort()
    }
    return Promise.all(pictures.map(async (p) => {
      await this.files.remove(p.file('picture.json'))
      await p.alone(() => this.files.remove(`pictures/${p.id}`))
    }))
  }

  // ---------- changing ----------

  async rename(p: Picture, name: string) {
    p.saved.name = this.freeName(cleanName(name), p.saved.project!, p.kind, p)
    await p.save()
  }

  /** All of the parts found, or only one of them, are not missing after all. */
  async nothingMissing(p: Picture, box?: Box) {
    p.facts.missing = box ? (p.facts.missing ?? []).filter((b) => b.some((v, i) => v !== box[i])) : []
    await p.save()
  }

  async setSettings(p: Picture, settings: Settings | PhotoSettings) {
    if ('background' in settings && settings.background === 'picture' && !p.saved.back) settings = { ...settings, background: p.photo.background } // it has none
    if (JSON.stringify(settings) === JSON.stringify(p.saved.settings)) return
    p.saved.settings = settings
    p.saved.revision++
    if (p.kind === 'photo' && p.saved.status === 'processing') {
      if (!p.lacks()) p.unwanted.abort()
    } else if (p.kind === 'photo') {
      p.line()
      p.saved.error = null
      this.wake()
    }
    await p.save()
  }

  /** Which part of a photo is kept. Needs no models: it is done last, to the finished photo. */
  async setFrame(p: Picture, frame: Frame | null) {
    if (p.kind !== 'photo') throw new Refused('This works only for a photo.')
    p.saved.frame = checked(frame)
    p.saved.revision++
    await p.save()
  }

  /** Text, drawings and hidden parts, all of them together. */
  async setExtras(p: Picture, extras: Extra[]) {
    if (p.kind !== 'photo') throw new Refused('This works only for a photo.')
    p.saved.extras = checkedExtras(extras)
    p.saved.revision++
    await p.save()
  }

  /** Puts a picture behind these photos: a file, or the one of another photo. */
  async setBack(pictures: Picture[], from: Blob | Picture) {
    const [first, ...others] = pictures
    if (!first) return
    if (from instanceof Blob) {
      await first.alone(() => this.pool.run('back', first.id, from))
      await this.setBack(others, first)
    } else for (const p of pictures) if (p !== from) await p.alone(() => this.pool.run('copy', from.id, p.id, ['back']))
    for (const p of from instanceof Blob ? [first] : pictures) {
      p.saved.back = true
      p.saved.revision++
      await this.setSettings(p, { ...p.photo, background: 'picture' })
      await p.save()
    }
  }

  async remember(kind: Kind, change: Change) {
    Object.assign(this.defaults[kind], lasting(kind, change))
    await this.files.write(kind === 'sticker' ? 'defaults.json' : 'defaults_photo.json', JSON.stringify(this.defaults[kind]))
  }

  /** Only the changed settings, so a size given to one picture survives a new colour for several. */
  setSome = (pictures: Picture[], change: Change) => Promise.all(pictures.map((p) => this.setSettings(p, { ...p.saved.settings, ...change } as Settings)))

  setStrokes(p: Picture, strokes: Stroke[]) {
    return p.alone(async () => {
      const content = await this.pool.run('shape', p.id, p.kind, p.facts, strokes)
      p.saved.strokes = strokes
      if (p.kind === 'sticker') p.facts.content = content ?? null
      p.saved.revision++
      await p.save()
    })
  }

  async retry(p: Picture) {
    Object.assign(p.saved, { status: 'queued', error: null })
    p.progress = 0
    await p.save()
    this.wake()
  }

  /** From the start, with the models chosen now. Settings and brush work stay. */
  async again(p: Picture) {
    if (p.saved.status === 'processing') return
    await p.alone(() => this.restart(p, againFacts(p)))
    this.wake()
  }

  private async restart(p: Picture, facts: Facts) {
    Object.assign(p.saved, { facts, status: 'processing', error: null }) // not `queued` yet: the queue would start at once
    delete p.saved.shown
    p.saved.revision++
    p.progress = 0
    await p.save()
    for (const n of await this.files.list(`pictures/${p.id}`)) if (n !== 'picture.json' && !KEPT.some((k) => n.startsWith(k))) await this.files.remove(p.file(n))
    p.saved.status = p.kind === 'photo' && !p.lacks() ? 'ready' : 'queued'
    await p.save()
  }

  /** Changes the picture itself, as it came, and makes everything else of it again. Without patches: puts back how it came. */
  async touch(p: Picture, patches: Patch[] | null) {
    await p.alone(async () => {
      if (!p.ready) throw new Refused('This picture is being worked on. Try again when it is ready.')
      if (!patches && !p.facts.touched) return
      await this.pool.run('touch', p.id, p.facts.own_alpha, patches)
      await this.restart(p, { ...againFacts(p), touched: !!patches })
    })
    this.wake()
  }

  // ---------- the queue ----------

  waiting = () => [...this.pictures.values()].find((p) => p.saved.status === 'queued')
  /** Looks again whether there is something to do. */
  look = () => this.wake()

  async start() {
    while (!this.closing) {
      const p = this.go ? this.waiting() : undefined
      if (!p) {
        await new Promise<void>((r) => (this.wake = r))
        continue
      }
      p.saved.status = 'processing'
      p.unwanted = new AbortController()
      // the next picture can use the models while this one is being finished; but not too many: they need memory
      if (await this.attempt(p, () => this.useModels(p))) {
        this.finishing++
        void this.finishUp(p).finally(() => {
          this.finishing--
          this.wake()
        })
        while (this.finishing > 2 && !this.closing) await new Promise<void>((r) => (this.wake = r))
      }
    }
  }

  private async attempt(p: Picture, step: () => Promise<void>): Promise<boolean> {
    try {
      await step()
      return true
    } catch (e) {
      if (p.unwanted.signal.aborted && !p.deleted && !this.closing) {
        p.facts.done = true
        await this.settle(p, 'ready').catch(() => {}) // or once more, when it was asked for again meanwhile
        return false
      }
      // one bad picture must not stop the rest
      if (!p.deleted && !this.closing) {
        console.warn(`${p.saved.name} failed`, e)
        await this.settle(p, 'failed', String((e as Error)?.message || e).slice(0, 300)).catch(() => {})
      }
      if (p.deleted) await this.files.remove(`pictures/${p.id}`) // a step may have written something after it was removed
      return false
    }
  }

  private async finishUp(p: Picture) {
    if (await this.attempt(p, () => p.alone(() => this.cleanUp(p)))) {
      p.facts.done = true
      await this.settle(p, 'ready').catch(() => {})
    }
  }

  private async settle(p: Picture, status: 'ready' | 'failed', error: string | null = null) {
    p.step = null
    p.progress = 0
    p.saved.revision++
    // the settings of a photo may have changed meanwhile, and ask for more
    p.saved.status = status === 'ready' && p.lacks() ? 'queued' : status
    p.saved.error = error
    this.wake()
    await p.save()
  }

  private at(p: Picture, step: Public['step'], start: number, end: number) {
    p.step = step
    p.progress = start
    return (f: number) => (p.progress = start + (end - start) * f)
  }

  private there(p: Picture) {
    if (p.deleted || p.unwanted.signal.aborted) throw new Refused('cancelled')
  }
  private stop = (p: Picture) => AbortSignal.any([p.gone.signal, p.unwanted.signal])

  private async mask(p: Picture, size: Size, big?: Pixels) {
    this.there(p)
    const answer = p.facts.own_alpha ? null : await this.models.mask(big ?? (await this.pool.run('read', p.id, 'big.png')), this.stop(p))
    this.there(p)
    await this.pool.run('mask', p.id, size, answer)
  }

  private async useModels(p: Picture) {
    if (p.kind === 'photo') return this.photoModels(p)
    const [w, h] = p.facts.input
    const k = SIZES.master / Math.max(w, h)
    const size: Size = [Math.max(Math.round(w * k), 1), Math.max(Math.round(h * k), 1)]
    const report = this.at(p, 'enlarging', 0.02, 0.6)
    let big: Pixels
    if (await this.files.read(p.file('large.png'))) big = await this.pool.run('fit', p.id, 'large.png', 'big.png', size) // made of a photo that was enlarged already
    else if (Math.max(w, h) >= SIZES.enough) big = await this.pool.run('fit', p.id, 'input.png', 'big.png', size)
    else {
      big = await this.models.enlarge(await this.pool.run('read', p.id, 'input.png'), size, report, this.stop(p))
      this.there(p)
      await this.pool.run('save', p.id, 'big', big)
    }
    this.at(p, 'removing_background', 0.6, 0.7)
    await this.mask(p, size, big)
    this.at(p, 'cleaning_edges', 0.7, 1)
  }

  private async photoModels(p: Picture) {
    if (p.wantsLarge() && !p.facts.large) {
      const report = this.at(p, 'enlarging', 0.02, 0.7)
      const large = await this.models.enlarge(await this.pool.run('read', p.id, 'input.png'), p.grown(4), report, this.stop(p))
      this.there(p)
      await this.pool.run('save', p.id, 'large', large, true)
      p.facts.large = true
    }
    if (p.wantsCut() && !p.facts.cut) {
      this.at(p, 'removing_background', 0.7, 0.8)
      // one size for the cutout, whatever the quality: the brush strokes keep fitting
      const [w, h] = p.facts.input
      const k = Math.min(Math.max(w, h, SIZES.editor), SIZES.master) / Math.max(w, h)
      const size: Size = [Math.max(Math.round(w * k), 1), Math.max(Math.round(h * k), 1)]
      const big = await this.pool.run('fit', p.id, p.facts.large ? 'large.png' : 'input.png', 'big.png', size)
      await this.mask(p, size, big)
      this.at(p, 'cleaning_edges', 0.8, 1)
    }
  }

  private async cleanUp(p: Picture) {
    this.there(p)
    if (p.kind === 'photo' && (p.facts.cut || !p.wantsCut() || !(await this.files.read(p.file('mask.png'))))) return
    Object.assign(p.facts, await this.pool.run('cleanUp', p.id, p.kind, p.facts, p.saved.strokes, SIZES.editor))
    if (p.kind === 'sticker') await this.files.remove(p.file('large.png'))
    this.there(p)
  }
}

export type { Enlarger }
