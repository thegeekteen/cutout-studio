<script setup lang="ts">
/** Two colours of a scheme, also while another one is in use. */
defineProps<{ scheme: Scheme; mode: 'dark' | 'light' }>()
</script>

<template>
  <span class="grid place-items-center" :class="mode" :data-scheme="scheme" :style="{ background: mode === 'dark' ? 'var(--panel)' : 'var(--ground)' }"><i class="h-3 w-6.5 rounded-full" style="background: var(--accent)" /></span>
</template>
