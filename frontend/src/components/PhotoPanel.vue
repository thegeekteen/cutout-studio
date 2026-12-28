<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type { PhotoSettings } from '../api'
import { usePanel } from '../panel'
import { setBack, state } from '../store'
import ColourPick from './ColourPick.vue'
import MixedMark from './MixedMark.vue'

const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; growth?: number; back: boolean }>() // back: each has a picture to put behind it
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]] }>()
const { mine, set } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))

const QUALITY = { 1: 'Original', 2: '2× larger', 4: '4× larger' }
const BACKGROUND = { keep: 'Keep', remove: 'Remove', color: 'Colour', blur: 'Blur', picture: 'Picture' } as const

const picker = useTemplateRef('picker')
function pick(b: keyof typeof BACKGROUND) {
  if (b === 'picture' && !props.back) picker.value?.click()
  else set({ background: b })
}
function picked(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.[0]) void setBack([...props.ids], input.files[0])
  input.value = ''
}
</script>

<template>
  <div class="settings">
    <fieldset>
      <legend>Quality <MixedMark v-if="mine.quality === undefined" /></legend>
      <div class="seg">
        <button v-for="(label, q) in QUALITY" :key="q" type="button" :aria-pressed="mine.quality === +q" @click="set({ quality: +q as 1 | 2 | 4 })">{{ label }}</button>
      </div>
      <p v-if="mine.quality !== 1 && growth === 1" class="hint">This photo is very large already, so it stays as it is.</p>
      <p v-else-if="growth && mine.quality && mine.quality !== 1 && growth < mine.quality" class="hint">Sharpens. This photo is large already, so it only gets {{ growth }}× larger.</p>
      <p v-else-if="mine.quality !== 1" class="hint">
        Sharpens and enlarges. Fine detail is guessed, so check faces and small text.
        <template v-if="state.health?.device === 'cpu'"> Large photos can take many minutes.</template>
      </p>
      <p v-else class="hint">Keeps its size and look.</p>
    </fieldset>
    <fieldset>
      <legend>Background <MixedMark v-if="mine.background === undefined" /></legend>
      <div class="seg shapes">
        <button v-for="(label, b) in BACKGROUND" :key="b" type="button" :aria-pressed="mine.background === b" @click="pick(b)">{{ label }}</button>
      </div>
      <ColourPick v-if="mine.background === 'color'" :color="mine.color" @pick="(color, wait) => set({ color }, wait)" />
      <label v-if="mine.background === 'blur'" class="slider">
        <span>How much</span><output>{{ mine.blur ?? 'Mixed' }}</output>
        <input :value="mine.blur ?? 40" type="range" min="1" max="100" @input="set({ blur: +($event.target as HTMLInputElement).value }, 250)" />
      </label>
      <button v-if="mine.background === 'picture'" type="button" class="btn" @click="picker?.click()">Choose another picture</button>
      <input ref="picker" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="picked" />
    </fieldset>
  </div>
</template>
