import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { api, image, sheetImage, type Box, type Change, type Extra, type Frame, type Health, type Kind, type Listing, type Options, type Patch, type Photo, type PhotoSettings, type Picture, type Project, type SheetBrief, type Sticker, type Watch } from './api'
import { lasting, passing } from './core/start'
import { isPdf, openPdf, type Look, type Pdf } from './pdf'

export const state = reactive({
  projects: null as Project[] | null,
  project: '', // the open one; pictures, sheets and defaults are only of this one
  pictures: [] as Picture[],
  sheets: [] as SheetBrief[],
  defaults: null as Listing['defaults'] | null,
  health: null as Health | null,
  options: null as Options | null,
  uploading: 0,
  notes: [] as { id: number; text: string }[],
})

export const unit = ref<'in' | 'cm'>(localStorage.getItem('unit') === 'cm' ? 'cm' : 'in')
watch(unit, (u) => localStorage.setItem('unit', u))

/** Finished stickers: what can go on a sheet. */
export const ready = computed(() => state.pictures.filter((p): p is Sticker => p.kind === 'sticker' && p.status === 'ready'))
export const waiting = computed(() => state.pictures.filter((p) => p.status === 'queued' || p.status === 'processing'))

export const svgToo = ref(localStorage.getItem('svg') === '1')
watch(svgToo, (v) => localStorage.setItem('svg', v ? '1' : '0'))

// ---------- a question in a dialog ----------

interface Question { title: string; text: string; yes: string; no: string; images?: string[]; calm?: boolean }
export const question = ref<Question | null>(null)
let settle: (yes: boolean) => void = () => {}
export function ask(q: Question) {
  settle(false)
  question.value = q
  return new Promise<boolean>((done) => (settle = done))
}
export function answer(yes: boolean) {
  question.value = null
  settle(yes)
}

let noteId = 0
export function note(text: string) {
  if (state.notes.some((n) => n.text === text)) return
  state.notes.push({ id: ++noteId, text })
}
export function dismiss(id: number) {
  state.notes = state.notes.filter((n) => n.id !== id)
}

/** Runs something that talks to the worker and shows what went wrong, if anything. */
export async function attempt<T>(job: () => Promise<T>): Promise<T | undefined> {
  try {
    return await job()
  } catch (e) {
    note((e as Error).message)
  }
}

/** Files for the user that are being made. */
export const making = ref<{ id: number; at: number | null; cancel: () => void }[]>([])
/** How far the slowest of them is, 0 to 1. Null when there is nothing to count. */
export const made = computed(() => {
  const all = making.value.flatMap((m) => m.at ?? [])
  return all.length ? Math.min(...all) : null
})
let makingId = 0
export async function get(job: (w: Watch) => Promise<void>) {
  const id = ++makingId
  const stop = new AbortController()
  making.value.push({ id, at: null, cancel: () => stop.abort() })
  const step = (f: number) => { making.value.find((m) => m.id === id)!.at = f }
  await attempt(() => job({ step, stop: stop.signal }).catch((e) => { if (!stop.signal.aborted) throw e }))
  making.value = making.value.filter((m) => m.id !== id)
}

/** Editors with changes that are not kept yet: the browser asks before it closes the page. */
export const unsaved = reactive(new Set<string>())

export function put(p: Picture) {
  if (p.project !== state.project) return // another one was opened meanwhile
  const old = state.pictures.find((q) => q.id === p.id)
  if (gone.has(p.id)) return
  if (!old) {
    state.pictures.push(p)
    state.pictures.sort((a, b) => a.added - b.added) // several are added at once, and a later one can be done first
  } else if (p.revision >= old.revision) Object.assign(old, p)
}

// A list that was made before our last change would briefly undo it on screen.
let edits = 0
let pending = 0
export async function edit<T>(job: () => Promise<T>, done: (r: T) => void) {
  edits++
  pending++
  const r = await attempt(job)
  pending--
  edits++
  if (r !== undefined) done(r)
}

const gone = new Set<string>() // removed here; the worker may not know yet

function take(l: Listing) {
  const old = new Map(state.pictures.map((p) => [p.id, p]))
  state.pictures = l.pictures.filter((p) => !gone.has(p.id)).map((p) => {
    const same = old.get(p.id)
    return same ? Object.assign(same, p) : p
  })
  state.defaults = l.defaults
}

let lost = false
let timer = 0
let round = 0
async function poll() {
  const mine = ++round
  clearTimeout(timer)
  const project = state.project
  try {
    const before = edits
    if (!state.health?.ready) state.health = await api.health()
    state.options ??= await api.options()
    const projects = await api.projects()
    const there = projects.some((q) => q.id === project)
    const lists = there ? await Promise.all([api.list(project), api.sheets(project)]) : null
    if (mine !== round) return
    if (before === edits && !pending) {
      state.projects = projects
      if (lists) {
        take(lists[0])
        state.sheets = lists[1]
      } else if (project) {
        note('That project is gone.')
        location.hash = ''
      }
    }
    if (lost) state.notes = []
    lost = false
  } catch (e) {
    if (mine !== round) return
    if (!lost) note((e as Error).message)
    lost = true
    state.health = null
  }
  const working = waiting.value.length || state.projects?.some((q) => q.busy)
  const busy = working || !state.health?.ready || lost
  if (!working && state.health) api.health().then((h) => (state.health = h), () => {})
  timer = window.setTimeout(poll, busy ? 700 : 8000)
}

/** Opens a project, or none ('' = the list of projects). */
export function enter(project: string) {
  state.project = project
  state.pictures = []
  state.sheets = []
  state.defaults = null
  beforehand.value = {}
  chosen.value = new Set()
  poll()
}

/** Ticked on the main page. What was just added is ticked, so that its settings are one click away. */
export const chosen = ref(new Set<string>())

/** What was chosen for the photos that come next. It is not kept: after leaving the project, photos start as they came again. */
export const beforehand = ref<Partial<PhotoSettings>>({})

/** The dialog that asks which pages of a PDF to add, and how to draw them. */
export const picking = shallowRef<{ pdf: Pdf; kind: Kind } | null>(null)
interface Pages { pages: number[]; look: Look }
let settlePages: (answer?: Pages) => void = () => {}
/** Without an answer: none of them. */
export function answerPages(answer?: Pages) {
  picking.value = null
  settlePages(answer)
}
function askPages(pdf: Pdf, kind: Kind) {
  picking.value = { pdf, kind }
  return new Promise<Pages | undefined>((done) => (settlePages = done))
}

/** Pictures, and the pages of PDFs. */
export async function addFiles(files: Iterable<File>, kind: Kind, project = state.project) {
  const all = [...files]
  if (!state.uploading) chosen.value = new Set()
  const pdfs = all.filter(isPdf)
  const start = kind === 'photo' && project === state.project ? { ...beforehand.value } : {}
  await Promise.all([
    addEach(all.filter((f) => !isPdf(f)), kind, project, start),
    ...pdfs.map(async (f) => {
      const mine = reading.then(() => pagesOf(f, kind))
      reading = mine
      const from = await mine
      if (!from) return
      const { pdf, answer } = from
      if (answer) await addEach(answer.pages.map((n) => () => pdf.page(n, answer.look)), kind, project, start)
      await attempt(pdf.close)
    }),
  ])
}

let reading: Promise<unknown> = Promise.resolve() // one PDF after another, so there is only one dialog
async function pagesOf(file: File, kind: Kind): Promise<{ pdf: Pdf; answer?: Pages } | undefined> {
  state.uploading++
  const pdf = await attempt(() => openPdf(file))
  state.uploading--
  return pdf && { pdf, answer: await askPages(pdf, kind) }
}

/** Adds these, some of which may still have to be made. */
async function addEach(queue: (File | (() => Promise<File>))[], kind: Kind, project: string, start: Change) {
  state.uploading += queue.length
  const send = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const file = f instanceof File ? f : await attempt(f)
      if (file) await edit(() => api.add(file, kind, project, start), (r) => {
        r.pictures.forEach(put)
        if (project === state.project) chosen.value = new Set([...chosen.value, ...r.pictures.map((p) => p.id)])
        r.rejected.forEach((x) => note(`${x.name}: ${x.reason}`))
      })
      state.uploading--
    }
  }
  await Promise.all([send(), send(), send()])
}

// While one settings request is on its way, further changes are gathered and sent together after it.
const gathered = new Map<string, Change>()
async function gather<T>(key: string, s: Change, job: (s: Change) => Promise<T>, done: (r: T) => void) {
  const more = gathered.get(key)
  if (more) return void Object.assign(more, s)
  for (let next = { ...s }; Object.keys(next).length; next = gathered.get(key)!) {
    gathered.set(key, {})
    await edit(() => job(next), (r) => { if (!Object.keys(gathered.get(key)!).length) done(r) })
  }
  gathered.delete(key)
}
/** A panel sends its last change when it leaves the screen, and another project can be open by then: so it says which one it means. */
export function changeSome(project: string, kind: Kind, ids: string[], s: Change) {
  return gather(`${project} ${kind} ${ids}`, s, (c) => api.changeSome(project, kind, ids, c), (l) => { if (project === state.project) take(l) })
}
/** For the pictures that are added next. Those that are there already stay as they are. */
export function changeNew(project: string, kind: Kind, s: Change) {
  if (project === state.project) Object.assign(beforehand.value, passing(kind, s))
  const kept = lasting(kind, s)
  if (Object.keys(kept).length) void changeSome(project, kind, [], kept)
}
export const change = (id: string, s: Change) => gather(id, s, (c) => api.change(id, { settings: c }), put)
/** Which part of a photo is kept; null for all of it. */
export async function setFrame(id: string, frame: Frame | null): Promise<boolean> {
  let ok = false
  await edit(() => api.change(id, { frame }), (p) => { put(p); ok = true })
  return ok
}
export const autoLight = (ids: string[]) => edit(() => api.autoLight(ids), (l) => l.forEach(put))
export async function setExtras(id: string, extras: Extra[]): Promise<boolean> {
  let ok = false
  await edit(() => api.setExtras(id, extras), (p) => { put(p); ok = true })
  return ok
}
/** A picture to put behind these photos. */
export const setBack = async (ids: string[], from: File | string) => {
  await edit(() => api.setBack(ids, from), (l) => l.forEach(put))
  poll()
}
export const rename = (id: string, name: string) => edit(() => api.change(id, { name }), put)
export const nothingMissing = (id: string) => edit(() => api.change(id, { nothing_missing: true }), put)
export const notMissing = (id: string, box: Box) => edit(() => api.change(id, { not_missing: [...box] }), put)
/** Puts filled spots into a picture, or without any puts back how it came. Everything is then made again. */
export async function touch(id: string, patches: Patch[] | null): Promise<boolean> {
  let ok = false
  await edit(() => api.touch(id, patches), (p) => { put(p); ok = true })
  poll()
  return ok
}
export const retry = (id: string) => edit(() => api.retry(id), put)

/** The settings of one picture for all others of its kind. */
export async function useForAll(p: Picture) {
  const all = state.pictures.filter((q) => q.kind === p.kind)
  const yes = await ask({
    title: `Use these settings for all ${all.length} ${p.kind}s?`, text: `This replaces what you chose for the other ${p.kind}s.`,
    yes: 'Use for all', no: 'Cancel', calm: true,
  })
  if (!yes) return
  if (p.kind === 'photo' && p.settings.background === 'picture') await setBack(all.filter((q) => q !== p).map((q) => q.id), p.id)
  changeSome(p.project, p.kind, all.map((q) => q.id), { ...p.settings })
}

export async function makeSticker(p: Photo): Promise<boolean> {
  const s = await attempt(() => api.makeSticker(p.id))
  if (!s) return false
  edits++
  put(s)
  if (s.project === state.project) chosen.value = new Set([s.id])
  return true
}

/** Makes a sticker of each group of parts, and ticks them. */
export async function split(p: Sticker, revision: number, lines: [number, number][][], groups: number[][]): Promise<boolean> {
  let ok = false
  await edit(() => api.split(p.id, revision, lines, groups), (r) => {
    r.pictures.forEach(put)
    if (p.project === state.project) chosen.value = new Set(r.pictures.map((q) => q.id))
    r.rejected.forEach((x) => note(`${x.name}: ${x.reason}`))
    ok = r.pictures.length > 0
  })
  poll() // follows the new ones through the queue
  return ok
}

/** The names of the sheets that use any of these. */
export const sheetsWith = (pictures: Picture[]) =>
  state.sheets.filter((s) => s.pictures.some((id) => pictures.some((p) => p.id === id))).map((s) => s.name)

/** Asks first, then takes them off the screen at once. */
export async function remove(pictures: Picture[]): Promise<boolean> {
  const n = pictures.length
  if (!n) return false
  const unfinished = pictures.filter((p) => p.fresh && p.status !== 'failed').length
  const cancel = unfinished === n
  const sheets = sheetsWith(pictures)
  const yes = await ask({
    title: cancel ? (n === 1 ? `Cancel ${pictures[0]!.name}?` : `Cancel ${n} pictures?`) : n === 1 ? `Remove ${pictures[0]!.name}?` : `Remove ${n} pictures?`,
    text: cancel
      ? `${n === 1 ? 'It leaves' : 'They leave'} the list unfinished. Everything else stays.`
      : `The result and any brush work are deleted. Your original ${n === 1 ? 'file is' : 'files are'} not touched.${sheets.length ? ` ${n === 1 ? 'It also disappears' : 'They also disappear'} from ${sheets.join(', ')}.` : ''}`,
    yes: cancel ? (n === 1 ? 'Cancel it' : 'Cancel them') : 'Remove',
    no: cancel ? 'Keep going' : 'Keep',
    images: pictures.map((p) => image(p, 'thumb')),
  })
  if (!yes) return false
  const ids = pictures.map((p) => p.id)
  edits++
  ids.forEach((id) => gone.add(id))
  state.pictures = state.pictures.filter((p) => !gone.has(p.id))
  const ok = await attempt(() => api.remove(ids).then(() => true))
  if (!ok) ids.forEach((id) => gone.delete(id))
  return true
}

export async function newSheet(ids: string[]): Promise<string | undefined> {
  const s = await attempt(() => api.newSheet(state.project, ids, state.defaults?.sticker.paper ?? 'letter'))
  if (s) seenSheet(s)
  return s?.id
}

/** Keeps the list on the main page in step with the editor. */
export function seenSheet(s: SheetBrief) {
  if (s.project !== state.project) return
  edits++
  const { id, project, name, pages, count, revision, pictures } = s
  const brief = { id, project, name, pages, count, revision, pictures }
  const i = state.sheets.findIndex((q) => q.id === id)
  if (i < 0) state.sheets.push(brief)
  else state.sheets[i] = brief
}

export const renameSheet = (id: string, name: string) => edit(() => api.changeSheet(id, { name }), seenSheet)

export async function removeSheet(s: SheetBrief): Promise<boolean> {
  const yes = await ask({
    title: `Delete ${s.name}?`, text: 'Only the sheet goes. The stickers on it stay in your list.',
    yes: 'Delete', no: 'Keep', images: [sheetImage(s)],
  })
  if (!yes) return false
  edits++
  state.sheets = state.sheets.filter((q) => q.id !== s.id)
  await attempt(() => api.removeSheet(s.id))
  return true
}

// ---------- projects ----------

/** The dialog for a new project is open, perhaps with files that go in there. */
export const naming = ref<{ files: File[] } | null>(null)
/** The dialog that asks where these pictures go. */
export const moving = ref<Picture[] | null>(null)
export const copying = ref(new Set<string>())

function seenProject(q: Project) {
  const old = state.projects?.find((o) => o.id === q.id)
  if (old) Object.assign(old, q)
  else state.projects?.unshift(q)
}

export async function newProject(name: string): Promise<Project | undefined> {
  let made: Project | undefined
  await edit(() => api.newProject(name.trim() || 'New project'), (q) => seenProject((made = q)))
  void navigator.storage?.persist?.() // asks the browser not to clear this by itself
  poll() // the models may be on their way now
  return made
}
export const renameProject = (id: string, name: string) => edit(() => api.renameProject(id, name), seenProject)

export async function duplicate(q: Project): Promise<Project | undefined> {
  if (copying.value.has(q.id)) return
  copying.value.add(q.id)
  const copy = await attempt(() => api.duplicate(q.id))
  copying.value.delete(q.id)
  if (!copy) return
  edits++
  seenProject(copy)
  return copy
}

export async function removeProject(q: Project): Promise<boolean> {
  const inside = contents(q)
  const yes = await ask({
    title: `Delete ${q.name}?`,
    text: inside
      ? `This deletes everything in it: ${inside}, with all brush work. Your original files are not touched.`
      : 'There is nothing in it.',
    yes: 'Delete', no: 'Keep', images: q.faces.map((p) => image(p, 'thumb')),
  })
  if (!yes) return false
  let ok = false
  await edit(() => api.removeProject(q.id).then(() => true), () => {
    ok = true
    state.projects = state.projects?.filter((o) => o.id !== q.id) ?? null
  })
  return ok
}

export async function moveTo(pictures: Picture[], to: string): Promise<boolean> {
  const ids = new Set(pictures.map((p) => p.id))
  let ok = false
  await edit(() => api.move([...ids], to), (q) => {
    ok = true
    seenProject(q)
    state.pictures = state.pictures.filter((p) => !ids.has(p.id))
    chosen.value = new Set()
  })
  poll() // the sheets they were on look different now
  return ok
}

// ---------- models, backup ----------

export async function choose(o: Partial<Options>) {
  await edit(() => api.choose({ ...state.options!, ...o }), (r) => (state.options = r))
  poll()
}
/** Once more from the start, with the models chosen now. */
export async function doAgain(pictures: Picture[]) {
  await attempt(() => api.again(pictures.map((p) => p.id)))
  poll()
}

/** How far opening a backup is, 0 to 1. */
export const opening = ref<number | null>(null)
export async function openBackup(zip?: File) {
  if (!zip || opening.value !== null) return
  opening.value = 0
  await edit(() => api.openBackup(zip, (f) => (opening.value = f)), () => {})
  opening.value = null
  poll()
}

// ---------- words ----------

const some = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : [])
export const contents = (q: Project) => [...some(q.stickers, 'sticker'), ...some(q.sheets, 'sheet'), ...some(q.photos, 'photo')].join(', ')

export const steps = { enlarging: 'Enlarging', removing_background: 'Removing background', cleaning_edges: 'Cleaning edges' }
export const PAPER = { letter: 'Letter', a4: 'A4' }
export const length = (inches: number) => (unit.value === 'in' ? inches : inches * 2.54).toFixed(unit.value === 'in' ? 2 : 1)
export const sizeText = (p: Picture) =>
  p.width_in === null ? 'Nothing left' : `${length(p.width_in)} × ${length(p.height_in!)} ${unit.value}`

export const pixels = ([w, h]: [number, number]) => `${w} × ${h} px`
/** How many times larger a photo really gets: large ones stop at a limit. */
export const growth = (p: Photo) => Math.round((p.whole[0] / p.input[0]) * 10) / 10
/** What is done to a photo, in a few words. */
export function done(p: Photo): string {
  const times = growth(p)
  const more = times === 1 ? 'Original quality' : times < p.settings.quality ? 'Better quality' : `${p.settings.quality}× quality`
  return more + { keep: '', remove: ', no background', color: ', plain background', blur: ', blurred background', picture: ', new background' }[p.settings.background]
}

export function warnings(p: Picture): string[] {
  if (p.status !== 'ready' || p.kind === 'photo') return []
  const w: string[] = []
  if (p.width_in === null) w.push('Everything is erased')
  if (p.fits_page === false) w.push(`Too big for ${PAPER[p.settings.paper]}`)
  if ((p.pieces ?? 0) > 1) w.push(`Cuts as ${p.pieces} pieces`)
  return w
}
