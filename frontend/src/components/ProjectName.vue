<script setup lang="ts">
import type { Project } from '../api'
import { renameProject } from '../store'

const props = defineProps<{ project: Project }>()

function named(e: Event) {
  const input = e.target as HTMLInputElement
  const name = input.value.trim()
  if (name && name !== props.project.name) renameProject(props.project.id, name)
  else input.value = props.project.name
}
</script>

<template>
  <input class="name" :value="project.name" aria-label="Project name" spellcheck="false" maxlength="80" @change="named" @keydown.enter="($event.target as HTMLElement).blur()" />
</template>
