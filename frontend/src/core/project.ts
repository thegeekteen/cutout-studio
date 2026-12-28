import type { Change, PhotoSettings, Project as Public, Settings } from '../types'
import { Refused } from './files'
import type { Kind } from './jobs'
import type { Sheets } from './sheet'
import { cleanName, DEFAULTS, freeName, lasting, newId, now, type Picture, type Studio } from './studio'

// Projects: the folder around a job, with its own stickers, sheets, photos and settings for new pictures.
//
// Pictures and sheets only carry the id of their project. Their files stay where they are, so moving one to
// another project is a small change.

export const FIRST = 'first' // gets everything from before there were projects

export interface Project {
  id: string
  name: string
  added: number
  used: number
  defaults: { sticker: Settings; photo: PhotoSettings }
}

export class Projects {
  all = new Map<string, Project>()

  constructor(private studio: Studio, private sheets: Sheets) {}

  async load() {
    for (const f of await this.studio.files.list('projects')) {
      const q = (await this.studio.json(`projects/${f}`)) as Project | null
      if (!q?.id || !q.name) continue
      this.all.set(q.id, {
        id: q.id, name: q.name, added: q.added ?? now(), used: q.used ?? now(),
        defaults: { sticker: { ...DEFAULTS.sticker, ...q.defaults?.sticker }, photo: { ...DEFAULTS.photo, ...q.defaults?.photo } },
      })
    }
    await this.adopt()
  }

  /** Nothing may be out of sight: what has no project, or a lost one, gets it here. */
  async adopt() {
    for (const p of this.studio.pictures.values()) {
      if (!p.saved.project) {
        p.saved.project = FIRST
        await p.save()
      }
      await this.found(p.saved.project)
    }
    for (const s of this.sheets.all.values()) {
      if (!s.project) {
        s.project = FIRST
        await this.sheets.save(s)
      }
      await this.found(s.project)
    }
  }
  private async found(id: string) {
    if (!this.all.has(id)) await this.make(id, id === FIRST ? 'My first project' : 'Found pictures')
  }

  get(id: string): Project {
    const q = this.all.get(id)
    if (!q) throw new Refused('That project is gone.')
    return q
  }

  private async save(q: Project) {
    const path = `projects/${q.id}.json`
    if (this.all.has(q.id)) await this.studio.files.write(path, JSON.stringify(q))
    if (!this.all.has(q.id)) await this.studio.files.remove(path) // deleted meanwhile
  }

  private free = (name: string, but?: Project) => freeName(cleanName(name, 'project'), [...this.all.values()].filter((q) => q !== but).map((q) => q.name))

  async make(id: string, name: string, defaults = this.studio.defaults): Promise<Project> {
    const q: Project = { id, name: this.free(name), added: now(), used: now(), defaults: structuredClone(defaults) }
    this.all.set(id, q)
    await this.save(q)
    return q
  }
  create = (name: string) => this.make(newId(), name)

  async rename(q: Project, name: string) {
    q.name = this.free(name, q)
    await this.touch(q.id)
  }

  /** The list shows what was worked on last first. */
  async touch(id: string | null) {
    const q = id && this.all.get(id)
    if (!q) return
    q.used = Math.max(now(), q.used + 1e-6)
    await this.save(q)
  }

  /** New pictures in this project, and the next new project, start with these too. */
  async setSome(q: Project, kind: Kind, pictures: Picture[], change: Change) {
    Object.assign(q.defaults[kind], lasting(kind, change))
    await this.touch(q.id)
    await this.studio.remember(kind, change)
    await this.studio.setSome(pictures, change)
  }

  sheetsOf = (id: string) => [...this.sheets.all.values()].filter((s) => s.project === id).sort((a, b) => a.added - b.added)

  /** With everything in it. Its file goes last: stopped halfway, the rest is still there to delete. */
  async remove(q: Project) {
    this.all.delete(q.id)
    const pictures = this.studio.remove(this.studio.of(q.id))
    for (const s of this.sheetsOf(q.id)) await this.sheets.remove(s)
    void pictures.then(() => this.studio.files.remove(`projects/${q.id}.json`))
  }

  /** Into this project. They leave the sheets of the old one, see Sheets.picture. */
  async move(q: Project, pictures: Picture[]) {
    for (const p of pictures.sort((a, b) => a.saved.added - b.saved.added)) if (p.saved.project !== q.id) await this.studio.move(p, q.id)
    await this.touch(q.id)
  }

  async duplicate(q: Project): Promise<Project> {
    const id = newId()
    const pictures = this.studio.of(q.id)
    const tried = await Promise.allSettled(pictures.map((p) => this.studio.copyOf(p, id)))
    const copies = tried.map((t) => (t.status === 'fulfilled' ? t.value : null))
    try {
      const wrong = tried.find((t) => t.status === 'rejected')
      if (wrong) throw wrong.reason
      this.get(q.id)
      const made = await this.make(id, `${q.name} copy`, q.defaults)
      const ids = new Map<string, string>()
      for (const [n, c] of copies.entries()) {
        if (!c) continue
        await this.studio.keep(c)
        ids.set(pictures[n]!.id, c.id)
      }
      for (const s of this.sheetsOf(q.id)) await this.sheets.copy(s, id, ids)
      return made
    } catch (e) {
      const made = this.all.get(id)
      if (made) await this.remove(made)
      for (const c of copies) if (c) await this.studio.files.remove(`pictures/${c.id}`)
      if (e instanceof Refused) throw e
      console.warn(`copying ${q.name} failed`, e)
      throw new Refused('The copy did not work. Nothing was changed.', { cause: e })
    }
  }

  // ---------- for the user ----------

  public(q: Project): Public {
    const pictures = this.studio.of(q.id)
    const count = (test: (p: Picture) => boolean) => pictures.filter(test).length
    return {
      id: q.id, name: q.name,
      stickers: count((p) => p.kind === 'sticker'), photos: count((p) => p.kind === 'photo'), sheets: this.sheetsOf(q.id).length,
      ready: count((p) => p.ready), busy: count((p) => p.saved.status === 'queued' || p.saved.status === 'processing'),
      faces: pictures.slice(0, 4).map((p) => ({ id: p.id, kind: p.kind, status: p.saved.status, revision: p.saved.revision })),
    }
  }
  listing = () => [...this.all.values()].sort((a, b) => b.used - a.used).map((q) => this.public(q))
}
