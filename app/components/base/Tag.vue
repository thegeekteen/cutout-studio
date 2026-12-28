<script setup lang="ts">
/** Something about a picture that is worth a look (`maybe`) or that will go wrong (`warn`). */
defineProps<{ kind: 'warn' | 'maybe' }>()
</script>

<template>
  <p class="w-fit max-w-full rounded-md px-2 py-0.5 text-[13px] font-semibold wrap-anywhere" :class="kind === 'warn' ? 'bg-warn text-on-warn' : 'bg-accent/15 text-accent'"><slot /></p>
</template>
