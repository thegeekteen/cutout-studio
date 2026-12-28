<script setup lang="ts">
/** Settings that belong together, with a small heading. */
defineProps<{ label: string; mixed?: boolean }>()
</script>

<template>
  <fieldset class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
    <legend class="mb-2.5 text-[13px] font-semibold text-soft">{{ label }} <BaseMixed v-if="mixed" /></legend>
    <slot />
  </fieldset>
</template>
