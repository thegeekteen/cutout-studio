<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { Settings } from '../api'
import { PAPER, unit } from '../store'
import UnitSwitch from './UnitSwitch.vue'

const props = defineProps<{ settings: Settings }>()
const emit = defineEmits<{ change: [Partial<Settings>] }>()

const mine = reactive({ ...props.settings })
let unsent: Partial<Settings> = {}
let timer = 0
const sizeText = ref('')

// what the server says wins, except for what is still being changed here
watch(() => props.settings, (s) => { Object.assign(mine, s, unsent); showSize() }, { deep: true })
watch(unit, showSize)

function set(change: Partial<Settings>, wait = 0) {
  Object.assign(mine, change)
  Object.assign(unsent, change)
  clearTimeout(timer)
  timer = window.setTimeout(send, wait)
}
function send() {
  clearTimeout(timer)
  if (Object.keys(unsent).length) emit('change', unsent)
  unsent = {}
}
onBeforeUnmount(send)

const factor = computed(() => (unit.value === 'in' ? 1 : 2.54))
const typing = ref(false)
function showSize() {
  if (!typing.value) sizeText.value = mine.size_in === null ? '' : String(+(mine.size_in * factor.value).toFixed(2))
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
  if (mine.size_in === null) set({ size_in: 6 })
  wrongSize.value = false
  showSize()
}
function fit() {
  wrongSize.value = false
  set({ size_in: null })
}

const swatches = ['#ffffff', '#000000', '#ffd447', '#ff7aa8', '#6fc3ff']
</script>

<template>
  <div class="settings">
    <fieldset>
      <legend>Size</legend>
      <div class="seg">
        <button type="button" :aria-pressed="mine.size_in === null" @click="fit">Fit the page</button>
        <button type="button" :aria-pressed="mine.size_in !== null" @click="exact">Exact size</button>
      </div>
      <div v-if="mine.size_in !== null" class="row">
        <label class="grow">Longest side
          <input
            type="text" inputmode="decimal" :value="sizeText" :aria-invalid="wrongSize"
            @focus="typing = true" @blur="((typing = false), (wrongSize = false), showSize())"
            @input="typeSize(($event.target as HTMLInputElement).value)"
          />
        </label>
        <UnitSwitch />
      </div>
      <p v-if="wrongSize" class="hint bad">Between {{ (1 * factor).toFixed(1) }} and {{ (23 * factor).toFixed(1) }} {{ unit }}.</p>
      <div class="row">
        <span class="grow">Paper</span>
        <div class="seg small">
          <button v-for="(label, id) in PAPER" :key="id" type="button" :aria-pressed="mine.paper === id" @click="set({ paper: id })">{{ label }}</button>
        </div>
      </div>
    </fieldset>

    <fieldset>
      <legend>Outline</legend>
      <label class="switch">
        <input type="checkbox" :checked="mine.outline" @change="set({ outline: ($event.target as HTMLInputElement).checked })" />
        <span>Add an outline</span>
      </label>
      <template v-if="mine.outline">
        <label class="slider">
          <span>Thickness</span><output>{{ mine.outline_mm }} mm</output>
          <input
            type="range" min="0.5" max="10" step="0.5" :value="mine.outline_mm"
            @input="set({ outline_mm: +($event.target as HTMLInputElement).value }, 120)"
          />
        </label>
        <label class="slider">
          <span>Smoothness</span><output>{{ mine.smooth }}</output>
          <input
            type="range" min="0" max="100" step="10" :value="mine.smooth"
            @input="set({ smooth: +($event.target as HTMLInputElement).value }, 120)"
          />
        </label>
        <div class="row">
          <span class="grow">Colour</span>
          <div class="swatches">
            <button
              v-for="c in swatches" :key="c" type="button" :style="{ background: c }" :aria-label="`Colour ${c}`"
              :aria-pressed="mine.color === c" @click="set({ color: c })"
            />
            <label class="pick" :class="{ on: !swatches.includes(mine.color) }" :style="{ '--c': mine.color }" title="Any colour">
              <input type="color" aria-label="Any colour" :value="mine.color" @input="set({ color: ($event.target as HTMLInputElement).value }, 150)" />
            </label>
          </div>
        </div>
        <div class="row">
          <span class="grow">Enclosed gaps</span>
          <div class="seg small">
            <button type="button" :aria-pressed="mine.fill_holes" @click="set({ fill_holes: true })">Fill</button>
            <button type="button" :aria-pressed="!mine.fill_holes" @click="set({ fill_holes: false })">Cut out</button>
          </div>
        </div>
      </template>
    </fieldset>
  </div>
</template>
