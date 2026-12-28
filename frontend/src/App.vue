<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import AskDialog from './components/AskDialog.vue'
import MoveDialog from './components/MoveDialog.vue'
import PagesDialog from './components/PagesDialog.vue'
import ProjectDialog from './components/ProjectDialog.vue'
import ProjectPage from './components/ProjectPage.vue'
import ProjectsPage from './components/ProjectsPage.vue'
import { CloseIcon } from './icons'
import { VIEWS, projectId, view } from './route'
import { addFiles, dismiss, enter, made, making, moving, naming, picking, question, state, unsaved } from './store'

const over = ref(false)
watch(projectId, enter, { immediate: true, flush: 'sync' })
const project = computed(() => state.projects?.find((q) => q.id === projectId.value))
watchEffect(() => (document.title = project.value ? `${project.value.name} - Cutout Studio` : 'Cutout Studio'))

/** Pictures or PDFs dropped or pasted: into the open project, or into a new one. */
function came(files?: FileList) {
  over.value = false
  if (!files?.length || question.value || naming.value || moving.value || picking.value) return
  if (projectId.value) addFiles(files, view.value)
  else naming.value = { files: [...files] }
}
onMounted(() => {
  addEventListener('paste', (e) => came(e.clipboardData?.files))
  addEventListener('beforeunload', (e) => { if (unsaved.size || making.value.length || state.uploading) e.preventDefault() })
})
</script>

<template>
  <!-- dragstart: a picture dragged from this very page would come back in as a new file -->
  <div class="app" @dragstart.prevent @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="came($event.dataTransfer?.files)">
    <ProjectPage v-if="projectId" :key="projectId" :project="project" />
    <ProjectsPage v-else />

    <ProjectDialog />
    <MoveDialog />
    <PagesDialog />
    <AskDialog />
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
