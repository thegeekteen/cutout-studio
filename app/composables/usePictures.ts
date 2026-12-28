import { lasting, passing } from '~/utils/core/start'

// What can be done to stickers and photos.

const { state, note, attempt, edit, put, take, poll, edited, gone, chosen, beforehand } = useStudio()
const { ask, askPages } = useDialogs()

/** Pictures, and the pages of PDFs. */
async function addFiles(files: Iterable<File>, kind: Kind, project = state.project) {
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
async function pagesOf(file: File, kind: Kind): Promise<{ pdf: Pdf; answer?: PageChoice } | undefined> {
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
function changeSome(project: string, kind: Kind, ids: string[], s: Change) {
  return gather(`${project} ${kind} ${ids}`, s, (c) => api.changeSome(project, kind, ids, c), (l) => { if (project === state.project) take(l) })
}

/** For the pictures that are added next. Those that are there already stay as they are. */
function changeNew(project: string, kind: Kind, s: Change) {
  if (project === state.project) Object.assign(beforehand.value, passing(kind, s))
  const kept = lasting(kind, s)
  if (Object.keys(kept).length) void changeSome(project, kind, [], kept)
}

const change = (id: string, s: Change) => gather(id, s, (c) => api.change(id, { settings: c }), put)

/** Which part of a photo is kept; null for all of it. */
async function setFrame(id: string, frame: Frame | null): Promise<boolean> {
  let ok = false
  await edit(() => api.change(id, { frame }), (p) => { put(p); ok = true })
  return ok
}

const autoLight = (ids: string[]) => edit(() => api.autoLight(ids), (l) => l.forEach(put))

async function setExtras(id: string, extras: Extra[]): Promise<boolean> {
  let ok = false
  await edit(() => api.setExtras(id, extras), (p) => { put(p); ok = true })
  return ok
}

/** A picture to put behind these photos. */
const setBack = async (ids: string[], from: File | string) => {
  await edit(() => api.setBack(ids, from), (l) => l.forEach(put))
  poll()
}

const rename = (id: string, name: string) => edit(() => api.change(id, { name }), put)
const nothingMissing = (id: string) => edit(() => api.change(id, { nothing_missing: true }), put)
const notMissing = (id: string, box: Box) => edit(() => api.change(id, { not_missing: [...box] }), put)

/** Puts filled spots into a picture, or without any puts back how it came. Everything is then made again. */
async function touch(id: string, patches: Patch[] | null): Promise<boolean> {
  let ok = false
  await edit(() => api.touch(id, patches), (p) => { put(p); ok = true })
  poll()
  return ok
}

/** Comes back when nothing is being made of it any more. */
const settled = (p: Picture) => new Promise<void>((done) => {
  const stop = watch(() => p.status, (s) => {
    if (s !== 'ready' && s !== 'failed') return
    done()
    void nextTick(() => stop())
  }, { immediate: true })
})

const retry = (id: string) => edit(() => api.retry(id), put)

/** The settings of one picture for all others of its kind. */
async function useForAll(p: Picture) {
  const all = state.pictures.filter((q) => q.kind === p.kind)
  const yes = await ask({
    title: `Use these settings for all ${all.length} ${p.kind}s?`, text: `This replaces what you chose for the other ${p.kind}s.`,
    yes: 'Use for all', no: 'Cancel', calm: true,
  })
  if (!yes) return
  if (p.kind === 'photo' && p.settings.background === 'picture') await setBack(all.filter((q) => q !== p).map((q) => q.id), p.id)
  changeSome(p.project, p.kind, all.map((q) => q.id), { ...p.settings })
}

async function makeSticker(p: Photo): Promise<boolean> {
  const s = await attempt(() => api.makeSticker(p.id))
  if (!s) return false
  edited()
  put(s)
  if (s.project === state.project) chosen.value = new Set([s.id])
  return true
}

/** Makes a sticker of each group of parts, and ticks them. */
async function split(p: Sticker, revision: number, lines: [number, number][][], groups: number[][]): Promise<boolean> {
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
const sheetsWith = (pictures: Picture[]) =>
  state.sheets.filter((s) => s.pictures.some((id) => pictures.some((p) => p.id === id))).map((s) => s.name)

/** Asks first, then takes them off the screen at once. */
async function remove(pictures: Picture[]): Promise<boolean> {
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
  edited()
  ids.forEach((id) => gone.add(id))
  state.pictures = state.pictures.filter((p) => !gone.has(p.id))
  const ok = await attempt(() => api.remove(ids).then(() => true))
  if (!ok) ids.forEach((id) => gone.delete(id))
  return true
}

/** Once more from the start, with the models chosen now. */
async function doAgain(pictures: Picture[]) {
  await attempt(() => api.again(pictures.map((p) => p.id)))
  poll()
}

const all = {
  addFiles, changeSome, changeNew, change, setFrame, autoLight, setExtras, setBack, rename, nothingMissing, notMissing, touch, settled, retry, useForAll,
  makeSticker, split, sheetsWith, remove, doAgain,
}
export const usePictures = () => all
