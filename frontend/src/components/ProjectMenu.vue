<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { api, type Project } from '../api'
import { CopyIcon, DownloadIcon, MoreIcon, RemoveIcon } from '../icons'
import { toProject } from '../route'
import { copying, duplicate, get, making, removeProject, state, svgToo } from '../store'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ gone: [] }>()
const open = ref(false)
const box = useTemplateRef('box')

async function again() {
  open.value = false
  const from = state.project
  const copy = await duplicate(props.project)
  if (copy && from && from === state.project) toProject(copy.id) // from inside a project: go on in the copy
}
async function away() {
  open.value = false
  if (await removeProject(props.project)) emit('gone')
}

const outside = (e: Event) => { if (!box.value?.contains(e.target as Node)) open.value = false }
onMounted(() => { addEventListener('pointerdown', outside); addEventListener('focusin', outside) })
onBeforeUnmount(() => { removeEventListener('pointerdown', outside); removeEventListener('focusin', outside) })
</script>

<template>
  <div ref="box" class="menu" @keydown.esc.stop="open = false">
    <button type="button" class="btn quiet x" :aria-label="`More for ${project.name}`" :aria-expanded="open" @click="open = !open"><MoreIcon /></button>
    <div v-if="open" class="items">
      <button v-if="project.ready" type="button" :disabled="!!making.length" @click="open = false; get((w) => api.downloadProject(project.id, svgToo, w))"><DownloadIcon />Download everything</button>
      <button type="button" :disabled="copying.has(project.id)" @click="again"><CopyIcon />{{ copying.has(project.id) ? 'Making a copy…' : 'Duplicate' }}</button>
      <button type="button" class="bad" @click="away"><RemoveIcon />Delete</button>
    </div>
  </div>
</template>
