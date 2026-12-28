<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, image, type Kind, type Photo, type Project, type Sticker } from '../api'
import { AddIcon, BackIcon, CloseIcon, DownloadIcon, DropIcon, MoveToIcon, RemoveIcon, SettingsIcon, SheetIcon, VIEW_ICONS } from '../icons'
import { VIEWS, home, inside, show, swap, toProjects, view } from '../route'
import { addFiles, beforehand, changeNew, changeSome, chosen, get, making, moving, naming, newSheet, picking, question, remove, renameProject, state, svgToo, waiting } from '../store'
import LightPanel from './LightPanel.vue'
import ModelsPanel from './ModelsPanel.vue'
import NameField from './NameField.vue'
import PhotoDetail from './PhotoDetail.vue'
import PhotoPanel from './PhotoPanel.vue'
import Pic from './Pic.vue'
import PictureDetail from './PictureDetail.vue'
import PictureTile from './PictureTile.vue'
import ProjectMenu from './ProjectMenu.vue'
import SettingsPanel from './SettingsPanel.vue'
import SheetEditor from './SheetEditor.vue'
import SheetTile from './SheetTile.vue'

defineProps<{ project?: Project }>() // not known yet while the page loads

const here = state.project // this page is made anew for each project
const picker = ref<HTMLInputElement>()
const wide = matchMedia('(min-width: 761px)').matches

const of = (kind: Kind) => state.pictures.filter((p) => p.kind === kind)
const pictures = computed(() => of(view.value))
const ready = computed(() => pictures.value.filter((p) => p.status === 'ready'))
const unfinished = computed(() => waiting.value.filter((p) => p.kind === view.value && p.fresh))

// a picture stays open while a change is being worked on
const openable = computed(() => pictures.value.filter((p) => p.status === 'ready' || !p.fresh))
const open = computed(() => openable.value.find((p) => p.id === inside.value))

function step(by: number) {
  const all = openable.value
  const next = all[(all.findIndex((p) => p.id === inside.value) + by + all.length) % all.length]
  if (next) swap(next.id)
}

// ---------- choosing several ----------

const selected = computed(() => pictures.value.filter((p) => chosen.value.has(p.id)))
const ids = computed(() => selected.value.map((p) => p.id))
const selectedReady = computed(() => selected.value.filter((p) => p.status === 'ready'))
let last = ''
function select(id: string, e: MouseEvent) {
  const next = new Set(ids.value)
  const on = !next.has(id)
  const order = pictures.value.map((p) => p.id)
  const from = e.shiftKey ? order.indexOf(last) : -1
  const to = order.indexOf(id)
  const range = from < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1)
  range.forEach((i) => (on ? next.add(i) : next.delete(i)))
  last = id
  chosen.value = next
}
const everything = () => (chosen.value = new Set(pictures.value.map((p) => p.id)))
const nothing = () => (chosen.value = new Set())
const zip = (of?: { id: string }[]) => get((w) => api.downloadSome(state.project, view.value, svgToo.value, of?.map((p) => p.id) ?? null, w))

const forSheet = computed(() => (selectedReady.value.length ? selectedReady.value : ready.value))
const openSheet = computed(() => state.sheets.find((s) => `sheet/${s.id}` === inside.value))
const arranging = ref(false)
async function makeSheet() {
  if (arranging.value) return
  arranging.value = true
  const project = state.project
  const id = await newSheet(forSheet.value.map((p) => p.id))
  arranging.value = false
  if (!id || project !== state.project) return
  nothing()
  show(`sheet/${id}`)
}

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  addFiles(input.files ?? [], view.value)
  input.value = ''
}

const progress = computed(() => {
  if (state.uploading) return `Adding ${state.uploading}…`
  return waiting.value.length ? `${waiting.value.length} to go` : ''
})

function keys(e: KeyboardEvent) {
  if (open.value || openSheet.value || question.value || moving.value || naming.value || picking.value || (e.target as HTMLElement).matches('input')) return
  if (e.key === 'Escape') nothing()
  if (e.key === 'Delete' && selected.value.length) remove(selected.value)
  if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); everything() }
}
onMounted(() => addEventListener('keydown', keys))
onBeforeUnmount(() => removeEventListener('keydown', keys))
</script>

<template>
  <header class="inside">
    <button type="button" class="btn back" aria-label="Projects" @click="toProjects"><BackIcon /><span class="long">Projects</span></button>
    <h1><NameField v-if="project" :name="project.name" :save="(name) => renameProject(project!.id, name)" aria-label="Project name" /></h1>
    <nav class="seg views" aria-label="What to make">
      <button v-for="(label, kind) in VIEWS" :key="kind" type="button" :aria-pressed="view === kind" @click="home(kind)"><component :is="VIEW_ICONS[kind]" />{{ label }}<b v-if="of(kind).length">{{ of(kind).length }}</b></button>
    </nav>
    <span v-if="progress" class="progress" role="status">{{ progress }}</span>
    <button v-if="unfinished.length" type="button" class="btn quiet stop" :aria-label="unfinished.length > 1 ? 'Cancel all' : 'Cancel'" title="Cancel" @click="remove(unfinished)"><CloseIcon /><span class="long">Cancel{{ unfinished.length > 1 ? ' all' : '' }}</span></button>
    <span class="grow" />
    <button type="button" class="btn add" :class="{ main: !ready.length }" aria-label="Add pictures" @click="picker?.click()"><AddIcon /><span>Add <span class="long">{{ view === 'photo' ? 'photos' : 'pictures' }}</span></span></button>
    <button v-if="ready.length && view === 'sticker'" type="button" class="btn" :disabled="arranging" @click="makeSheet"><SheetIcon /><span class="long">New sticker sheet</span><span class="short">Sheet</span></button>
    <button v-if="ready.length" type="button" class="btn main" :disabled="!!making.length" @click="zip()"><DownloadIcon /><span>Download <span class="long">all ({{ ready.length }})</span></span></button>
    <ProjectMenu v-if="project" :project="project" @gone="toProjects" />
    <input ref="picker" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" hidden @change="picked" />
  </header>

  <p v-if="state.health?.message" class="banner" role="status">{{ state.health.message }}</p>

  <main v-if="pictures.length || state.defaults">
    <div class="lists">
      <section v-if="state.sheets.length && view === 'sticker'" aria-label="Sticker sheets">
        <h2>Sticker sheets</h2>
        <ul class="grid">
          <SheetTile v-for="s in state.sheets" :key="s.id" :sheet="s" @open="show(`sheet/${s.id}`)" />
        </ul>
        <h2>Stickers</h2>
      </section>
      <ul v-if="pictures.length" class="grid">
        <PictureTile v-for="p in pictures" :key="p.id" :picture="p" :selected="chosen.has(p.id)" @open="show(p.id)" @select="(e) => select(p.id, e)" />
      </ul>
      <button v-else type="button" class="drop mat" @click="picker?.click()">
        <DropIcon />
        <strong>{{ view === 'photo' ? 'Drop photos here' : 'Drop pictures here' }}</strong>
        <span>{{ view === 'photo' ? 'to make them sharper and larger, change the background, crop them, or add text.' : 'to turn them into stickers with an outline, ready for the Cricut.' }}</span>
        <span>Or click to choose them. JPG, PNG, WebP or the pages of a PDF, as many as you like.</span>
      </button>
    </div>
    <aside>
      <details v-if="selected.length" class="chosen" :open="wide">
        <summary :title="selected.length > 1 ? undefined : selected[0]!.name">
          <span class="pile"><Pic v-for="p in selected.slice(0, 3)" :key="p.id" :src="image(p, 'thumb')" alt="" /></span>
          <span class="cut">{{ selected.length > 1 ? `${selected.length} ${view === 'photo' ? 'photos' : 'stickers'}` : selected[0]!.name }}</span>
        </summary>
        <template v-if="view === 'photo'">
          <PhotoPanel :settings="(selected as Photo[]).map((p) => p.settings)" :back="(selected as Photo[]).every((p) => p.back)" :ids="ids" @change="(s, ids) => changeSome(here, 'photo', ids, s)" />
          <details class="more">
            <summary>Light and colour</summary>
            <LightPanel :settings="(selected as Photo[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome(here, 'photo', ids, s)" />
          </details>
        </template>
        <SettingsPanel v-else :settings="(selected as Sticker[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome(here, 'sticker', ids, s)" />
      </details>
      <details v-else-if="state.defaults" :key="view" class="chosen" :open="wide">
        <summary><SettingsIcon />{{ view === 'photo' ? 'New photos' : 'New stickers' }}</summary>
        <div class="none">
          <p class="hint">{{ pictures.length ? `For the ones you add next. To change ${view === 'photo' ? 'photos' : 'stickers'} that are here already, tick them.` : `Choose how your ${view === 'photo' ? 'photos' : 'stickers'} start. You can still change each one later.` }}</p>
          <button v-if="pictures.length" type="button" class="btn" @click="everything">Select all</button>
        </div>
        <PhotoPanel v-if="view === 'photo'" fresh :settings="[{ ...state.defaults.photo, ...beforehand }]" :ids="[]" @change="(s) => changeNew(here, 'photo', s)" />
        <SettingsPanel v-else :settings="[state.defaults.sticker]" :ids="[]" @change="(s) => changeNew(here, 'sticker', s)" />
      </details>
      <label v-if="view === 'sticker'" class="switch"><input v-model="svgToo" type="checkbox" /><span>Add cut lines (SVG) to downloads</span></label>
      <ModelsPanel :selected="selected" :open="wide && !pictures.length" />
    </aside>
  </main>

  <div v-if="selected.length && !open && !openSheet" class="bar" role="toolbar" aria-label="Selected pictures">
    <strong>{{ selected.length }} selected</strong>
    <button v-if="selected.length < pictures.length" type="button" class="btn quiet" @click="everything">Select all</button>
    <button type="button" class="btn quiet" @click="nothing">Clear</button>
    <span class="grow" />
    <button v-if="selectedReady.length && view === 'sticker'" type="button" class="btn" :disabled="arranging" @click="makeSheet"><SheetIcon /><span class="long">Make a sheet</span><span class="short">Sheet</span></button>
    <button type="button" class="btn" @click="moving = selected"><MoveToIcon />Move</button>
    <button v-if="selectedReady.length" type="button" class="btn" :disabled="!!making.length" @click="zip(selectedReady)"><DownloadIcon />Download</button>
    <button type="button" class="btn danger" @click="remove(selected)"><RemoveIcon />Remove</button>
  </div>

  <SheetEditor v-if="openSheet" :key="openSheet.id" :id="openSheet.id" @close="show('')" />
  <PhotoDetail v-if="open?.kind === 'photo'" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('photo')" @step="step" @sticker="home('sticker')" />
  <PictureDetail v-else-if="open" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('sticker')" @step="step" @split="home('sticker')" />
</template>
