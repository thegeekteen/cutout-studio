<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Kind, Photo, Sticker } from './api'
import AskDialog from './components/AskDialog.vue'
import PhotoDetail from './components/PhotoDetail.vue'
import PhotoPanel from './components/PhotoPanel.vue'
import PictureDetail from './components/PictureDetail.vue'
import PictureTile from './components/PictureTile.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import SheetEditor from './components/SheetEditor.vue'
import SheetTile from './components/SheetTile.vue'
import { addFiles, changeSome, chosen, dismiss, newSheet, question, remove, start, state, svgToo, waiting } from './store'

const picker = ref<HTMLInputElement>()
const over = ref(false)
const wide = matchMedia('(min-width: 761px)').matches
const openId = ref(location.hash.slice(1))

// ---------- the two tabs ----------

const VIEWS = { sticker: 'Stickers', photo: 'Photos' }
const opened = computed(() => state.pictures.find((p) => p.id === openId.value))
const lastView = ref<Kind>('sticker') // below an open sheet or picture
const view = computed<Kind>(() => opened.value?.kind ?? (openId.value === 'photos' ? 'photo' : openId.value.startsWith('sheet/') || !openId.value ? 'sticker' : lastView.value))
watch(view, (v) => (lastView.value = v))
const home = (kind: Kind) => show(kind === 'photo' ? 'photos' : '')
const of = (kind: Kind) => state.pictures.filter((p) => p.kind === kind)
const pictures = computed(() => of(view.value))
const ready = computed(() => pictures.value.filter((p) => p.status === 'ready'))
const unfinished = computed(() => waiting.value.filter((p) => p.kind === view.value && p.fresh))

// a photo stays open while a change is being worked on
const openable = computed(() => pictures.value.filter((p) => p.status === 'ready' || (p.kind === 'photo' && !p.fresh)))
const open = computed(() => openable.value.find((p) => p.id === openId.value))

function show(id: string) {
  location.hash = id
}
function step(by: number) {
  const all = openable.value
  const next = all[(all.findIndex((p) => p.id === openId.value) + by + all.length) % all.length]
  if (next) location.replace(`#${next.id}`)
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
const zip = (of?: { id: string }[]) => `/api/download.zip?kind=${view.value}&svg=${svgToo.value}${of ? `&ids=${of.map((p) => p.id).join(',')}` : ''}`
const forSheet = computed(() => (selectedReady.value.length ? selectedReady.value : ready.value))
const openSheet = computed(() => state.sheets.find((s) => `sheet/${s.id}` === openId.value))
const making = ref(false)
async function makeSheet() {
  if (making.value) return
  making.value = true
  const id = await newSheet(forSheet.value.map((p) => p.id))
  making.value = false
  if (!id) return
  nothing()
  show(`sheet/${id}`)
}

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  addFiles(input.files ?? [], view.value)
  input.value = ''
}
function dropped(e: DragEvent) {
  over.value = false
  if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files, view.value)
}

const progress = computed(() => {
  const n = waiting.value.length
  if (state.uploading) return `Adding ${state.uploading}…`
  return n ? `${n} to go` : ''
})

onMounted(() => {
  start()
  addEventListener('hashchange', () => (openId.value = location.hash.slice(1)))
  addEventListener('keydown', (e) => {
    if (open.value || openSheet.value || question.value || (e.target as HTMLElement).matches('input')) return
    if (e.key === 'Escape') nothing()
    if (e.key === 'Delete' && selected.value.length) remove(selected.value)
    if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); everything() }
  })
  addEventListener('paste', (e) => e.clipboardData?.files.length && addFiles(e.clipboardData.files, view.value))
})
</script>

<template>
  <!-- dragstart: a picture dragged from this very page would come back in as a new file -->
  <div class="app" @dragstart.prevent @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="dropped">
    <header>
      <h1>Cutout Studio</h1>
      <nav class="seg views" aria-label="What to make">
        <button v-for="(label, kind) in VIEWS" :key="kind" type="button" :aria-pressed="view === kind" @click="home(kind)">{{ label }}<b v-if="of(kind).length">{{ of(kind).length }}</b></button>
      </nav>
      <span v-if="progress" class="progress" role="status">{{ progress }}</span>
      <button v-if="unfinished.length" type="button" class="btn quiet" @click="remove(unfinished)">Cancel{{ unfinished.length > 1 ? ' all' : '' }}</button>
      <span class="grow" />
      <button type="button" class="btn" :class="{ main: !ready.length }" aria-label="Add pictures" @click="picker?.click()">Add<span class="long">&nbsp;{{ view === 'photo' ? 'photos' : 'pictures' }}</span></button>
      <button v-if="ready.length && view === 'sticker'" type="button" class="btn" :disabled="making" @click="makeSheet"><span class="long">New sticker sheet</span><span class="short">Sheet</span></button>
      <a v-if="ready.length" class="btn main" :href="zip()" download>Download<span class="long">&nbsp;all ({{ ready.length }})</span></a>
      <input ref="picker" type="file" multiple accept="image/jpeg,image/png,image/webp" hidden @change="picked" />
    </header>

    <p v-if="state.health?.message" class="banner" role="status">{{ state.health.message }}</p>

    <main v-if="pictures.length">
      <div class="lists">
      <section v-if="state.sheets.length && view === 'sticker'" aria-label="Sticker sheets">
        <h2>Sticker sheets</h2>
        <ul class="grid">
          <SheetTile v-for="s in state.sheets" :key="s.id" :sheet="s" @open="show(`sheet/${s.id}`)" />
        </ul>
        <h2>Stickers</h2>
      </section>
      <ul class="grid">
        <PictureTile v-for="p in pictures" :key="p.id" :picture="p" :selected="chosen.has(p.id)" @open="show(p.id)" @select="(e) => select(p.id, e)" />
      </ul>
      </div>
      <aside>
        <details v-if="selected.length" :open="wide">
          <summary>{{ selected.length > 1 ? `${selected.length} selected` : selected[0]!.name }}</summary>
          <PhotoPanel v-if="view === 'photo'" :settings="(selected as Photo[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome('photo', ids, s)" />
          <SettingsPanel v-else :settings="(selected as Sticker[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome('sticker', ids, s)" />
        </details>
        <div v-else class="none">
          <strong>Nothing selected</strong>
          <p class="hint">Tick the {{ view === 'photo' ? 'photos' : 'stickers' }} you want to change. New ones start with the settings you chose here last.</p>
          <button type="button" class="btn" @click="everything">Select all</button>
        </div>
        <label v-if="view === 'sticker'" class="switch svg"><input v-model="svgToo" type="checkbox" /><span>Add cut lines (SVG) to downloads</span></label>
        <p v-if="state.health" class="hint device">
          {{ state.health.device === 'gpu' ? 'Using the graphics card.' : 'Using the processor. Each sticker takes one to two minutes.' }}
        </p>
      </aside>
    </main>
    <main v-else-if="state.defaults" class="empty">
      <button type="button" class="drop mat" @click="picker?.click()">
        <strong>{{ view === 'photo' ? 'Drop photos here' : 'Drop pictures here' }}</strong>
        <span>{{ view === 'photo' ? 'to make them sharper and larger, or to take the background away.' : 'to turn them into stickers with an outline, ready for the Cricut.' }}</span>
        <span>Or click to choose them. JPG, PNG or WebP, as many as you like.</span>
      </button>
    </main>

    <div v-if="selected.length && !open && !openSheet" class="bar" role="toolbar" aria-label="Selected pictures">
      <strong>{{ selected.length }} selected</strong>
      <button v-if="selected.length < pictures.length" type="button" class="btn quiet" @click="everything">Select all</button>
      <button type="button" class="btn quiet" @click="nothing">Clear</button>
      <span class="grow" />
      <button v-if="selectedReady.length && view === 'sticker'" type="button" class="btn" :disabled="making" @click="makeSheet">Make a sheet</button>
      <a v-if="selectedReady.length" class="btn" :href="zip(selectedReady)" download>Download</a>
      <button type="button" class="btn danger" @click="remove(selected)">Remove</button>
    </div>

    <SheetEditor v-if="openSheet" :key="openSheet.id" :id="openSheet.id" @close="show('')" />
    <PhotoDetail v-if="open?.kind === 'photo'" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('photo')" @step="step" @sticker="home('sticker')" />
    <PictureDetail v-else-if="open" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('sticker')" @step="step" />

    <AskDialog />
    <div v-if="over" class="dropping" @dragleave="over = false">Drop to add to {{ VIEWS[view] }}</div>
    <div class="notes" role="alert">
      <p v-for="n in state.notes" :key="n.id">{{ n.text }} <button type="button" aria-label="Dismiss" @click="dismiss(n.id)">✕</button></p>
    </div>
  </div>
</template>
