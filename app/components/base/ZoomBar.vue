<script setup lang="ts">
/** Moving and zooming, at the bottom of every stage. With `hand`, a switch for moving with one finger. */
defineProps<{ percent?: number }>()
const hand = defineModel<boolean | undefined>('hand', { default: undefined })
defineEmits<{ zoom: [number]; fit: [] }>()
</script>

<template>
  <div class="absolute bottom-4 left-1/2 z-2 flex -translate-x-1/2 cursor-default items-center rounded-xl border border-line bg-panel p-[3px] max-md:bottom-2.5" @pointerdown.stop @pointermove.stop>
    <UButton
      v-if="hand !== undefined" :icon="HandIcon" :variant="hand ? 'solid' : 'ghost'" :color="hand ? 'primary' : 'neutral'" square :aria-pressed="hand"
      aria-label="Move the picture" title="Move the picture (H, or hold space)" @click="hand = !hand"
    />
    <UButton :icon="LessIcon" variant="ghost" square aria-label="Zoom out" @click="$emit('zoom', 1 / 1.5)" />
    <output v-if="percent !== undefined" class="min-w-12 text-center text-[13px] text-soft tabular-nums">{{ Math.round(percent) }}%</output>
    <UButton v-else label="Fit" variant="ghost" class="px-2" @click="$emit('fit')" />
    <UButton :icon="AddIcon" variant="ghost" square aria-label="Zoom in" @click="$emit('zoom', 1.5)" />
    <UButton v-if="percent !== undefined" label="Fit" variant="ghost" class="px-2.5" @click="$emit('fit')" />
  </div>
</template>
