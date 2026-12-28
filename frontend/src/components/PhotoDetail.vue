<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { api, image, look, type Photo, type PhotoSettings } from '../api'
import { plain } from '../core/light'
import { busyField, useCover } from '../dialog'
import { AllIcon, BackIcon, CropIcon, CutoutIcon, DownloadIcon, LightIcon, NextIcon, PreviousIcon, RemoveIcon, SettingsIcon, StickerIcon, TextIcon, TouchIcon } from '../icons'
import { change, get, growth, makeSticker, pixels, question, remove, rename, retry, steps, useForAll } from '../store'
import BrushEditor from './BrushEditor.vue'
import CompareStage from './CompareStage.vue'
import CropEditor from './CropEditor.vue'
import LightEditor from './LightEditor.vue'
import MarkEditor from './MarkEditor.vue'
import NameField from './NameField.vue'
import PhotoPanel from './PhotoPanel.vue'
import TouchEditor from './TouchEditor.vue'

const props = defineProps<{ picture: Photo; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number]; sticker: [] }>()

const p = computed(() => props.picture)
type Tab = 'look' | 'crop' | 'light' | 'mark' | 'touch' | 'fix'
const tab = ref<Tab>('look')
const cropper = useTemplateRef('cropper'), lighter = useTemplateRef('lighter'), marker = useTemplateRef('marker'), panel = useTemplateRef('panel')
let last: Promise<unknown> = Promise.resolve()
const apply = (s: Partial<PhotoSettings>, ids: string[]) => { last = Promise.all([last, change(ids[0]!, s)]) }
/** What is chosen here is saved. The other tabs would still show the old one before that. */
async function kept() {
  panel.value?.flush()
  lighter.value?.keep()
  await cropper.value?.keep()
  await marker.value?.keep()
  await last
}
async function go(to: Tab) {
  await kept()
  if (ready.value || to === 'look') tab.value = to
}
async function download() {
  await kept()
  get((w) => api.download(p.value.id, w))
}
const canFix = computed(() => p.value.editor_width !== null)
const ready = computed(() => p.value.status === 'ready')
watch([canFix, ready], ([can, r]) => { if (!r || (!can && tab.value === 'fix')) tab.value = 'look' })
const dialog = useTemplateRef('dialog')

// while the models work on a change, the last result stays on screen
const after = ref<string | null>(null)
const same = ref(false) // as before: nothing to compare
watch(p, (q) => {
  if (q.status !== 'ready') return
  after.value = look(q, 3200)
  const { settings: s } = q
  same.value = q.whole[0] === q.input[0] && s.background === 'keep' && !q.see_through && !s.border && !q.extras_count && !q.touched && plain(s)
}, { immediate: true, deep: true })
const working = computed(() => (p.value.status === 'ready' || p.value.status === 'failed' ? '' : p.value.step ? steps[p.value.step] : 'Waiting'))

useCover(dialog, (e) => {
  if (question.value || busyField(e)) return
  if (e.key === 'Escape') emit('close')
  if (tab.value === 'look' && props.many && !(e.target as HTMLElement).matches('input')) {
    if (e.key === 'ArrowRight') emit('step', 1)
    if (e.key === 'ArrowLeft') emit('step', -1)
  }
})
const making = ref(false)
async function sticker() {
  making.value = true
  await kept()
  if (await makeSticker(p.value)) emit('sticker')
  making.value = false
}
async function away() {
  if (await remove([p.value])) emit('close')
}
</script>

<template>
  <section ref="dialog" class="detail" role="dialog" aria-modal="true" :aria-label="p.name" tabindex="-1">
    <header>
      <button type="button" class="btn" aria-label="All photos" @click="$emit('close')"><BackIcon /><span class="long">All photos</span></button>
      <h2><NameField :name="p.name" :save="(name) => rename(p.id, name)" aria-label="Name of the photo" /></h2>
      <span class="grow" />
      <template v-if="many">
        <button type="button" class="btn quiet" aria-label="Previous photo" @click="$emit('step', -1)"><PreviousIcon /></button>
        <button type="button" class="btn quiet" aria-label="Next photo" @click="$emit('step', 1)"><NextIcon /></button>
      </template>
      <button type="button" class="btn main" :disabled="p.status !== 'ready'" @click="download"><DownloadIcon />Download</button>
    </header>

    <div class="seg tabs many" role="tablist">
      <button type="button" role="tab" :aria-selected="tab === 'look'" :aria-pressed="tab === 'look'" @click="go('look')"><SettingsIcon />Settings</button>
      <button type="button" role="tab" :aria-selected="tab === 'crop'" :aria-pressed="tab === 'crop'" :disabled="!ready" @click="go('crop')"><CropIcon />Crop</button>
      <button type="button" role="tab" :aria-selected="tab === 'light'" :aria-pressed="tab === 'light'" :disabled="!ready" @click="go('light')"><LightIcon />Light</button>
      <button type="button" role="tab" :aria-selected="tab === 'mark'" :aria-pressed="tab === 'mark'" :disabled="!ready" @click="go('mark')"><TextIcon />Text &amp; draw</button>
      <button type="button" role="tab" :aria-selected="tab === 'touch'" :aria-pressed="tab === 'touch'" :disabled="!ready" @click="go('touch')"><TouchIcon />Touch up</button>
      <button
        v-if="canFix || p.settings.background !== 'keep'" type="button" role="tab" :aria-selected="tab === 'fix'" :aria-pressed="tab === 'fix'" :disabled="!canFix"
        title="Put back or erase parts" @click="go('fix')"
      >
        <CutoutIcon />Cutout<i v-if="p.missing.length && !p.strokes_count" class="dot" title="Part may be missing" />
      </button>
    </div>

    <CropEditor v-if="tab === 'crop'" ref="cropper" :picture="p" @done="go('look')" />
    <LightEditor v-else-if="tab === 'light'" ref="lighter" :picture="p" @change="apply" @done="go('look')" />
    <MarkEditor v-else-if="tab === 'mark'" ref="marker" :picture="p" @done="go('look')" />
    <TouchEditor v-else-if="tab === 'touch'" :picture="p" @done="tab = 'look'" />
    <BrushEditor v-else-if="tab === 'fix'" :picture="p" />
    <template v-else>
      <CompareStage :before="image(p, 'before')" :after="after" :frame="p.frame" :input="p.input" :size="p.output" :edge="p.edge" :same="same" :working="working" :progress="p.progress" />
      <div class="side">
        <div class="result">
          <strong>{{ pixels(p.output) }}</strong>
          <span class="hint">{{ pixels(p.output) === pixels(p.input) ? 'The size it came in.' : `Was ${pixels(p.input)}.` }} Downloads as {{ { jpg: 'JPG', png: 'PNG', webp: 'WebP' }[p.ends] }}.</span>
          <p v-if="p.missing.length && !p.strokes_count" class="tag maybe">
            Part may be missing. <button type="button" class="link" @click="tab = 'fix'">Have a look</button>
          </p>
          <p v-if="p.status === 'failed'" class="hint bad">That did not work: {{ p.error }} <button type="button" class="link" @click="retry(p.id)">Try again</button></p>
        </div>
        <PhotoPanel ref="panel" :settings="[p.settings]" :ids="[p.id]" :growth="growth(p)" :back="p.back" @change="apply" />
        <button v-if="canFix" type="button" class="btn" @click="tab = 'fix'"><CutoutIcon />Put back or erase parts</button>
        <div class="foot">
          <button type="button" class="btn" :disabled="making" @click="sticker"><StickerIcon />Make a sticker of this</button>
          <button v-if="many" type="button" class="btn" @click="useForAll(p)"><AllIcon />Use these for all photos</button>
          <button type="button" class="btn quiet" @click="away"><RemoveIcon />Remove</button>
        </div>
      </div>
    </template>
  </section>
</template>
