// What can be done to sticker sheets.

const { state, attempt, edit, edited } = useStudio()
const { ask } = useDialogs()

/** Finished stickers: what can go on a sheet. */
const ready = computed(() => state.pictures.filter((p): p is Sticker => p.kind === 'sticker' && p.status === 'ready'))

const svgToo = ref(localStorage.getItem('svg') === '1')
watch(svgToo, (v) => localStorage.setItem('svg', v ? '1' : '0'))

async function newSheet(ids: string[]): Promise<string | undefined> {
  const s = await attempt(() => api.newSheet(state.project, ids, state.defaults?.sticker.paper ?? 'letter'))
  if (s) seenSheet(s)
  return s?.id
}

/** Keeps the list on the main page in step with the editor. */
function seenSheet(s: SheetBrief) {
  if (s.project !== state.project) return
  edited()
  const { id, project, name, pages, count, revision, pictures } = s
  const brief = { id, project, name, pages, count, revision, pictures }
  const i = state.sheets.findIndex((q) => q.id === id)
  if (i < 0) state.sheets.push(brief)
  else state.sheets[i] = brief
}

const renameSheet = (id: string, name: string) => edit(() => api.changeSheet(id, { name }), seenSheet)

async function removeSheet(s: SheetBrief): Promise<boolean> {
  const yes = await ask({
    title: `Delete ${s.name}?`, text: 'Only the sheet goes. The stickers on it stay in your list.',
    yes: 'Delete', no: 'Keep', images: [sheetImage(s)],
  })
  if (!yes) return false
  edited()
  state.sheets = state.sheets.filter((q) => q.id !== s.id)
  await attempt(() => api.removeSheet(s.id))
  return true
}

const all = {
  ready, svgToo, newSheet, seenSheet, renameSheet, removeSheet,
}
export const useSheets = () => all
