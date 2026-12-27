<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Settings } from '../api'
import { usePanel } from '../panel'
import { PAPER, unit } from '../store'
import ColourPick from './ColourPick.vue'
import MixedMark from './MixedMark.vue'
import UnitSwitch from './UnitSwitch.vue'

const props = defineProps<{ settings: Settings[]; ids: string[] }>()
const emit = defineEmits<{ change: [Partial<Settings>, string[]] }>()
const { mine, set } = usePanel<Settings>(props, (s, ids) => emit('change', s, ids), () => showSize())

const sizeText = ref('')
watch(unit, () => showSize())
// "fit" and "exact" can be the same for all while the exact sizes differ
const fits = computed(() => mine.size_in === null)
const exactly = computed(() => typeof mine.size_in === 'number' || (mine.size_in === undefined && props.settings.every((s) => s.size_in !== null)))

const factor = computed(() => (unit.value === 'in' ? 1 : 2.54))
const typing = ref(false)
function showSize() {
  if (!typing.value) sizeText.value = mine.size_in == null ? '' : String(+(mine.size_in * factor.value).toFixed(2))
}
showSize()
const wrongSize = ref(false)
function typeSize(text: string) {
  sizeText.value = text
  const v = parseFloat(text.replace(',', '.')) / factor.value
  wrongSize.value = !(v >= 1 && v <= 23)
  if (!wrongSize.value) set({ size_in: +v.toFixed(4) }, 350)
}
function exact() {
  if (!exactly.value) set({ size_in: 6 })
  wrongSize.value = false
  showSize()
}
function fit() {
  wrongSize.value = false
  set({ size_in: null })
}

</script>

<template>
  <div class="settings">
    <fieldset>
      <legend>Size <MixedMark v-if="mine.size_in === undefined" /></legend>
      <div class="seg">
        <button type="button" :aria-pressed="fits" @click="fit">Fit the page</button>
        <button type="button" :aria-pressed="exactly" @click="exact">Exact size</button>
      </div>
      <div v-if="exactly" class="row">
        <label class="grow">Longest side
          <input
            type="text" inputmode="decimal" :value="sizeText" :placeholder="mine.size_in === undefined ? 'Mixed' : ''" :aria-invalid="wrongSize"
            @focus="typing = true" @blur="((typing = false), (wrongSize = false), showSize())"
            @input="typeSize(($event.target as HTMLInputElement).value)"
          />
        </label>
        <UnitSwitch />
      </div>
      <p v-if="wrongSize" class="hint bad">Between {{ (1 * factor).toFixed(1) }} and {{ (23 * factor).toFixed(1) }} {{ unit }}.</p>
      <div class="row">
        <span class="grow">Paper <MixedMark v-if="mine.paper === undefined" /></span>
        <div class="seg small">
          <button v-for="(label, id) in PAPER" :key="id" type="button" :aria-pressed="mine.paper === id" @click="set({ paper: id })">{{ label }}</button>
        </div>
      </div>
    </fieldset>

    <fieldset>
      <legend>Outline</legend>
      <label class="switch">
        <input
          type="checkbox" :checked="mine.outline === true" :indeterminate="mine.outline === undefined"
          @change="set({ outline: ($event.target as HTMLInputElement).checked })"
        />
        <span>Add an outline <MixedMark v-if="mine.outline === undefined" /></span>
      </label>
      <template v-if="mine.outline !== false">
        <label class="slider">
          <span>Thickness</span><output>{{ mine.outline_mm === undefined ? 'Mixed' : `${mine.outline_mm} mm` }}</output>
          <input
            type="range" min="0.5" max="10" step="0.5" :value="mine.outline_mm ?? 5"
            @input="set({ outline_mm: +($event.target as HTMLInputElement).value }, 120)"
          />
        </label>
        <label class="slider">
          <span>Smoothness</span><output>{{ mine.smooth ?? 'Mixed' }}</output>
          <input
            type="range" min="0" max="100" step="10" :value="mine.smooth ?? 50"
            @input="set({ smooth: +($event.target as HTMLInputElement).value }, 120)"
          />
        </label>
        <ColourPick :color="mine.color" @pick="(color, wait) => set({ color }, wait)" />
        <div class="row">
          <span class="grow">Enclosed gaps <MixedMark v-if="mine.fill_holes === undefined" /></span>
          <div class="seg small">
            <button type="button" :aria-pressed="mine.fill_holes === true" @click="set({ fill_holes: true })">Fill</button>
            <button type="button" :aria-pressed="mine.fill_holes === false" @click="set({ fill_holes: false })">Cut out</button>
          </div>
        </div>
      </template>
    </fieldset>
  </div>
</template>
