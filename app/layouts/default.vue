<script setup lang="ts">
/** The menu at the side, the open page, and everything that can come over it. */
const { addFiles } = usePictures()
const { making, pending, state, unsaved } = useStudio()
const { moving, naming, picking, question, settings } = useDialogs()
const { projectId, covered, view } = useWhere()
const { open, folded } = useMenu()

const project = computed(() => state.projects?.find((q) => q.id === projectId.value))
useHead({ title: () => (project.value ? `${project.value.name} - Cutout Studio` : 'Cutout Studio') })

/** Pictures or PDFs dropped or pasted: into the open project, or into a new one. */
const over = ref(false)
function came(files?: FileList) {
  over.value = false
  if (!files?.length || question.value || naming.value || moving.value || picking.value || settings.value) return
  if (projectId.value) addFiles(files, view.value)
  else naming.value = { files: [...files] }
}
const pasted = (e: ClipboardEvent) => came(e.clipboardData?.files)
const leaving = (e: BeforeUnloadEvent) => { if (unsaved.size || pending.value || making.value.length || state.uploading) e.preventDefault() }
/** Dialogs are outside of this element. Without this, the browser would open a file that is dropped on one, in place of the app. */
const caught = (e: DragEvent) => e.preventDefault()
const HEARS = [['paste', pasted], ['beforeunload', leaving], ['dragover', caught], ['drop', caught]] as [string, EventListener][]
onMounted(() => HEARS.forEach(([what, f]) => addEventListener(what, f)))
onBeforeUnmount(() => HEARS.forEach(([what, f]) => removeEventListener(what, f)))
</script>

<template>
  <!-- dragstart: a picture dragged from this very page would come back in as a new file -->
  <div class="flex h-dvh" @dragstart.prevent @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="came($event.dataTransfer?.files)">
    <aside :inert="covered" class="flex flex-none flex-col border-r border-line bg-panel max-lg:hidden" :class="folded ? 'w-16' : 'w-62'">
      <AppSideMenu :narrow="folded">
        <template #fold><UButton data-stay :icon="folded ? UnfoldIcon : FoldIcon" variant="ghost" square :aria-label="folded ? 'Unfold the menu' : 'Fold the menu'" @click="folded = !folded" /></template>
      </AppSideMenu>
    </aside>
    <USlideover v-model:open="open" side="left" title="Projects" :content="dialog" :ui="{ content: 'max-w-[306px]' }">
      <template #content>
        <AppSideMenu @gone="open = false"><template #fold><UButton data-stay :icon="CloseIcon" variant="ghost" class="size-11 px-0" aria-label="Close the menu" @click="open = false" /></template></AppSideMenu>
      </template>
    </USlideover>
    <div class="min-w-0 flex-1"><slot /></div>

    <AppSettings />
    <DialogNewProject />
    <DialogMove />
    <DialogPages />
    <DialogAsk />
    <AppMessages />
    <div v-if="over" class="fixed inset-0 z-50 grid place-items-center border-4 border-dashed border-accent bg-ground/90 text-3xl font-bold" @dragleave="over = false">{{ projectId ? `Drop to add to ${VIEWS[view]}` : 'Drop to start a new project' }}</div>
  </div>
</template>
