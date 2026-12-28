import type { PhotoSettings } from '~/types' // by name: the browser has another one

// What is open, and the talk with the workers. There is one of it for the whole page.

const state = reactive({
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

let noteId = 0
function note(text: string) {
  if (state.notes.some((n) => n.text === text)) return
  state.notes.push({ id: ++noteId, text })
}

function dismiss(id: number) {
  state.notes = state.notes.filter((n) => n.id !== id)
}

/** Runs something that talks to the worker and shows what went wrong, if anything. */
async function attempt<T>(job: () => Promise<T>): Promise<T | undefined> {
  try {
    return await job()
  } catch (e) {
    note((e as Error).message)
  }
}

/** Files for the user that are being made. */
const making = ref<{ id: number; at: number | null; cancel: () => void }[]>([])

/** How far the slowest of them is, 0 to 1. Null when there is nothing to count. */
const made = computed(() => {
  const all = making.value.flatMap((m) => m.at ?? [])
  return all.length ? Math.min(...all) : null
})

let makingId = 0
async function get(job: (w: Progress) => Promise<void>) {
  const id = ++makingId
  const stop = new AbortController()
  making.value.push({ id, at: null, cancel: () => stop.abort() })
  const step = (f: number) => { making.value.find((m) => m.id === id)!.at = f }
  await attempt(() => job({ step, stop: stop.signal }).catch((e) => { if (!stop.signal.aborted) throw e }))
  making.value = making.value.filter((m) => m.id !== id)
}

/** Editors with changes that are not kept yet: the browser asks before it closes the page. */
const unsaved = reactive(new Set<string>())

/** Ticked on the main page. What was just added is ticked, so that its settings are one click away. */
const chosen = ref(new Set<string>())

/** What was chosen for the photos that come next. It is not kept: after leaving the project, photos start as they came again. */
const beforehand = ref<Partial<PhotoSettings>>({})

const gone = new Set<string>() // removed here; the worker may not know yet
function put(p: Picture) {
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

/** Something was changed here without `edit`: a list that is on its way is old. */
const edited = () => { edits++ }
const pending = ref(0) // changes on their way
async function edit<T>(job: () => Promise<T>, done: (r: T) => void) {
  edits++
  pending.value++
  const r = await attempt(job)
  pending.value--
  edits++
  if (r !== undefined) done(r)
}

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
    if (before === edits && !pending.value) {
      state.projects = projects
      if (lists) {
        take(lists[0])
        state.sheets = lists[1]
      } else if (project) {
        note('That project is gone.')
        location.hash = '/'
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

const waiting = computed(() => state.pictures.filter((p) => p.status === 'queued' || p.status === 'processing'))

/** Opens a project, or none ('' = the list of projects). */
function enter(project: string) {
  state.project = project
  state.pictures = []
  state.sheets = []
  state.defaults = null
  beforehand.value = {}
  chosen.value = new Set()
  poll()
}

async function choose(o: Partial<Options>) {
  await edit(() => api.choose({ ...state.options!, ...o }), (r) => (state.options = r))
  poll()
}

const all = {
  state, note, dismiss, attempt, making, made, get, unsaved, pending, chosen, beforehand, gone, put, edit, edited, take, poll, waiting, enter, choose,
}
export const useStudio = () => all
