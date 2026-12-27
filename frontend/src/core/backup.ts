import { Refused } from './files'
import { FIRST, type Projects } from './project'
import type { Sheet, Sheets } from './sheet'
import { newId, type Saved, type Studio } from './studio'
import { type Entry, zip } from './zip'

// All projects in one zip, with the same folders as in the browser's storage. The first version of this app
// kept its `data` folder the same way, so that one can be opened too.

export async function* everything(studio: Studio): AsyncIterable<Entry> {
  for (const folder of ['projects', 'sheets'])
    for (const f of await studio.files.list(folder)) {
      const b = await studio.files.read(`${folder}/${f}`)
      if (b) yield [`${folder}/${f}`, b]
    }
  for (const p of [...studio.pictures.values()]) {
    // together, so that it is all of one moment
    const all = await p.alone(async () => Promise.all((await studio.files.list(`pictures/${p.id}`)).map(async (f) => [p.file(f), await studio.files.read(p.file(f))] as const)))
    for (const [path, b] of all) if (b && !p.deleted) yield [path, b]
  }
}
export const save = (studio: Studio) => zip(everything(studio))

/** Puts everything next to what is there already: it all gets new names inside, so nothing is replaced. */
export async function open(files: Map<string, () => Promise<Blob>>, studio: Studio, sheets: Sheets, projects: Projects, step: (f: number) => void) {
  const found = new Map<string, () => Promise<Blob>>()
  for (const [path, get] of files) {
    const inside = /(?:^|\/)((?:projects|sheets)\/[\w-]+\.json|pictures\/[\w-]+\/[\w.-]+)$/.exec(path)
    if (inside) found.set(inside[1]!, get)
  }
  const json = async <T>(path: string): Promise<T | null> => {
    try {
      return JSON.parse(await (await found.get(path)!()).text()) as T
    } catch {
      return null
    }
  }
  const folders = new Map<string, string[]>()
  for (const path of found.keys()) {
    const [kind, id, name] = path.split('/') as [string, string, string]
    if (kind === 'pictures') folders.set(id, [...(folders.get(id) ?? []), name])
  }
  if (![...folders.values()].some((n) => n.includes('picture.json')) && ![...found.keys()].some((p) => p.startsWith('projects/')))
    throw new Refused('There are no projects in this backup.')

  const ids = new Map<string, string>()
  const now = (old: string) => ids.get(old) ?? ids.set(old, newId()).get(old)!
  const made: string[] = []
  const pictures: string[] = []
  const project = async (old: string | null | undefined) => {
    const id = now(old || FIRST)
    if (projects.all.has(id)) return id
    const q = await json<{ name?: string; defaults?: typeof studio.defaults }>(`projects/${old}.json`)
    const own = { sticker: { ...studio.defaults.sticker, ...q?.defaults?.sticker }, photo: { ...studio.defaults.photo, ...q?.defaults?.photo } }
    await projects.make(id, q?.name || (old && old !== FIRST ? 'Found pictures' : 'My first project'), own)
    made.push(id)
    return id
  }
  try {
    for (const path of found.keys()) if (path.startsWith('projects/')) await project(path.slice(9, -5))
    let n = 0
    for (const [old, names] of folders) {
      step(n++ / folders.size)
      const saved = await json<Saved>(`pictures/${old}/picture.json`)
      if (!saved?.facts?.input || !names.includes('input.png')) continue
      const id = now(old)
      const home = await project(saved.project)
      for (const f of names) if (f !== 'picture.json') await studio.files.write(`pictures/${id}/${f}`, await found.get(`pictures/${old}/${f}`)!())
      await studio.files.write(`pictures/${id}/picture.json`, JSON.stringify({ ...saved, id, project: home }))
      pictures.push(id)
    }
    for (const path of found.keys()) {
      if (!path.startsWith('sheets/')) continue
      const s = await json<Sheet>(path)
      if (!s || !Array.isArray(s.items)) continue
      const id = newId()
      const items = s.items.filter((i) => ids.has(i.picture)).map((i) => ({ ...i, picture: ids.get(i.picture)! }))
      await studio.files.write(`sheets/${id}.json`, JSON.stringify({ ...s, id, project: await project(s.project), items }))
    }
  } catch (e) {
    // half a backup would be confusing
    for (const id of ids.values()) await studio.files.remove(`pictures/${id}`)
    for (const id of made) {
      const q = projects.all.get(id)
      if (q) await projects.remove(q)
    }
    throw e
  }
  await studio.loadPictures(pictures)
  await sheets.load()
  return made.length
}
