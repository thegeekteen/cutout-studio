import type { Box, Change, Extra, Frame, Health, Kind, Listing, Mark, Patch, Picture as Public, Project as PublicProject, Sections, Settings, Sheet as Full, SheetBrief, SheetChange, Stroke } from '../../types'
import * as backup from './backup'
import { bytes, type Files, Refused } from './files'
import { DPI } from './imaging'
import type { LIMITS, Pool } from './jobs'
import type { Pixels, Plane } from './pixels'
import { type Project, Projects } from './project'
import { type Sheet, Sheets } from './sheet'
import type { Line } from './split'
import { freeName, merged, type Models, type Picture, SIZES, Studio } from './studio'
import { type Entry, unzip, zip } from './zip'

/** A file for the user. */
export interface Made {
  name: string
  data: Blob
}
const made = (name: string, data: Blob | string): Made => ({
  name, data: typeof data === 'string' ? new Blob([data], { type: 'image/svg+xml' }) : data,
})

/** Throws when the user has cancelled. */
type Step = (f: number) => void
/** Says how many of these are done, each time one is. One alone has nothing to count. */
function counting(all: number, step: Step): () => void {
  if (all < 2) return () => {}
  let n = 0
  step(0)
  return () => step(++n / all)
}

/** Everything the page can ask for. */
export class Core {
  private studio: Studio
  private sheets: Sheets
  private projects: Projects
  health: () => Health = () => ({ device: 'cpu', card: '', ready: true, message: null })

  constructor(private files: Files, private pool: Pool, models: Models, limits?: typeof LIMITS) {
    this.studio = new Studio(files, pool, models, limits)
    this.sheets = new Sheets(this.studio)
    this.projects = new Projects(this.studio, this.sheets)
  }

  async start() {
    await this.studio.load()
    await this.sheets.load()
    await this.projects.load()
    void this.studio.start()
  }
  close() {
    this.studio.close()
  }
  /** Holds the queue back while the models are not there yet. */
  allow(go: boolean) {
    this.studio.go = go
    this.studio.look()
  }
  busy = () => !!this.studio.waiting()
  inUse = () => this.projects.all.size > 0

  // ---------- projects ----------

  listProjects = async (): Promise<PublicProject[]> => this.projects.listing()
  newProject = async (name: string) => this.projects.public(await this.projects.create(name))
  async renameProject(id: string, name: string) {
    const q = this.projects.get(id)
    await this.projects.rename(q, name)
    return this.projects.public(q)
  }
  removeProject = async (id: string) => this.projects.remove(this.projects.get(id))
  async duplicate(id: string) {
    const copy = await this.projects.duplicate(this.projects.get(id))
    return this.projects.public(copy)
  }
  async move(ids: string[], to: string) {
    const q = this.projects.get(to)
    await this.projects.move(q, this.some(ids))
    return this.projects.public(q)
  }

  // ---------- pictures ----------

  private some = (ids: string[]) => [...new Set(ids)].map((i) => this.studio.pictures.get(i)).filter((p) => p !== undefined)
  private ready(id: string, kind?: Kind): Picture {
    const p = this.studio.get(id)
    if (!p.ready) throw new Refused('This picture is not ready yet.')
    if (kind && p.kind !== kind) throw new Refused(`This works only for a ${kind}.`)
    return p
  }

  async list(project: string): Promise<Listing> {
    const q = this.projects.get(project)
    return { defaults: structuredClone(q.defaults), pictures: await this.studio.listing(project) }
  }
  one = (id: string) => this.studio.get(id).public()

  /** A new picture, unless its project was deleted while it was being added. */
  private async here(p: Picture): Promise<Public> {
    if (!this.projects.all.has(p.saved.project!)) {
      await this.studio.remove([p])
      throw new Refused('That project is gone.')
    }
    await this.projects.touch(p.saved.project)
    return p.public()
  }
  /** `start`: settings for this one only, on top of what new pictures in the project start with. */
  async add(file: Blob, name: string, kind: Kind, project: string, start: Change = {}) {
    const q = this.projects.get(project)
    try {
      return { pictures: [await this.here(await this.studio.add(name, file, kind, project, merged(kind, q.defaults[kind] as never, start)))], rejected: [] }
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      return { pictures: [], rejected: [{ name, reason: e.message }] }
    }
  }
  async change(id: string, body: { settings?: Change; frame?: Frame | null; name?: string; nothing_missing?: true; not_missing?: Box }) {
    const p = this.studio.get(id)
    if (body.settings) await this.studio.setSettings(p, merged(p.kind, p.saved.settings as never, body.settings))
    if (body.frame !== undefined) await this.studio.setFrame(p, body.frame)
    if (body.name) await this.studio.rename(p, body.name)
    if (body.nothing_missing) await this.studio.nothingMissing(p)
    if (body.not_missing) await this.studio.nothingMissing(p, body.not_missing)
    await this.projects.touch(p.saved.project)
    return p.public()
  }
  /** The same change for several pictures of one kind. New ones start with it too. */
  async changeSome(project: string, kind: Kind, ids: string[], settings: Change) {
    const q = this.projects.get(project)
    merged(kind, q.defaults[kind] as never, settings)
    await this.projects.setSome(q, kind, this.some(ids).filter((p) => p.kind === kind && p.saved.project === project), settings)
    return this.list(project)
  }
  /** Works out the light for each of these photos by itself. */
  async autoLight(ids: string[]): Promise<Public[]> {
    const pictures = this.some(ids).filter((p) => p.kind === 'photo')
    await Promise.all(pictures.map(async (p) => {
      const light = await p.alone(() => this.pool.run('auto', p.id))
      if (!p.deleted) await this.studio.setSettings(p, { ...p.photo, ...light, look: p.photo.look, edges: p.photo.edges })
    }))
    if (pictures[0]) await this.projects.touch(pictures[0].saved.project)
    return Promise.all(pictures.filter((p) => !p.deleted).map((p) => p.public()))
  }
  /** A picture to put behind these photos: a file, or the one behind another photo. */
  async setBack(ids: string[], from: Blob | string): Promise<Public[]> {
    const pictures = this.some(ids).filter((p) => p.kind === 'photo')
    await this.studio.setBack(pictures, from instanceof Blob ? from : this.studio.get(from))
    if (pictures[0]) await this.projects.touch(pictures[0].saved.project)
    return Promise.all(pictures.map((p) => p.public()))
  }
  async makeSticker(id: string) {
    const p = this.studio.get(id)
    if (p.kind !== 'photo') throw new Refused('This is a sticker already.')
    return this.here(await this.studio.stickerOf(p, this.projects.get(p.saved.project!).defaults.sticker))
  }
  /** The several subjects in a sticker. What is inside a line counts as one. */
  async sections(id: string, lines: Line[]): Promise<Sections> {
    const p = this.ready(id, 'sticker')
    return p.alone(async () => {
      const { revision, strokes } = this.ready(id).saved
      return { revision, ...(await this.pool.run('sections', id, strokes, lines)) }
    })
  }
  /** Each group of parts becomes a new sticker. The old one stays. */
  async split(id: string, revision: number, lines: Line[], groups: number[][]) {
    const p = this.ready(id, 'sticker')
    const made = await p.alone(async () => {
      if (this.ready(id).saved.revision !== revision) throw new Refused('This picture has changed. Look at the parts again.')
      return this.pool.run('pieces', id, p.facts, p.saved.strokes, lines, groups, SIZES.editor)
    })
    const project = p.saved.project!
    const taken = new Set(this.studio.of(project).filter((q) => q.kind === 'sticker').map((q) => q.saved.name.toLowerCase()))
    const pictures: Public[] = []
    const rejected: { name: string; reason: string }[] = []
    let n = 0
    for (const { data, strokes } of made) {
      let name: string
      do name = `${p.saved.name.slice(0, 76)} ${++n}`
      while (taken.has(name.toLowerCase()))
      try {
        pictures.push(await this.here(await this.studio.add(`${name}.png`, data, 'sticker', project, p.saved.settings as Settings, strokes)))
      } catch (e) {
        if (!(e instanceof Refused)) throw e
        rejected.push({ name, reason: e.message })
      }
    }
    return { pictures, rejected }
  }
  /** Also cancels: a picture still in the queue, or being worked on, just goes away. */
  async remove(ids: string[]) {
    void this.studio.remove(this.some(ids))
  }
  async retry(id: string) {
    const p = this.studio.get(id)
    if (p.saved.status === 'failed') await this.studio.retry(p)
    return p.public()
  }
  /** Once more from the start, with the models that are chosen now. */
  async again(ids: string[]) {
    await Promise.all(this.some(ids).map((p) => this.studio.again(p)))
  }
  /** After what is being saved: an editor that opens again at once would go on from the old ones. */
  async strokes(id: string): Promise<{ strokes: Stroke[] }> {
    const p = this.studio.get(id)
    return p.alone(async () => ({ strokes: p.saved.strokes }))
  }
  async paint(id: string, strokes: Stroke[]) {
    const p = this.ready(id)
    if (p.kind === 'photo' && !p.facts.cut) throw new Refused('The background of this photo was not removed.')
    await this.studio.setStrokes(p, strokes)
    await this.projects.touch(p.saved.project)
    return p.public()
  }

  async extras(id: string): Promise<Extra[]> {
    const p = this.studio.get(id)
    return p.alone(async () => p.saved.extras ?? [])
  }
  async setExtras(id: string, extras: Extra[]) {
    const p = this.studio.get(id)
    await this.studio.setExtras(p, extras)
    await this.projects.touch(p.saved.project)
    return p.public()
  }

  // touching up: the page asks for each spot, and hands in all of them at the end
  heal = (p: Pixels, hole: Plane): Promise<Pixels> => this.pool.run('heal', p, hole)
  marksIn = (p: Pixels, area: Mark, more: number): Promise<Mark[]> => this.pool.run('marksIn', p, area, more)
  marksLike = (p: Pixels, sample: Mark, more: number): Promise<{ marks: Mark[]; all: number }> => this.pool.run('marksLike', p, sample, more)
  /** Without patches: how it came. */
  async touch(id: string, patches: Patch[] | null) {
    const p = this.ready(id)
    await this.studio.touch(p, patches)
    await this.projects.touch(p.saved.project)
    return p.public()
  }

  /** A picture to look at. */
  async view(what: string, id: string, size = 0): Promise<Blob> {
    if (what === 'sheet') {
      const s = this.sheets.get(id)
      return (await this.sheets.draw(s, this.sheets.filled(s)[0] ?? 1, 60, true)).png
    }
    let file: string
    if (what === 'thumb') file = 'thumb.png'
    else if (what === 'before') {
      file = 'input.png'
      for (const f of ['input_view.png', 'input_first.png', 'input_first_view.png']) if (await this.files.read(`pictures/${id}/${f}`)) file = f
    } else if (what === 'input') {
      const p = this.ready(id)
      if (p.facts.own_alpha) return p.alone(() => this.pool.run('current', id))
      file = 'input.png'
    } else if (what === 'preview') {
      await this.ready(id, 'sticker').show()
      file = 'preview.png'
    } else if (what === 'sticker') {
      const p = this.ready(id, 'sticker')
      // the outline keeps its millimetres
      return this.pool.run('sticker', id, p.content(), { ...p.settings, size_in: size }, Math.min(200, 1000 / size))
    } else if (what === 'look' || what === 'whole' || what === 'bare' || what === 'ground' || what === 'clean') {
      const p = this.ready(id, 'photo')
      return p.alone(() => this.pool.run('look', id, p.asked(), what, size))
    } else {
      this.ready(id)
      file = `editor_${what}.png`
    }
    const b = await this.files.read(`pictures/${this.studio.get(id).id}/${file}`)
    if (!b) throw new Refused('That picture is gone.')
    return new Blob([await bytes(b)], { type: 'image/png' }) // a copy: a file cannot be shown any more once it is written again
  }

  // ---------- sheets ----------

  listSheets = async (project: string): Promise<SheetBrief[]> => this.projects.sheetsOf(this.projects.get(project).id).map((s) => this.sheets.brief(s))
  sheet = (id: string): Promise<Full> => this.sheets.full(this.sheets.get(id))
  async newSheet(project: string, ids: string[], paper: 'letter' | 'a4') {
    const q = this.projects.get(project)
    const s = await this.sheets.create(ids, paper, q.id)
    if (!this.projects.all.has(q.id)) {
      await this.sheets.remove(s)
      throw new Refused('That project is gone.')
    }
    await this.projects.touch(q.id)
    return this.sheets.full(s)
  }
  async changeSheet(id: string, body: SheetChange) {
    const s = this.sheets.get(id)
    await this.sheets.update(s, body)
    await this.projects.touch(s.project)
    return this.sheets.full(s)
  }
  async addToSheet(id: string, ids: string[], size_in: number) {
    const s = this.sheets.get(id)
    await this.sheets.add(s, ids, size_in)
    return this.sheets.full(s)
  }
  async arrange(id: string, mode: 'keep' | 'size' | 'fit', size_in: number) {
    const s = this.sheets.get(id)
    await this.sheets.arrange(s, mode, size_in)
    return this.sheets.full(s)
  }
  async removeSheet(id: string) {
    await this.sheets.remove(this.sheets.get(id))
  }

  // ---------- files for the user ----------

  private finished = (project: string, kind: Kind) => this.studio.of(project).filter((p) => p.kind === kind && p.ready && (kind === 'photo' || p.facts.content))

  /** A few at a time: each one is large in memory. What is deleted or emptied meanwhile is left out. */
  private async *files_(jobs: (() => Promise<Entry[]>)[], one: () => void, folder = ''): AsyncIterable<Entry> {
    const busy: Promise<Entry[]>[] = []
    const todo = [...jobs]
    while (todo.length || busy.length) {
      while (todo.length && busy.length < 3) {
        const job = todo.shift()!().catch((e) => {
          if (e instanceof Refused) return []
          throw e
        }).finally(one)
        job.catch(() => {}) // when the one before it fails, or all are cancelled, nobody waits for this one
        busy.push(job)
      }
      for (const [name, data] of await busy.shift()!) yield [folder + name, data]
    }
  }

  private async page(s: Sheet, n: number, svg: boolean, name = s.name): Promise<Entry[]> {
    const p = await this.sheets.draw(s, n, DPI, false, svg)
    if (s.pages > 1) name = `${name} page ${n}`
    return [[`${name}.png`, p.png], ...(p.svg ? ([[`${name}.svg`, p.svg]] as Entry[]) : [])]
  }

  async download(id: string): Promise<Made> {
    return made(...(await this.ready(id).made())[0]!)
  }
  async cutLine(id: string): Promise<Made> {
    return made(...(await this.ready(id, 'sticker').made(true, false))[0]!)
  }
  async downloadSome(project: string, kind: Kind, svg: boolean, ids: string[] | null, step: Step = () => {}): Promise<Made> {
    const q = this.projects.get(project)
    const chosen = this.finished(project, kind).filter((p) => !ids || ids.includes(p.id))
    if (!chosen.length) throw new Refused('No picture is ready yet.')
    return made(`${q.name} ${kind}s.zip`, await zip(this.files_(chosen.map((p) => () => p.made(svg)), counting(chosen.length, step))))
  }
  /** One page without a cut line is a PNG; anything more is a zip. */
  async downloadSheet(id: string, svg: boolean, step: Step = () => {}): Promise<Made> {
    const s = this.sheets.get(id)
    const pages = this.sheets.filled(s)
    if (!pages.length) throw new Refused('There is nothing on this sheet yet.')
    if (pages.length === 1 && !svg) return made(...(await this.page(s, pages[0]!, false))[0]!)
    return made(`${s.name}.zip`, await zip(this.files_(pages.map((n) => () => this.page(s, n, svg)), counting(pages.length, step))))
  }
  /** Everything that is finished, in a folder for each kind. */
  async downloadProject(id: string, svg: boolean, step: Step = () => {}): Promise<Made> {
    const q: Project = this.projects.get(id)
    const taken: string[] = []
    const pages = this.projects.sheetsOf(id).flatMap((s) => {
      const name = freeName(s.name, taken) // two sheets may have the same name
      taken.push(name)
      return this.sheets.filled(s).map((n) => () => this.page(s, n, svg, name))
    })
    const some = (kind: Kind) => this.finished(id, kind).map((p) => () => p.made(svg))
    const [stickers, photos] = [some('sticker'), some('photo')]
    const count = stickers.length + photos.length + pages.length
    if (!count) throw new Refused('Nothing is finished in this project yet.')
    const one = counting(count, step)
    const all = this.files_.bind(this)
    async function* folders() {
      yield* all(stickers, one, 'Stickers/')
      yield* all(photos, one, 'Photos/')
      yield* all(pages, one, 'Sheets/')
    }
    return made(`${q.name}.zip`, await zip(folders()))
  }

  async saveBackup(step: Step = () => {}): Promise<Made> {
    if (!this.projects.all.size) throw new Refused('There is nothing to save yet.')
    const day = new Date().toLocaleDateString('sv') // year-month-day
    return made(`Cutout Studio backup ${day}.zip`, await backup.save(this.studio, counting(this.studio.pictures.size, step)))
  }
  /** Comes back with the number of projects. */
  async openBackup(file: Blob, step: Step = () => {}): Promise<number> {
    const files = await unzip(file)
    const running = this.studio.go
    const n = await backup.open(files, this.studio, this.sheets, this.projects, step)
    this.allow(running)
    return n
  }
}
