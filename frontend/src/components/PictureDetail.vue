<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { api, image, type Sticker } from '../api'
import { busyField, useCover } from '../dialog'
import { AllIcon, BackIcon, CutLineIcon, CutoutIcon, DownloadIcon, NextIcon, PreviousIcon, RemoveIcon, SizeIcon, SplitIcon, TouchIcon } from '../icons'
import { change, get, question, remove, rename, retry, sizeText, steps, unit, useForAll, warnings } from '../store'
import BrushEditor from './BrushEditor.vue'
import NameField from './NameField.vue'
import Pic from './Pic.vue'
import SettingsPanel from './SettingsPanel.vue'
import SplitEditor from './SplitEditor.vue'
import TouchEditor from './TouchEditor.vue'

const props = defineProps<{ picture: Sticker; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number]; split: [] }>()

const p = computed(() => props.picture)
const tab = ref<'sticker' | 'touch' | 'fix' | 'split'>('sticker')
const stage = useTemplateRef('stage')
const room = ref({ w: 600, h: 600 })
const dialog = useTemplateRef('dialog')

// while it is made again, the last result stays on screen
const ready = computed(() => p.value.status === 'ready')
watch(ready, (r) => { if (!r) tab.value = 'sticker' })
const shown = ref({ src: image(p.value, 'thumb'), w: 5, h: (5 * p.value.input[1]) / p.value.input[0] })
watch(p, (q) => {
  if (q.status === 'ready') shown.value = { src: image(q, 'preview'), w: q.width_in ?? 0, h: q.height_in ?? 0 }
}, { immediate: true, deep: true })
const working = computed(() => (ready.value || p.value.status === 'failed' ? '' : p.value.step ? steps[p.value.step] : 'Waiting'))

// the mat's squares are real: one inch (or cm) at the sticker's finished size
const perInch = computed(() => {
  const { w, h } = shown.value
  return Math.min((room.value.w * 0.88) / w, (room.value.h * 0.88) / h)
})
const square = computed(() => (unit.value === 'in' ? perInch.value : perInch.value / 2.54))

const watcher = new ResizeObserver(([e]) => (room.value = { w: e!.contentRect.width, h: e!.contentRect.height }))
onMounted(() => watcher.observe(stage.value!))
onBeforeUnmount(() => watcher.disconnect())

useCover(dialog, (e) => {
  if (question.value || busyField(e)) return
  if (e.key === 'Escape') emit('close')
  if (tab.value === 'sticker' && !(e.target as HTMLElement).matches('input') && props.many) {
    if (e.key === 'ArrowRight') emit('step', 1)
    if (e.key === 'ArrowLeft') emit('step', -1)
  }
})
async function away() {
  if (await remove([p.value])) emit('close')
}
</script>

<template>
  <section ref="dialog" class="detail" role="dialog" aria-modal="true" :aria-label="p.name" tabindex="-1">
    <header>
      <button type="button" class="btn" aria-label="All stickers" @click="$emit('close')"><BackIcon /><span class="long">All stickers</span></button>
      <h2><NameField :name="p.name" :save="(name) => rename(p.id, name)" aria-label="Name of the sticker" /></h2>
      <span class="grow" />
      <template v-if="many">
        <button type="button" class="btn quiet" aria-label="Previous picture" @click="$emit('step', -1)"><PreviousIcon /></button>
        <button type="button" class="btn quiet" aria-label="Next picture" @click="$emit('step', 1)"><NextIcon /></button>
      </template>
      <button type="button" class="btn main" :disabled="!ready" @click="get((w) => api.download(p.id, w))"><DownloadIcon />Download</button>
    </header>

    <div class="seg tabs" role="tablist">
      <button type="button" role="tab" :aria-selected="tab === 'sticker'" :aria-pressed="tab === 'sticker'" @click="tab = 'sticker'"><SizeIcon />Size</button>
      <button type="button" role="tab" :aria-selected="tab === 'touch'" :aria-pressed="tab === 'touch'" :disabled="!ready" @click="tab = 'touch'"><TouchIcon />Touch up</button>
      <button type="button" role="tab" :aria-selected="tab === 'fix'" :aria-pressed="tab === 'fix'" :disabled="!ready" @click="tab = 'fix'">
        <CutoutIcon />Fix the cutout<i v-if="p.missing.length && !p.strokes_count" class="dot" title="Part may be missing" />
      </button>
      <button type="button" role="tab" :aria-selected="tab === 'split'" :aria-pressed="tab === 'split'" :disabled="!ready" @click="tab = 'split'"><SplitIcon />Split</button>
    </div>

    <div v-show="tab === 'sticker'" ref="stage" class="stage mat ruled" :style="{ '--square': `${square}px` }">
      <Pic
        :src="shown.src" :alt="`Finished sticker of ${p.name}`"
        :style="{ width: `${shown.w * perInch}px`, height: `${shown.h * perInch}px` }"
      />
      <div v-if="working" class="working" role="status"><span>{{ working }}</span><progress :value="p.progress" :aria-label="working" /></div>
      <span class="scale">1 square = 1 {{ unit }}</span>
    </div>
    <div v-show="tab === 'sticker'" class="side">
      <div v-if="!ready" class="result">
        <strong>{{ working ? 'Making it again' : 'That did not work' }}</strong>
        <span v-if="working" class="hint">Your settings and brush work stay.</span>
        <span v-else class="hint bad">{{ p.error }} <button type="button" class="link" @click="retry(p.id)">Try again</button></span>
      </div>
      <div v-else class="result">
        <strong>{{ sizeText(p) }}</strong>
        <span class="hint">Type this size in Design Space.</span>
        <p v-for="w in warnings(p)" :key="w" class="tag warn">{{ w }}</p>
        <p v-if="(p.pieces ?? 0) > 1" class="hint">A thicker outline can join the pieces. Or erase the loose bits. Are they separate things? <button type="button" class="link" @click="tab = 'split'">Split them</button></p>
        <p v-if="p.missing.length && !p.strokes_count" class="tag maybe">
          Part may be missing. <button type="button" class="link" @click="tab = 'fix'">Have a look</button>
        </p>
      </div>
      <SettingsPanel :settings="[p.settings]" :ids="[p.id]" @change="(s, ids) => change(ids[0]!, s)" />
      <div class="foot">
        <button v-if="many" type="button" class="btn" @click="useForAll(p)"><AllIcon />Use these for all stickers</button>
        <button type="button" class="btn" :disabled="!ready" @click="get((w) => api.cutLine(p.id, w))"><CutLineIcon />Download the cut line (SVG)</button>
        <button type="button" class="btn quiet" @click="away"><RemoveIcon />Remove</button>
      </div>
    </div>

    <TouchEditor v-if="tab === 'touch'" :picture="p" @done="tab = 'sticker'" />
    <BrushEditor v-if="tab === 'fix'" :picture="p" />
    <SplitEditor v-if="tab === 'split'" :picture="p" @done="$emit('split')" @fix="tab = 'fix'" />
  </section>
</template>
