<script setup lang="ts">
const { addFiles } = usePictures()
const { dismiss, made, making, state, unsaved } = useStudio()
const { moving, naming, picking, question } = useDialogs()

const { projectId, view } = useWhere()
const over = ref(false)
const project = computed(() => state.projects?.find((q) => q.id === projectId.value))
useHead({ title: () => (project.value ? `${project.value.name} - Cutout Studio` : 'Cutout Studio') })

/** Pictures or PDFs dropped or pasted: into the open project, or into a new one. */
function came(files?: FileList) {
  over.value = false
  if (!files?.length || question.value || naming.value || moving.value || picking.value) return
  if (projectId.value) addFiles(files, view.value)
  else naming.value = { files: [...files] }
}
const pasted = (e: ClipboardEvent) => came(e.clipboardData?.files)
const leaving = (e: BeforeUnloadEvent) => { if (unsaved.size || making.value.length || state.uploading) e.preventDefault() }
onMounted(() => { addEventListener('paste', pasted); addEventListener('beforeunload', leaving) })
onBeforeUnmount(() => { removeEventListener('paste', pasted); removeEventListener('beforeunload', leaving) })
</script>

<template>
  <!-- dragstart: a picture dragged from this very page would come back in as a new file -->
  <div class="app" @dragstart.prevent @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="came($event.dataTransfer?.files)">
    <NuxtPage />

    <DialogNewProject />
    <DialogMove />
    <DialogPages />
    <DialogAsk />
    <div v-if="over" class="dropping" @dragleave="over = false">{{ projectId ? `Drop to add to ${VIEWS[view]}` : 'Drop to start a new project' }}</div>
    <div v-if="making.length" class="making">
      <span role="status">Preparing your file…</span>
      <template v-if="made !== null">
        <b aria-hidden="true">{{ Math.floor(made * 100) }} %</b>
        <progress :value="made" aria-label="Preparing your file" />
      </template>
      <button type="button" class="btn" @click="making.forEach((m) => m.cancel())">Cancel</button>
    </div>
    <div class="notes" role="alert">
      <p v-for="n in state.notes" :key="n.id">{{ n.text }} <button type="button" aria-label="Dismiss" @click="dismiss(n.id)"><CloseIcon /></button></p>
    </div>
  </div>
</template>
