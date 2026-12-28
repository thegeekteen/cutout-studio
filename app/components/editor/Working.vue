<script setup lang="ts">
/** Over a stage, while the models work on its picture. */
defineProps<{ what: string; progress: number }>()
</script>

<template>
  <div class="pointer-events-none absolute top-1/2 left-1/2 z-2 grid min-w-[210px] -translate-1/2 justify-items-center gap-2.5 rounded-xl bg-black/75 px-5 py-4 font-semibold text-white" role="status"><span>{{ what }}</span><BaseProgress class="w-full" :value="progress" :label="what" /></div>
</template>
