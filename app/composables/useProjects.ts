// What can be done to projects.

const { state, attempt, edit, edited, poll, chosen } = useStudio()
const { ask } = useDialogs()

const copying = ref(new Set<string>())

function seenProject(q: Project) {
  const old = state.projects?.find((o) => o.id === q.id)
  if (old) Object.assign(old, q)
  else state.projects?.unshift(q)
}

async function newProject(name: string): Promise<Project | undefined> {
  let made: Project | undefined
  await edit(() => api.newProject(name.trim() || 'New project'), (q) => seenProject((made = q)))
  void navigator.storage?.persist?.() // asks the browser not to clear this by itself
  poll() // the models may be on their way now
  return made
}

const renameProject = (id: string, name: string) => edit(() => api.renameProject(id, name), seenProject)

async function duplicate(q: Project): Promise<Project | undefined> {
  if (copying.value.has(q.id)) return
  copying.value.add(q.id)
  const copy = await attempt(() => api.duplicate(q.id))
  copying.value.delete(q.id)
  if (!copy) return
  edited()
  seenProject(copy)
  return copy
}

async function removeProject(q: Project): Promise<boolean> {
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

/** How far opening a backup is, 0 to 1. */
const opening = ref<number | null>(null)

async function openBackup(zip?: File) {
  if (!zip || opening.value !== null) return
  opening.value = 0
  await edit(() => api.openBackup(zip, (f) => (opening.value = f)), () => {})
  opening.value = null
  poll()
}

async function moveTo(pictures: Picture[], to: string): Promise<boolean> {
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

const all = {
  copying, newProject, renameProject, duplicate, removeProject, moveTo, opening, openBackup,
}
export const useProjects = () => all
