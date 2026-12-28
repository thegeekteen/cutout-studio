<script setup lang="ts">
/** The top of a panel: what it is about, or the most important number. */
defineProps<{ title: string; hint?: string; big?: boolean }>()
</script>

<template>
  <div class="grid gap-1">
    <h2 class="font-bold wrap-anywhere tabular-nums" :class="big ? 'text-2xl/7 tracking-tight' : 'text-[17px]/6'">{{ title }}</h2>
    <p v-if="hint || $slots.default" class="text-[13px] text-soft"><slot>{{ hint }}</slot></p>
  </div>
</template>
