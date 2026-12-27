<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { image, type Picture, type Settings } from '../api'
import { change, changeAll, question, remove, sizeText, unit, warnings } from '../store'
import BrushEditor from './BrushEditor.vue'
import SettingsPanel from './SettingsPanel.vue'

const props = defineProps<{ picture: Picture; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number] }>()

const p = computed(() => props.picture)
const tab = ref<'sticker' | 'fix'>('sticker')
const stage = useTemplateRef('stage')
const room = ref({ w: 600, h: 600 })
const dialog = useTemplateRef('dialog')

// the mat's squares are real: one inch (or cm) at the sticker's finished size
const perInch = computed(() => {
  const w = p.value.width_in ?? 5, h = p.value.height_in ?? 5
  return Math.min((room.value.w * 0.88) / w, (room.value.h * 0.88) / h)
})
const square = computed(() => (unit.value === 'in' ? perInch.value : perInch.value / 2.54))

const watcher = new ResizeObserver(([e]) => (room.value = { w: e!.contentRect.width, h: e!.contentRect.height }))
function keys(e: KeyboardEvent) {
  if (question.value) return
  if ((e.target as HTMLElement).matches('input:not([type=range],[type=checkbox])')) return
  if (e.key === 'Escape') emit('close')
  if (tab.value === 'sticker' && !(e.target as HTMLElement).matches('input') && props.many) {
    if (e.key === 'ArrowRight') emit('step', 1)
    if (e.key === 'ArrowLeft') emit('step', -1)
  }
}
async function away() {
  if (await remove([p.value])) emit('close')
}
let before: Element | null = null
onMounted(() => {
  before = document.activeElement
  dialog.value?.focus()
  document.body.classList.add('locked')
  watcher.observe(stage.value!)
  addEventListener('keydown', keys)
})
onBeforeUnmount(() => {
  document.body.classList.remove('locked')
  watcher.disconnect()
  removeEventListener('keydown', keys)
  if (before instanceof HTMLElement) before.focus({ preventScroll: true })
})
</script>

<template>
  <section ref="dialog" class="detail" role="dialog" aria-modal="true" :aria-label="p.name" tabindex="-1">
    <header>
      <button type="button" class="btn" @click="$emit('close')">← All stickers</button>
      <h2>{{ p.name }}</h2>
      <span class="grow" />
      <template v-if="many">
        <button type="button" class="btn quiet" aria-label="Previous picture" @click="$emit('step', -1)">‹</button>
        <button type="button" class="btn quiet" aria-label="Next picture" @click="$emit('step', 1)">›</button>
      </template>
      <a class="btn main" :href="`/api/pictures/${p.id}/download`" download>Download</a>
    </header>

    <div class="seg tabs" role="tablist">
      <button type="button" role="tab" :aria-selected="tab === 'sticker'" :aria-pressed="tab === 'sticker'" @click="tab = 'sticker'">Size and outline</button>
      <button type="button" role="tab" :aria-selected="tab === 'fix'" :aria-pressed="tab === 'fix'" @click="tab = 'fix'">
        Fix the cutout<i v-if="p.missing.length && !p.strokes_count" class="dot" title="Part may be missing" />
      </button>
    </div>

    <div v-show="tab === 'sticker'" ref="stage" class="stage mat ruled" :style="{ '--square': `${square}px` }">
      <img
        :src="image(p, 'preview')" :alt="`Finished sticker of ${p.name}`"
        :style="{ width: `${(p.width_in ?? 0) * perInch}px`, height: `${(p.height_in ?? 0) * perInch}px` }"
      />
      <span class="scale">1 square = 1 {{ unit }}</span>
    </div>
    <div v-show="tab === 'sticker'" class="side">
      <div class="result">
        <strong>{{ sizeText(p) }}</strong>
        <span class="hint">Type this size in Design Space.</span>
        <p v-for="w in warnings(p)" :key="w" class="tag warn">{{ w }}</p>
        <p v-if="(p.pieces ?? 0) > 1" class="hint">A thicker outline can join the pieces. Or erase the loose bits.</p>
        <p v-if="p.missing.length && !p.strokes_count" class="tag maybe">
          Part may be missing. <button type="button" class="link" @click="tab = 'fix'">Have a look</button>
        </p>
      </div>
      <SettingsPanel :settings="p.settings" @change="(s: Partial<Settings>) => change(p.id, s)" />
      <div class="foot">
        <button v-if="many" type="button" class="btn" @click="changeAll({ ...p.settings })">Use these for all stickers</button>
        <a class="btn" :href="`/api/pictures/${p.id}/cut.svg`" download>Download the cut line (SVG)</a>
        <button type="button" class="btn quiet" @click="away">Remove</button>
      </div>
    </div>

    <BrushEditor v-if="tab === 'fix'" :picture="p" />
  </section>
</template>
