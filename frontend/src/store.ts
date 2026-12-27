import { computed, reactive, ref, watch } from 'vue'
import { api, type Health, type Listing, type Picture, type Settings } from './api'

export const state = reactive({
  pictures: [] as Picture[],
  defaults: null as Settings | null,
  health: null as Health | null,
  uploading: 0,
  notes: [] as { id: number; text: string }[],
})

export const unit = ref<'in' | 'cm'>(localStorage.getItem('unit') === 'cm' ? 'cm' : 'in')
watch(unit, (u) => localStorage.setItem('unit', u))

export const ready = computed(() => state.pictures.filter((p) => p.status === 'ready'))
export const waiting = computed(() => state.pictures.filter((p) => p.status === 'queued' || p.status === 'processing'))

let noteId = 0
export function note(text: string) {
  if (state.notes.some((n) => n.text === text)) return
  state.notes.push({ id: ++noteId, text })
}
export function dismiss(id: number) {
  state.notes = state.notes.filter((n) => n.id !== id)
}

/** Runs something that talks to the server and shows what went wrong, if anything. */
export async function attempt<T>(job: () => Promise<T>): Promise<T | undefined> {
  try {
    return await job()
  } catch (e) {
    note((e as Error).message)
  }
}

export function put(p: Picture) {
  const old = state.pictures.find((q) => q.id === p.id)
  if (!old) state.pictures.push(p)
  else if (p.revision >= old.revision) Object.assign(old, p)
}

// A list that left the server before our last change would briefly undo it on screen.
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

function take(l: Listing) {
  const old = new Map(state.pictures.map((p) => [p.id, p]))
  state.pictures = l.pictures.map((p) => {
    const same = old.get(p.id)
    return same ? Object.assign(same, p) : p
  })
  state.defaults = l.defaults
}

let lost = false
async function poll() {
  try {
    const before = edits
    if (!state.health?.ready) state.health = await api.health()
    const l = await api.list()
    if (before === edits && !pending) take(l)
    if (lost) state.notes = []
    lost = false
  } catch (e) {
    if (!lost) note((e as Error).message)
    lost = true
    state.health = null
  }
  const busy = waiting.value.length || !state.health?.ready || lost
  if (!waiting.value.length && state.health) api.health().then((h) => (state.health = h), () => {})
  setTimeout(poll, busy ? 1200 : 8000)
}
export const start = poll

export async function addFiles(files: Iterable<File>) {
  const queue = [...files]
  state.uploading += queue.length
  const send = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const file = f
      await edit(() => api.add(file), (r) => {
        r.pictures.forEach(put)
        r.rejected.forEach((x) => note(`${x.name}: ${x.reason}`))
      })
      state.uploading--
    }
  }
  await Promise.all([send(), send(), send()])
}

// While one settings request is on its way, further changes are gathered and sent together after it.
const gathered = new Map<string, Partial<Settings>>()
async function gather<T>(key: string, s: Partial<Settings>, job: (s: Partial<Settings>) => Promise<T>, done: (r: T) => void) {
  const more = gathered.get(key)
  if (more) return void Object.assign(more, s)
  for (let next = { ...s }; Object.keys(next).length; next = gathered.get(key)!) {
    gathered.set(key, {})
    await edit(() => job(next), (r) => { if (!Object.keys(gathered.get(key)!).length) done(r) })
  }
  gathered.delete(key)
}
export const changeAll = (s: Partial<Settings>) => gather('all', s, api.changeAll, take)
export const change = (id: string, s: Partial<Settings>) => gather(id, s, (c) => api.change(id, { settings: c }), put)
export const rename = (id: string, name: string) => edit(() => api.change(id, { name }), put)
export const nothingMissing = (id: string) => edit(() => api.change(id, { nothing_missing: true }), put)
export const retry = (id: string) => edit(() => api.retry(id), put)
export const remove = (id: string) =>
  edit(() => api.remove(id), () => (state.pictures = state.pictures.filter((p) => p.id !== id)))
export const removeAll = () => edit(api.removeAll, () => (state.pictures = []))

// ---------- words ----------

export const PAPER = { letter: 'Letter', a4: 'A4' }
export const length = (inches: number) => (unit.value === 'in' ? inches : inches * 2.54).toFixed(unit.value === 'in' ? 2 : 1)
export const sizeText = (p: Picture) =>
  p.width_in === null ? 'Nothing left' : `${length(p.width_in)} × ${length(p.height_in!)} ${unit.value}`

export function warnings(p: Picture): string[] {
  if (p.status !== 'ready') return []
  const w: string[] = []
  if (p.width_in === null) w.push('Everything is erased')
  if (p.fits_page === false) w.push(`Too big for ${PAPER[p.settings.paper]}`)
  if ((p.pieces ?? 0) > 1) w.push(`Cuts as ${p.pieces} pieces`)
  return w
}
