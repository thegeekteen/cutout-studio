<script setup lang="ts">
import type { PhotoSettings } from '~/types' // by name: the browser has another one
import { NO_LIGHT, tone } from '~/utils/core/light'
import type { Pixels } from '~/utils/core/pixels'

const { autoLight } = usePictures()

/** Light and colour of one or several photos. With a `sample`, each look is shown on it. */
const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; sample?: Pixels }>()
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]]; live: [Light] }>()
const { mine, set, flush } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))
defineExpose({ flush, set })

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
  <div class="grid gap-5">
    <UButton :icon="AutoIcon" :label="busy ? 'Looking…' : 'Improve automatically'" :disabled="busy" @click="byItself" />
    <BaseGroup label="Look" :mixed="mine.look === undefined">
      <div class="grid grid-cols-4 gap-1.5">
        <button
          v-for="(name, look) in NAMES" :key="look" type="button" :aria-pressed="mine.look === look"
          class="grid min-w-0 justify-items-center gap-1 rounded-[10px] border-2 p-1 text-[12.5px]/4 transition-colors"
          :class="[mine.look === look ? 'border-accent bg-accent/10' : sample ? 'border-transparent hover:bg-raised' : 'border-line hover:bg-raised', sample ? 'content-start' : 'min-h-10 content-center']" @click="set({ look })"
        >
          <canvas v-if="sample" ref="chips" class="h-[52px] w-full rounded-md object-cover" aria-hidden="true" /><span>{{ name }}</span>
        </button>
      </div>
    </BaseGroup>
    <BaseAmount v-for="(name, k) in MAIN" :key="k" :label="name" middle :min="-100" :reset="0" :model-value="mine[k]" :text="says(mine[k])" @update:model-value="(v) => set({ [k]: v }, 200)" />
    <BaseFold label="More">
      <BaseAmount v-for="(name, k) in MORE" :key="k" :label="name" :middle="k !== 'edges'" :min="k === 'edges' ? 0 : -100" :start="0" :reset="0" :model-value="mine[k]" :text="says(mine[k])" @update:model-value="(v) => set({ [k]: v }, 200)" />
    </BaseFold>
    <UButton :icon="RestoreIcon" label="Undo all light changes" variant="ghost" :disabled="same" @click="set({ ...NO_LIGHT })" />
  </div>
</template>
