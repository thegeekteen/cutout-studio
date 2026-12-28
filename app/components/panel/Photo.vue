<script setup lang="ts">
import type { PhotoSettings } from '~/types' // by name: the browser has another one

const { setBack } = usePictures()
const { state } = useStudio()

const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; growth?: number; back?: boolean; fresh?: boolean }>() // back: each has a picture to put behind it; fresh: for photos that are still to come
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]] }>()
const { mine, set, flush } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))
defineExpose({ flush })

const QUALITY: Choice<1 | 2 | 4>[] = [{ value: 1, label: 'Original' }, { value: 2, label: '2× larger' }, { value: 4, label: '4× larger' }]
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
  <div class="grid gap-6">
    <BaseGroup label="Quality" :mixed="mine.quality === undefined">
      <BaseChoice label="Quality" :options="QUALITY" :model-value="mine.quality" @pick="(quality) => set({ quality })" />
      <p class="-mt-0.5 text-[13px] text-soft">
        <template v-if="mine.quality !== 1 && growth === 1">This photo is very large already, so it stays as it is.</template>
        <template v-else-if="growth && mine.quality && mine.quality !== 1 && growth < mine.quality">Sharpens. This photo is large already, so it only gets {{ growth }}× larger.</template>
        <template v-else-if="mine.quality !== 1">
          Sharpens and enlarges. Fine detail is guessed, so check faces and small text.
          <template v-if="state.health?.device === 'cpu'"> Large photos can take many minutes.</template>
        </template>
        <template v-else>As it came. 2× or 4× makes it sharper and larger.</template>
      </p>
    </BaseGroup>
    <BaseGroup label="Background" :mixed="mine.background === undefined">
      <BaseChoice label="Background" :cols="fresh ? 4 : 3" :options="choices(BACKGROUND)" :model-value="mine.background" @pick="pick" />
      <BaseColourPick v-if="mine.background === 'color'" :color="mine.color" @pick="(color, wait) => set({ color }, wait)" />
      <BaseAmount v-if="mine.background === 'blur'" label="How much" :model-value="mine.blur" :min="1" :start="40" @update:model-value="(blur) => set({ blur }, 250)" />
      <UButton v-if="mine.background === 'picture'" label="Choose another picture" @click="picker?.click()" />
      <input ref="picker" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="picked" />
    </BaseGroup>
    <div class="border-b border-line">
      <BaseFold label="Border and corners" :open="open.border">
        <BaseAmount label="Border" :model-value="mine.border" :text="mine.border ? `${mine.border} %` : 'None'" :max="20" :step="0.5" :start="0" :reset="0" @update:model-value="(border) => set({ border }, 250)" />
        <BaseColourPick v-if="mine.border !== 0" label="Border colour" :color="mine.border_color" @pick="(border_color, wait) => set({ border_color }, wait)" />
        <BaseAmount label="Round corners" :model-value="mine.round" :text="mine.round ? String(mine.round) : 'None'" :start="0" :reset="0" @update:model-value="(round) => set({ round }, 250)" />
        <p v-if="mine.round === 100" class="text-[13px] text-soft">A square photo becomes a circle. The tab Crop makes it square.</p>
      </BaseFold>
      <BaseFold label="Download as" :open="open.file">
        <BaseChoice label="Download as" :options="choices(FORMAT)" :model-value="mine.format" @pick="(format) => set({ format })" />
        <p v-if="mine.format === 'auto'" class="text-[13px] text-soft">PNG when a part is see-through, otherwise JPG.</p>
        <p v-else-if="mine.format === 'jpg'" class="text-[13px] text-soft">See-through parts become white.</p>
        <label class="flex items-center gap-2.5">
          <span class="flex-1">Longest side <BaseMixed v-if="mine.size_px === undefined" /></span>
          <UInput class="w-20" inputmode="numeric" :model-value="long" placeholder="Full" :aria-invalid="wrong" :color="wrong ? 'error' : undefined" :highlight="wrong" @update:model-value="(v) => { long = String(v); limit() }" /> px
        </label>
        <p v-if="wrong" class="text-[13px] text-warn" role="alert">A whole number from 16 to 20000, or nothing for the full size.</p>
        <p v-else class="text-[13px] text-soft">Makes it smaller, for example 1080 for Instagram. To make it larger, use Quality.</p>
      </BaseFold>
    </div>
  </div>
</template>
