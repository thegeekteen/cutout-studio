<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type { Light, LookName, PhotoSettings } from '../api'
import { NO_LIGHT, tone } from '../core/light'
import type { Pixels } from '../core/pixels'
import { AutoIcon, RestoreIcon } from '../icons'
import { usePanel } from '../panel'
import { autoLight } from '../store'
import MixedMark from './MixedMark.vue'

/** Light and colour of one or several photos. With a `sample`, each look is shown on it. */
const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; sample?: Pixels }>()
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]]; live: [Light] }>()
const { mine, set, flush } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))
defineExpose({ flush })

const NAMES: Record<LookName, string> = { none: 'None', vivid: 'Vivid', sunny: 'Sunny', cool: 'Cool', faded: 'Faded', mono: 'Black & white', old: 'Old', drama: 'Drama' }
const MAIN = { light: 'Brightness', contrast: 'Contrast', vivid: 'Colour', warm: 'Warmth' } as const
const MORE = { shadows: 'Shadows', highlights: 'Highlights', edges: 'Dark corners' } as const
const keys = Object.keys(NO_LIGHT) as (keyof Light)[]
const same = computed(() => keys.every((k) => mine[k] === NO_LIGHT[k]))
const now = computed(() => Object.fromEntries(keys.map((k) => [k, mine[k] ?? NO_LIGHT[k]])) as unknown as Light)
watch(now, (l) => emit('live', l), { immediate: true })
const says = (v?: number) => (v === undefined ? 'Mixed' : v > 0 ? `+${v}` : `${v}`)

const busy = ref(false)
async function byItself() {
  busy.value = true
  flush()
  await autoLight([...props.ids])
  busy.value = false
}

const chips = useTemplateRef<HTMLCanvasElement[]>('chips')
watch(() => props.sample, async (p) => {
  await nextTick()
  if (p) chips.value?.forEach((c, i) => {
    const look = Object.keys(NAMES)[i] as LookName
    const out = tone({ ...p, data: new Uint8ClampedArray(p.data) }, { ...NO_LIGHT, look })
    c.width = p.width
    c.height = p.height
    c.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
  })
}, { immediate: true })
</script>

<template>
  <div class="settings light">
    <button type="button" class="btn" :disabled="busy" @click="byItself"><AutoIcon />{{ busy ? 'Looking…' : 'Improve automatically' }}</button>
    <fieldset>
      <legend>Look <MixedMark v-if="mine.look === undefined" /></legend>
      <div class="looks" :class="{ bare: !sample }">
        <button v-for="(name, look) in NAMES" :key="look" type="button" :aria-pressed="mine.look === look" @click="set({ look })">
          <canvas v-if="sample" ref="chips" aria-hidden="true" /><span>{{ name }}</span>
        </button>
      </div>
    </fieldset>
    <label v-for="(name, k) in MAIN" :key="k" class="slider">
      <span>{{ name }}</span><output>{{ says(mine[k]) }}</output>
      <input :value="mine[k] ?? 0" type="range" min="-100" max="100" @input="set({ [k]: +($event.target as HTMLInputElement).value }, 200)" @dblclick="set({ [k]: 0 })" />
    </label>
    <details class="more">
      <summary>More</summary>
      <label v-for="(name, k) in MORE" :key="k" class="slider">
        <span>{{ name }}</span><output>{{ says(mine[k]) }}</output>
        <input :value="mine[k] ?? 0" type="range" :min="k === 'edges' ? 0 : -100" max="100" @input="set({ [k]: +($event.target as HTMLInputElement).value }, 200)" @dblclick="set({ [k]: 0 })" />
      </label>
    </details>
    <button type="button" class="btn quiet" :disabled="same" @click="set({ ...NO_LIGHT })"><RestoreIcon />Undo all light changes</button>
  </div>
</template>
