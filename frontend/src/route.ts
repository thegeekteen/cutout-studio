/** What is open, kept in the address: '' = all projects, p/ID = its stickers, then /photos, /PICTURE or /sheet/SHEET. */
import { computed, ref, watch } from 'vue'
import type { Kind, Project } from './api'
import { state } from './store'

const hash = ref(location.hash.slice(1))
addEventListener('hashchange', () => (hash.value = location.hash.slice(1)))

const parts = computed(() => /^p\/(\w+)(?:\/(.+))?$/.exec(hash.value))
export const projectId = computed(() => parts.value?.[1] ?? '')
/** The part after the project. */
export const inside = computed(() => parts.value?.[2] ?? '')

const address = (project: string, within: string) => (project ? `#p/${project}${within && `/${within}`}` : '#')
export const show = (within: string) => (location.hash = address(projectId.value, within))
export const swap = (within: string) => location.replace(address(projectId.value, within)) // no step back in the history
export const toProjects = () => (location.hash = '')
export const toProject = (id: string, kind: Kind = 'sticker') => (location.hash = address(id, kind === 'photo' ? 'photos' : ''))
export const openProject = (q: Project) => toProject(q.id, q.photos && !q.stickers && !q.sheets ? 'photo' : 'sticker')

/** The tab: that of the open picture, or the last one below an open sheet or picture. */
const opened = computed(() => state.pictures.find((p) => p.id === inside.value))
const last = ref<Kind>('sticker')
export const view = computed<Kind>(() =>
  opened.value?.kind ?? (inside.value === 'photos' ? 'photo' : !inside.value || inside.value.startsWith('sheet/') ? 'sticker' : last.value))
watch(view, (v) => (last.value = v))
export const VIEWS = { sticker: 'Stickers', photo: 'Photos' }
export const home = (kind: Kind) => show(kind === 'photo' ? 'photos' : '')
