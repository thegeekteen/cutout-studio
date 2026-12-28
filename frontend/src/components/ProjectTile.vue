<script setup lang="ts">
import { image, look, type Project } from '../api'
import { openProject } from '../route'
import { contents, copying, renameProject } from '../store'
import NameField from './NameField.vue'
import Pic from './Pic.vue'
import ProjectMenu from './ProjectMenu.vue'

defineProps<{ project: Project }>()
const face = (p: Project['faces'][number]) => (p.status !== 'ready' ? image(p, 'thumb') : p.kind === 'photo' ? look(p, 300) : image(p, 'preview'))
</script>

<template>
  <li class="tile">
    <button type="button" class="face mat folder" :class="{ one: project.faces.length === 1 }" :aria-label="`Open ${project.name}`" @click="openProject(project)">
      <Pic v-for="p in project.faces" :key="p.id" :src="face(p)" alt="" lazy />
      <span v-if="!project.faces.length" class="hint">Nothing in it yet</span>
    </button>
    <div class="about">
      <NameField :name="project.name" :save="(name) => renameProject(project.id, name)" aria-label="Project name" />
      <ProjectMenu :project="project" />
    </div>
    <p class="size">{{ copying.has(project.id) ? 'Making a copy…' : contents(project) || 'Empty' }}</p>
    <p v-if="project.busy" class="tag maybe">{{ project.busy }} to go</p>
  </li>
</template>
