<script setup lang="ts">
/** A slider with its name and value. Without a value the chosen pictures differ. A double click brings `reset` back. */
const props = withDefaults(defineProps<{
  label: string; modelValue?: number; min?: number; max?: number; step?: number; text?: string
  start?: number // where the thumb stands while they differ
  ends?: [string, string] // what less and more mean, instead of the name and the value
  middle?: boolean // counts from the middle, such as brightness
  reset?: number; disabled?: boolean
}>(), { modelValue: undefined, min: 0, max: 100, step: 1, text: undefined, start: undefined, ends: undefined, reset: undefined })
const emit = defineEmits<{ 'update:modelValue': [number]; done: [number] }>()

const THUMB = 18
const now = computed(() => props.modelValue ?? props.start ?? (props.middle ? 0 : (props.min + props.max) / 2))
const share = (v: number) => Math.min(Math.max((v - props.min) / (props.max - props.min), 0), 1)
const at = (s: number) => `calc(${s * 100}% + ${(0.5 - s) * THUMB}px)` // the thumb stays inside the track
const bar = computed(() => {
  const s = share(now.value), from = props.middle ? share(0) : 0
  const [a, b] = [Math.min(s, from), Math.max(s, from)]
  return { left: from || props.middle ? at(a) : '0', right: `calc(100% - ${at(b)})` }
})
const id = useId()
</script>

<template>
  <div class="grid gap-1.5">
    <div v-if="ends" class="flex justify-between gap-3"><span :id="id" class="sr-only">{{ label }}</span><span v-for="e in ends" :key="e">{{ e }}</span></div>
    <div v-else class="flex justify-between gap-3">
      <span :id="id">{{ label }}</span>
      <output class="text-soft tabular-nums">{{ modelValue === undefined ? 'Mixed' : (text ?? modelValue) }}</output>
    </div>
    <div class="relative flex h-6 items-center" @dblclick="reset !== undefined && emit('update:modelValue', reset)">
      <span class="absolute inset-x-0 h-1.5 rounded-full bg-line" />
      <span class="absolute h-1.5 rounded-full bg-accent" :class="{ 'opacity-45': disabled || modelValue === undefined }" :style="bar" />
      <USlider
        class="absolute inset-0" :model-value="now" :min="min" :max="max" :step="step" :disabled="disabled" :aria-labelledby="id" :aria-valuetext="modelValue === undefined ? 'Mixed' : text"
        :ui="{ track: 'bg-transparent h-6', range: 'bg-transparent', thumb: 'size-[18px] bg-accent ring-3 ring-panel after:absolute after:-inset-3' }"
        @update:model-value="(v) => emit('update:modelValue', v as number)" @change="emit('done', now)"
      />
    </div>
  </div>
</template>
