<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Settings } from './api'
import ConfirmButton from './components/ConfirmButton.vue'
import PictureDetail from './components/PictureDetail.vue'
import PictureTile from './components/PictureTile.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import { addFiles, changeAll, dismiss, ready, removeAll, start, state, waiting } from './store'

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
  addEventListener('paste', (e) => e.clipboardData?.files.length && addFiles(e.clipboardData.files))
})
</script>

<template>
  <div class="app" @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="dropped">
    <header>
      <h1>Cutout Studio</h1>
      <span v-if="progress" class="progress" role="status">{{ progress }}</span>
      <span class="grow" />
      <button type="button" class="btn" :class="{ main: !ready.length }" aria-label="Add pictures" @click="picker?.click()">Add<span class="long">&nbsp;pictures</span></button>
      <a v-if="ready.length" class="btn main" href="/api/download.zip" download>Download all<span class="long">&nbsp;({{ ready.length }})</span></a>
      <input ref="picker" type="file" multiple accept="image/jpeg,image/png,image/webp" hidden @change="picked" />
    </header>

    <p v-if="state.health?.message" class="banner" role="status">{{ state.health.message }}</p>

    <main v-if="state.pictures.length">
      <ul class="grid">
        <PictureTile v-for="p in state.pictures" :key="p.id" :picture="p" @open="show(p.id)" />
      </ul>
      <aside>
        <details :open="wide">
          <summary>All stickers</summary>
          <SettingsPanel v-if="state.defaults" :settings="state.defaults" @change="(s: Partial<Settings>) => changeAll(s)" />
        </details>
        <ConfirmButton :ask="`Remove all ${state.pictures.length}?`" @yes="removeAll">Remove all</ConfirmButton>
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

    <PictureDetail v-if="open" :key="open.id" :picture="open" :many="ready.length > 1" @close="show('')" @step="step" />

    <div v-if="over" class="dropping" @dragleave="over = false">Drop to add</div>
    <div class="notes" role="alert">
      <p v-for="n in state.notes" :key="n.id">{{ n.text }} <button type="button" aria-label="Dismiss" @click="dismiss(n.id)">✕</button></p>
    </div>
  </div>
</template>
