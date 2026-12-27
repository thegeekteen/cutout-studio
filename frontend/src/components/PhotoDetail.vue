<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { look, type Photo } from '../api'
import { busyField, useCover } from '../dialog'
import { change, growth, makeSticker, pixels, question, remove, retry, steps, useForAll } from '../store'
import BrushEditor from './BrushEditor.vue'
import CompareStage from './CompareStage.vue'
import PhotoPanel from './PhotoPanel.vue'

const props = defineProps<{ picture: Photo; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number]; sticker: [] }>()

const p = computed(() => props.picture)
const tab = ref<'look' | 'fix'>('look')
const canFix = computed(() => p.value.editor_width !== null)
watch(canFix, (can) => { if (!can) tab.value = 'look' })
const dialog = useTemplateRef('dialog')

// while the models work on a change, the last result stays on screen
const after = ref<string | null>(null)
watch(p, (q) => { if (q.status === 'ready') after.value = look(q, 3200) }, { immediate: true, deep: true })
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
      <button type="button" class="btn" @click="$emit('close')">← All photos</button>
      <h2>{{ p.name }}</h2>
      <span class="grow" />
      <template v-if="many">
        <button type="button" class="btn quiet" aria-label="Previous photo" @click="$emit('step', -1)">‹</button>
        <button type="button" class="btn quiet" aria-label="Next photo" @click="$emit('step', 1)">›</button>
      </template>
      <a v-if="p.status === 'ready'" class="btn main" :href="`/api/pictures/${p.id}/download`" download>Download</a>
      <button v-else type="button" class="btn main" disabled>Download</button>
    </header>

    <div class="seg tabs" role="tablist">
      <button type="button" role="tab" :aria-selected="tab === 'look'" :aria-pressed="tab === 'look'" @click="tab = 'look'">Settings</button>
      <button
        type="button" role="tab" :aria-selected="tab === 'fix'" :aria-pressed="tab === 'fix'" :disabled="!canFix"
        :title="canFix ? undefined : 'For when the background is removed'" @click="tab = 'fix'"
      >
        Fix the cutout<i v-if="p.missing.length && !p.strokes_count" class="dot" title="Part may be missing" />
      </button>
    </div>

    <BrushEditor v-if="tab === 'fix'" :picture="p" />
    <template v-else>
      <CompareStage :before="`/api/pictures/${p.id}/before.png`" :after="after" :size="p.output" :working="working" :progress="p.progress" />
      <div class="side">
        <div class="result">
          <strong>{{ pixels(p.output) }}</strong>
          <span class="hint">{{ p.output[0] === p.input[0] ? 'The size it came in.' : `Was ${pixels(p.input)}.` }} Downloads as {{ p.see_through ? 'PNG' : 'JPG' }}.</span>
          <p v-if="p.missing.length && !p.strokes_count" class="tag maybe">
            Part may be missing. <button type="button" class="link" @click="tab = 'fix'">Have a look</button>
          </p>
          <p v-if="p.status === 'failed'" class="hint bad">That did not work: {{ p.error }} <button type="button" class="link" @click="retry(p.id)">Try again</button></p>
        </div>
        <PhotoPanel :settings="[p.settings]" :ids="[p.id]" :growth="growth(p)" @change="(s, ids) => change(ids[0]!, s)" />
        <div class="foot">
          <button type="button" class="btn" :disabled="making" @click="sticker">Make a sticker of this</button>
          <button v-if="many" type="button" class="btn" @click="useForAll(p)">Use these for all photos</button>
          <button type="button" class="btn quiet" @click="away">Remove</button>
        </div>
      </div>
    </template>
  </section>
</template>
