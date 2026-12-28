<script setup lang="ts">
const { contents, copying, renameProject } = useStudio()

defineProps<{ project: Project }>()
const { openProject } = useWhere()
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
