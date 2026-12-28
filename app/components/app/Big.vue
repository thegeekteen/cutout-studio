<script setup lang="ts">
import type { Component } from 'vue'

/** A large field to click, where there is nothing yet. */
defineProps<{ title: string; icon?: Component; as?: string }>()
defineEmits<{ click: [] }>()
</script>

<template>
  <component
    :is="as ?? 'button'" :type="as ? undefined : 'button'"
    class="grid min-h-[min(60dvh,560px)] w-full place-content-center justify-items-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-mat bg-[linear-gradient(#ffffff12_1px,transparent_1px),linear-gradient(90deg,#ffffff12_1px,transparent_1px)] bg-size-[48px_48px] p-6 text-center text-white transition-colors hover:border-accent"
    @click="$emit('click')"
  >
    <component :is="icon" v-if="icon" class="mb-1.5 size-13! stroke-[1.4]! text-mark" />
    <strong class="text-[26px]/8 font-bold tracking-tight max-md:text-[21px]/7">{{ title }}</strong>
    <span class="grid max-w-[60ch] gap-1 text-white/80"><slot /></span>
  </component>
</template>
