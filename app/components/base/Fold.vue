<script setup lang="ts">
/** Settings that most people do not need all the time. */
const props = defineProps<{ label: string; open?: boolean }>()
const open = ref(props.open) // only from the start; after that it is up to the user
</script>

<template>
  <UCollapsible v-model:open="open" class="border-t border-line" :ui="{ content: 'grid gap-4' }">
    <button type="button" class="group flex min-h-11 w-full items-center justify-between font-semibold">
      {{ label }}<DownIcon class="text-soft transition-transform group-data-[state=open]:rotate-180" />
    </button>
    <template #content><slot /><span /></template>
  </UCollapsible>
</template>
