<script setup lang="ts">
const { enter, state } = useStudio()
const { naming, settings } = useDialogs()
const { open } = useMenu()

enter('')
const progress = computed(() => {
  if (state.uploading) return `Adding ${state.uploading}…`
  const n = state.projects?.reduce((n, q) => n + q.busy, 0)
  return n ? `${n} to go` : ''
})
const make = () => (naming.value = { files: [] })
</script>

<template>
  <div class="thin-scroll flex h-full flex-col overflow-y-auto">
    <header class="sticky top-0 z-2 flex items-center gap-3 bg-ground px-5.5 py-3.5 max-md:px-3 max-md:py-2.5">
      <UButton :icon="MenuIcon" variant="ghost" class="size-11 px-0 lg:hidden" aria-label="Menu" @click="open = true" />
      <h1 class="text-[21px] font-bold tracking-tight">Projects</h1>
      <span v-if="progress" class="text-soft tabular-nums" role="status">{{ progress }}</span>
      <span class="flex-1" />
      <UButton v-if="state.projects?.length" :icon="AddIcon" label="New project" color="primary" variant="solid" class="max-md:min-h-11" @click="make" />
    </header>
    <ProjectBanner />
    <main class="grid gap-8 px-5.5 pt-1 pb-8 max-md:px-3.5">
      <ul v-if="state.projects?.length" class="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-4.5 gap-y-6 max-md:grid-cols-2 max-md:gap-x-3">
        <ProjectTile v-for="q in state.projects" :key="q.id" :project="q" />
      </ul>
      <AppBig v-else-if="state.projects" title="Make your first project" :icon="NewProjectIcon" @click="make">
        <span>A project keeps the stickers, sheets and photos of one job together.</span>
        <span>Click to start, or drop pictures here.</span>
      </AppBig>
      <p v-if="state.projects" class="max-w-[62ch] text-[13px] text-soft">
        Your projects are kept in this browser, on this device only.
        <button type="button" class="font-semibold underline" @click="settings = 'backup'">{{ state.projects.length ? 'Save a backup' : 'Open a backup' }}</button>
      </p>
    </main>
  </div>
</template>
