<script setup lang="ts">
/** What went wrong, until it is read, and files that are being made. */
const { dismiss, made, making, state } = useStudio()
</script>

<template>
  <!-- over the dialogs too: a backup is made in one -->
  <Teleport to="body">
    <div data-messages>
      <div v-if="making.length" aria-live="polite" class="pointer-events-auto fixed top-4 left-1/2 z-60 grid -translate-x-1/2 grid-cols-[auto_auto_auto] items-center gap-x-2.5 gap-y-1 rounded-full bg-accent py-2 pr-2 pl-4.5 font-semibold whitespace-nowrap text-on-accent shadow-xl">
        <span role="status" :class="{ 'row-span-2': made === null }">Preparing your file…</span>
        <template v-if="made !== null">
          <b class="min-w-[3.2em] text-right tabular-nums" aria-hidden="true">{{ Math.floor(made * 100) }} %</b>
          <progress class="col-span-2 h-1.5 w-full" :value="made" aria-label="Preparing your file" />
        </template>
        <button type="button" class="col-start-3 row-span-2 row-start-1 min-h-8 rounded-full bg-on-accent px-3.5 text-accent hover:opacity-90" @click="making.forEach((m) => m.cancel())">Cancel</button>
      </div>
      <div role="alert" aria-live="assertive" class="pointer-events-auto fixed bottom-4 left-1/2 z-60 grid max-h-[50dvh] w-[min(520px,calc(100vw-24px))] -translate-x-1/2 gap-2 overflow-auto">
        <p v-for="n in state.notes" :key="n.id" class="flex items-start justify-between gap-3 rounded-[10px] bg-warn py-2.5 pr-2.5 pl-3.5 font-semibold wrap-anywhere text-on-warn shadow-xl">
          {{ n.text }}<button type="button" class="grid size-6 flex-none place-items-center" aria-label="Dismiss" @click="dismiss(n.id)"><CloseIcon /></button>
        </p>
      </div>
    </div>
  </Teleport>
</template>
