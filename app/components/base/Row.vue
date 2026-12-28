<script setup lang="ts">
/** A name on the left, a small control on the right. */
defineProps<{ label: string; mixed?: boolean }>()
</script>

<template>
  <div class="flex items-center justify-between gap-3"><span>{{ label }} <BaseMixed v-if="mixed" /></span><slot /></div>
</template>
