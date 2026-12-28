<script setup lang="ts">
import type { Component } from 'vue'

/** What can be done with the ticked pictures. On phones it is at the bottom, with a button for their settings. */
const props = defineProps<{ count: number; of: number; ready: number; sheets: boolean; arranging: boolean; making: boolean }>()
const panel = defineModel<boolean>('panel', { required: true })
const emit = defineEmits<{ all: []; clear: []; sheet: []; move: []; download: []; remove: [] }>()

const actions = computed(() => ([
  ...(props.ready && props.sheets ? [{ label: 'Make a sheet', short: 'Sheet', icon: SheetIcon, off: props.arranging, go: () => emit('sheet') }] : []),
  { label: 'Move', short: 'Move', icon: MoveToIcon, off: false, go: () => emit('move') },
  ...(props.ready ? [{ label: 'Download', short: 'Download', icon: DownloadIcon, off: props.making, go: () => emit('download') }] : []),
  { label: 'Remove', short: 'Remove', icon: RemoveIcon, off: false, go: () => emit('remove') },
] satisfies { label: string; short: string; icon: Component; off: boolean; go: () => void }[]))
const SMALL = 'grid min-h-14 content-center justify-items-center gap-1 rounded-[10px] text-[12.5px]/4 font-semibold disabled:opacity-45'
</script>

<template>
  <!-- in the middle of the pictures, not over the settings -->
  <div class="pointer-events-none relative z-1 @container col-start-1 row-start-3 self-end px-4 pb-5 max-md:hidden">
    <div role="toolbar" aria-label="Selected pictures" class="pointer-events-auto mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1.5 rounded-[14px] border border-line bg-panel py-2 pr-2.5 pl-4.5 shadow-xl @max-lg:gap-1 @max-lg:pr-2 @max-lg:pl-3 @max-lg:*:data-[tight]:px-2">
      <strong class="mr-1 whitespace-nowrap tabular-nums">{{ count }} selected</strong>
      <UButton v-if="count < of" data-tight variant="ghost" label="Select all" @click="$emit('all')" />
      <UButton data-tight variant="ghost" label="Clear" @click="$emit('clear')" />
      <UButton v-for="a in actions" data-tight :key="a.label" :icon="a.icon" :aria-label="a.label" :title="a.label" :color="a.label === 'Remove' ? 'error' : 'neutral'" :disabled="a.off" @click="a.go"><span v-if="a.label !== 'Remove'" class="@max-2xl:hidden">{{ a.label }}</span></UButton>
    </div>
  </div>
  <div role="toolbar" aria-label="Selected pictures" class="row-start-5 grid gap-1.5 border-t border-line bg-panel px-3 pt-2 pb-3 md:hidden">
    <div class="flex items-center gap-1">
      <strong class="flex-1 tabular-nums">{{ count }} selected</strong>
      <UButton v-if="count < of" variant="ghost" label="Select all" class="min-h-10" @click="$emit('all')" /><UButton variant="ghost" label="Clear" class="min-h-10" @click="$emit('clear')" />
    </div>
    <div class="grid auto-cols-fr grid-flow-col gap-1">
      <button type="button" :aria-expanded="panel" :class="[SMALL, panel ? 'bg-accent text-on-accent' : 'bg-raised']" @click="panel = !panel"><SettingsIcon class="size-[22px]" />Settings</button>
      <button v-for="a in actions" :key="a.label" type="button" :disabled="a.off" :class="SMALL" @click="a.go"><component :is="a.icon" class="size-[22px]" />{{ a.short }}</button>
    </div>
  </div>
</template>
