<script setup lang="ts">
/** How far something is, 0 to 1. For on the mat, which is always dark. */
defineProps<{ value: number; label: string }>()
</script>

<template>
  <div role="progressbar" :aria-label="label" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(value * 100)" class="h-1.5 overflow-hidden rounded-full bg-white/20">
    <div class="h-full rounded-full bg-mark transition-[width] duration-400" :style="{ width: `${value * 100}%` }" />
  </div>
</template>
