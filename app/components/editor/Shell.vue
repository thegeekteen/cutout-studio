<script setup lang="ts">
/**
 * The frame around every editor: name, undo and download on top, the tools on the left (below, on phones). The tool that is
 * open puts two things in it: a `.stage`, and an EditorSide with its settings. What it tells `useDesk` is shown on top.
 */
defineProps<{
  name: string; what: string // "sticker": for screen readers
  back: string; tabs?: EditorTab[]; tab?: string; many?: boolean; ready: boolean; rename: (name: string) => unknown
}>()
defineEmits<{ close: []; step: [number]; download: []; go: [string] }>()

const el = useTemplateRef('el')
useCover(el)
const desk = useOpenDesk()
const saving = computed(() => desk.value?.saving?.value)
const undoable = computed(() => !!desk.value?.undo)
</script>

<template>
  <section ref="el" class="fixed inset-0 z-20 grid grid-rows-[auto_minmax(0,1fr)] bg-ground outline-0" role="dialog" aria-modal="true" :aria-label="name" tabindex="-1">
    <header class="flex min-w-0 items-center *:data-[slot=base]:shrink-0 gap-2 border-b border-line bg-panel px-4 py-3 max-md:gap-1 max-md:px-2 max-md:py-2">
      <UButton :icon="BackIcon" variant="ghost" class="max-md:size-11 max-md:px-0" :aria-label="back" @click="$emit('close')"><span class="max-md:hidden">{{ back }}</span></UButton>
      <h1 class="min-w-0"><BaseNameField class="field-sizing-content max-w-full min-w-20 text-[17px] font-bold" :name="name" :save="rename" :aria-label="`Name of the ${what}`" /></h1>
      <span v-if="saving !== undefined" role="status" class="text-[13px] whitespace-nowrap" :class="saving === 'failed' ? 'text-warn' : 'text-soft max-md:hidden'">
        <template v-if="saving === 'failed'">Not saved. <button type="button" class="font-semibold underline" @click="desk?.save?.()">Save again</button></template>
        <template v-else>{{ saving ? 'Saving…' : 'Saved' }}</template>
      </span>
      <span class="flex-1" />
      <template v-if="undoable">
        <UButton :icon="UndoIcon" variant="ghost" square class="max-md:size-11" aria-label="Undo" title="Undo (Ctrl+Z)" :disabled="!desk?.canUndo?.value" @click="desk?.undo?.()" />
        <UButton :icon="RedoIcon" variant="ghost" square class="max-md:size-11" aria-label="Redo" title="Redo (Ctrl+Y)" :disabled="!desk?.canRedo?.value" @click="desk?.redo?.()" />
      </template>
      <span v-if="many && undoable" class="mx-1.5 h-6 w-px bg-line max-md:hidden" />
      <template v-if="many">
        <UButton :icon="PreviousIcon" variant="ghost" square class="max-md:size-11" :class="{ 'max-md:hidden': undoable }" :aria-label="`Previous ${what}`" @click="$emit('step', -1)" />
        <UButton :icon="NextIcon" variant="ghost" square class="max-md:size-11" :class="{ 'max-md:hidden': undoable }" :aria-label="`Next ${what}`" @click="$emit('step', 1)" />
      </template>
      <UButton :icon="DownloadIcon" color="primary" variant="solid" class="ml-1 max-md:size-11 max-md:px-0" aria-label="Download" :disabled="!ready" @click="$emit('download')"><span class="max-md:hidden">Download</span></UButton>
    </header>

    <div
      class="grid min-h-0 max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[minmax(0,1fr)_auto_auto]"
      :class="tabs ? 'grid-cols-[88px_minmax(0,1fr)_300px] lg:grid-cols-[88px_minmax(0,1fr)_340px]' : 'grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px]'"
    >
      <nav v-if="tabs" aria-label="Tools" class="thin-scroll flex flex-col gap-1 overflow-y-auto border-r border-line bg-panel px-2 py-2.5 max-md:order-last max-md:flex-row max-md:gap-0.5 max-md:border-t max-md:border-r-0 max-md:p-1.5">
        <button
          v-for="t in tabs" :key="t.id" type="button" :aria-pressed="t.id === tab" :disabled="t.disabled" :title="t.dot ?? t.title"
          class="relative grid min-h-[62px] shrink-0 content-center justify-items-center gap-1.5 rounded-[11px] text-[12.5px]/4 font-semibold transition-colors disabled:opacity-45 max-md:min-h-14 max-md:min-w-0 max-md:flex-1 max-md:gap-1 max-md:text-[11.5px]/4"
          :class="t.id === tab ? 'bg-on text-ink light:bg-raised light:text-accent' : 'text-soft enabled:hover:bg-raised enabled:hover:text-ink'" @click="$emit('go', t.id)"
        >
          <component :is="t.icon" class="size-[23px]" />{{ t.label }}
          <i v-if="t.dot" class="absolute top-2 right-5 size-2 rounded-full bg-accent max-md:right-[22%]" />
        </button>
      </nav>
      <slot />
    </div>
  </section>
</template>
