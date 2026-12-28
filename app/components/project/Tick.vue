<script setup lang="ts">
/** The box in the corner of a picture. What it is in says whether it is a button. */
defineProps<{ on: boolean }>()
</script>

<template>
  <span class="grid size-[26px] place-items-center rounded-[7px] border-2 transition-colors" :class="on ? 'border-accent bg-accent text-on-accent' : 'border-white/65 bg-black/35 text-transparent'"><DoneIcon class="stroke-3" /></span>
</template>
