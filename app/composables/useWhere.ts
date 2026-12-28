/** What is open, kept in the address: / = all projects, /p/ID = its stickers, then /photos, /PICTURE or /sheet/SHEET. */

const address = (project: string, within = '') => (project ? `/p/${project}${within && `/${within}`}` : '/')
/** A new picture has nothing to show before it is done. One that is made again stays open. */
export const canOpen = (p: Picture) => p.status === 'ready' || !p.fresh

const last = ref<Kind>('sticker') // the tab below an open sheet or picture

export function useWhere() {
  const { state } = useStudio()
  const router = useRouter()
  const now = router.currentRoute // not useRoute: that one stands still while a page leaves
  const part = (name: string) => String((now.value.params as Record<string, string | string[]>)[name] ?? '')
  const projectId = computed(() => part('project'))
  const pictureId = computed(() => part('picture'))
  const sheetId = computed(() => part('sheet'))

  const view = computed<Kind>(() => {
    const opened = pictureId.value && state.pictures.find((p) => p.id === pictureId.value)
    if (opened) return opened.kind
    if (now.value.path.endsWith('/photos')) return 'photo'
    return pictureId.value ? last.value : 'sticker'
  })
  watch(view, (v) => (last.value = v))

  /** An editor lies over the list. Not when the address names something that was removed. */
  const covered = computed(() => state.pictures.some((p) => p.id === pictureId.value && canOpen(p)) || state.sheets.some((s) => s.id === sheetId.value))

  const show = (within: string) => router.push(address(projectId.value, within))
  const toProject = (id: string, kind: Kind = 'sticker') => router.push(address(id, kind === 'photo' ? 'photos' : ''))
  return {
    projectId, pictureId, sheetId, view, covered, show, toProject,
    swap: (within: string) => router.replace(address(projectId.value, within)), // no step back in the history
    toProjects: () => router.push('/'),
    openProject: (q: Project) => toProject(q.id, q.photos && !q.stickers && !q.sheets ? 'photo' : 'sticker'),
    home: (kind: Kind) => show(kind === 'photo' ? 'photos' : ''),
  }
}
