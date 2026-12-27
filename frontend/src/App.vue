<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Settings } from './api'
import AskDialog from './components/AskDialog.vue'
import PictureDetail from './components/PictureDetail.vue'
import PictureTile from './components/PictureTile.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import SheetEditor from './components/SheetEditor.vue'
import SheetTile from './components/SheetTile.vue'
import { addFiles, changeAll, dismiss, newSheet, question, ready, remove, start, state, svgToo, waiting } from './store'

const picker = ref<HTMLInputElement>()
const over = ref(false)
const wide = matchMedia('(min-width: 761px)').matches
const openId = ref(location.hash.slice(1))
const open = computed(() => ready.value.find((p) => p.id === openId.value))

function show(id: string) {
  location.hash = id
}
function step(by: number) {
  const i = ready.value.findIndex((p) => p.id === openId.value)
  const next = ready.value[(i + by + ready.value.length) % ready.value.length]
  if (next) location.replace(`#${next.id}`)
}

// ---------- choosing several ----------

const chosen = ref(new Set<string>())
const selected = computed(() => state.pictures.filter((p) => chosen.value.has(p.id)))
const selectedReady = computed(() => selected.value.filter((p) => p.status === 'ready'))
let last = ''
function select(id: string, e: MouseEvent) {
  const next = new Set(selected.value.map((p) => p.id))
  const on = !next.has(id)
  const order = state.pictures.map((p) => p.id)
  const from = e.shiftKey ? order.indexOf(last) : -1
  const to = order.indexOf(id)
  const range = from < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1)
  range.forEach((i) => (on ? next.add(i) : next.delete(i)))
  last = id
  chosen.value = next
}
const everything = () => (chosen.value = new Set(state.pictures.map((p) => p.id)))
const nothing = () => (chosen.value = new Set())
const zip = (of?: { id: string }[]) => `/api/download.zip?svg=${svgToo.value}${of ? `&ids=${of.map((p) => p.id).join(',')}` : ''}`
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
  addFiles(input.files ?? [])
  input.value = ''
}
function dropped(e: DragEvent) {
  over.value = false
  if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files)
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
    if (openId.value || question.value || (e.target as HTMLElement).matches('input')) return
    if (e.key === 'Escape') nothing()
    if (e.key === 'Delete' && selected.value.length) remove(selected.value)
    if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); everything() }
  })
  addEventListener('paste', (e) => e.clipboardData?.files.length && addFiles(e.clipboardData.files))
})
</script>

<template>
  <!-- dragstart: a picture dragged from this very page would come back in as a new file -->
  <div class="app" @dragstart.prevent @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="dropped">
    <header>
      <h1>Cutout Studio</h1>
      <span v-if="progress" class="progress" role="status">{{ progress }}</span>
      <button v-if="waiting.length" type="button" class="btn quiet" @click="remove(waiting)">Cancel{{ waiting.length > 1 ? ' all' : '' }}</button>
      <span class="grow" />
      <button type="button" class="btn" :class="{ main: !ready.length }" aria-label="Add pictures" @click="picker?.click()">Add<span class="long">&nbsp;pictures</span></button>
      <button v-if="ready.length" type="button" class="btn" :disabled="making" @click="makeSheet"><span class="long">New sticker sheet</span><span class="short">Sheet</span></button>
      <a v-if="ready.length" class="btn main" :href="zip()" download>Download<span class="long">&nbsp;all ({{ ready.length }})</span></a>
      <input ref="picker" type="file" multiple accept="image/jpeg,image/png,image/webp" hidden @change="picked" />
    </header>

    <p v-if="state.health?.message" class="banner" role="status">{{ state.health.message }}</p>

    <main v-if="state.pictures.length">
      <div class="lists">
      <section v-if="state.sheets.length" aria-label="Sticker sheets">
        <h2>Sticker sheets</h2>
        <ul class="grid">
          <SheetTile v-for="s in state.sheets" :key="s.id" :sheet="s" @open="show(`sheet/${s.id}`)" />
        </ul>
        <h2>Stickers</h2>
      </section>
      <ul class="grid">
        <PictureTile v-for="p in state.pictures" :key="p.id" :picture="p" :selected="chosen.has(p.id)" :selecting="selected.length > 0" @open="show(p.id)" @select="(e) => select(p.id, e)" />
      </ul>
      </div>
      <aside>
        <details :open="wide">
          <summary>All stickers</summary>
          <SettingsPanel v-if="state.defaults" :settings="state.defaults" @change="(s: Partial<Settings>) => changeAll(s)" />
        </details>
        <label class="switch svg"><input v-model="svgToo" type="checkbox" /><span>Add cut lines (SVG) to downloads</span></label>
        <button type="button" class="btn quiet" @click="remove(state.pictures)">Remove all</button>
        <p v-if="state.health" class="hint device">
          {{ state.health.device === 'gpu' ? 'Using the graphics card.' : 'Using the processor. Each picture takes one to two minutes.' }}
        </p>
      </aside>
    </main>
    <main v-else-if="state.defaults" class="empty">
      <button type="button" class="drop mat" @click="picker?.click()">
        <strong>Drop pictures here</strong>
        <span>or click to choose them. JPG, PNG or WebP, as many as you like.</span>
      </button>
    </main>

    <div v-if="selected.length && !openId" class="bar" role="toolbar" aria-label="Selected pictures">
      <strong>{{ selected.length }} selected</strong>
      <button v-if="selected.length < state.pictures.length" type="button" class="btn quiet" @click="everything">Select all</button>
      <button type="button" class="btn quiet" @click="nothing">Clear</button>
      <span class="grow" />
      <button v-if="selectedReady.length" type="button" class="btn" :disabled="making" @click="makeSheet">Make a sheet</button>
      <a v-if="selectedReady.length" class="btn" :href="zip(selectedReady)" download>Download</a>
      <button type="button" class="btn danger" @click="remove(selected)">Remove</button>
    </div>

    <SheetEditor v-if="openSheet" :key="openSheet.id" :id="openSheet.id" @close="show('')" />
    <PictureDetail v-if="open" :key="open.id" :picture="open" :many="ready.length > 1" @close="show('')" @step="step" />

    <AskDialog />
    <div v-if="over" class="dropping" @dragleave="over = false">Drop to add</div>
    <div class="notes" role="alert">
      <p v-for="n in state.notes" :key="n.id">{{ n.text }} <button type="button" aria-label="Dismiss" @click="dismiss(n.id)">✕</button></p>
    </div>
  </div>
</template>
