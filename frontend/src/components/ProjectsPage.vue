<script setup lang="ts">
import { computed } from 'vue'
import { AddIcon, NewProjectIcon } from '../icons'
import { naming, state } from '../store'
import BackupPanel from './BackupPanel.vue'
import ProjectTile from './ProjectTile.vue'

const progress = computed(() => {
  if (state.uploading) return `Adding ${state.uploading}…`
  const n = state.projects?.reduce((n, q) => n + q.busy, 0)
  return n ? `${n} to go` : ''
})
const make = () => (naming.value = { files: [] })
</script>

<template>
  <header>
    <h1>Cutout Studio</h1>
    <span v-if="progress" class="progress" role="status">{{ progress }}</span>
    <span class="grow" />
    <button v-if="state.projects?.length" type="button" class="btn main" @click="make"><AddIcon />New project</button>
  </header>

  <p v-if="state.health?.message" class="banner" role="status">{{ state.health.message }}</p>

  <main v-if="state.projects?.length" class="projects">
    <h2>Projects</h2>
    <ul class="grid">
      <ProjectTile v-for="q in state.projects" :key="q.id" :project="q" />
    </ul>
    <BackupPanel />
  </main>
  <main v-else-if="state.projects" class="empty">
    <button type="button" class="drop mat" @click="make">
      <NewProjectIcon />
      <strong>Make your first project</strong>
      <span>A project keeps the stickers, sheets and photos of one job together.</span>
      <span>Click to start, or drop pictures here.</span>
    </button>
    <BackupPanel />
  </main>
</template>
