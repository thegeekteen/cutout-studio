<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import type { PhotoSettings } from '../api'
import { usePanel } from '../panel'
import { setBack, state } from '../store'
import ColourPick from './ColourPick.vue'
import MixedMark from './MixedMark.vue'

const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; growth?: number; back?: boolean; fresh?: boolean }>() // back: each has a picture to put behind it; fresh: for photos that are still to come
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]] }>()
const { mine, set, flush } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))
defineExpose({ flush })

const QUALITY = { 1: 'Original', 2: '2× larger', 4: '4× larger' }
const ALL = { keep: 'Keep', remove: 'Remove', color: 'Colour', blur: 'Blur', picture: 'Picture' } as const
const { picture: _, ...PLAIN } = ALL // a picture is put behind a photo, so there has to be one
const BACKGROUND: Partial<typeof ALL> = props.fresh ? PLAIN : ALL

const FORMAT = { auto: 'Auto', jpg: 'JPG', png: 'PNG', webp: 'WebP' } as const
const long = ref('')
const wrong = ref(false)
watch(() => mine.size_px, (v) => { if (!wrong.value) long.value = v ? String(v) : '' }, { immediate: true })
function limit() {
  const v = long.value.trim() === '' ? null : Number(long.value)
  wrong.value = v !== null && !(Number.isInteger(v) && v >= 16 && v <= 20000)
  if (!wrong.value) set({ size_px: v }, 500)
}
/** Open from the start when something in there is chosen. After that it is up to the user. */
const open = { border: !!mine.border || !!mine.round, file: mine.format !== 'auto' || mine.size_px !== null }

const picker = useTemplateRef('picker')
function pick(b: keyof typeof ALL) {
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
      <p v-else class="hint">As it came. 2× or 4× makes it sharper and larger.</p>
    </fieldset>
    <fieldset>
      <legend>Background <MixedMark v-if="mine.background === undefined" /></legend>
      <div class="seg" :class="{ shapes: !fresh }">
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
    <details class="more" :open="open.border">
      <summary>Border and corners</summary>
      <label class="slider">
        <span>Border</span><output>{{ mine.border === undefined ? 'Mixed' : mine.border ? `${mine.border} %` : 'None' }}</output>
        <input :value="mine.border ?? 0" type="range" min="0" max="20" step="0.5" @input="set({ border: +($event.target as HTMLInputElement).value }, 250)" />
      </label>
      <ColourPick v-if="mine.border !== 0" :color="mine.border_color" @pick="(border_color, wait) => set({ border_color }, wait)" />
      <label class="slider">
        <span>Round corners</span><output>{{ mine.round === undefined ? 'Mixed' : mine.round || 'None' }}</output>
        <input :value="mine.round ?? 0" type="range" min="0" max="100" @input="set({ round: +($event.target as HTMLInputElement).value }, 250)" />
      </label>
      <p v-if="mine.round === 100" class="hint">A square photo becomes a circle. The tab Crop makes it square.</p>
    </details>
    <details class="more" :open="open.file">
      <summary>Download as</summary>
      <div class="seg">
        <button v-for="(label, f) in FORMAT" :key="f" type="button" :aria-pressed="mine.format === f" @click="set({ format: f })">{{ label }}</button>
      </div>
      <p v-if="mine.format === 'auto'" class="hint">PNG when a part is see-through, otherwise JPG.</p>
      <p v-else-if="mine.format === 'jpg'" class="hint">See-through parts become white.</p>
      <div class="row">
        <label class="grow">
          <span>Longest side <MixedMark v-if="mine.size_px === undefined" /></span>
          <span class="row"><input v-model="long" type="text" inputmode="numeric" placeholder="Full" :aria-invalid="wrong" @input="limit" /> px</span>
        </label>
      </div>
      <p v-if="wrong" class="hint bad">A whole number from 16 to 20000, or nothing for the full size.</p>
      <p v-else class="hint">Makes it smaller, for example 1080 for Instagram. To make it larger, use Quality.</p>
    </details>
  </div>
</template>
