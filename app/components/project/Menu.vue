<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { copying, duplicate, removeProject } = useProjects()
const { get, making, state } = useStudio()
const { svgToo } = useSheets()

const props = defineProps<{ project: Project }>()
const { projectId, toProject, toProjects } = useWhere()

async function again() {
  const from = state.project
  const copy = await duplicate(props.project)
  if (copy && from && from === state.project) toProject(copy.id) // from inside a project: go on in the copy
}
async function away() {
  if ((await removeProject(props.project)) && projectId.value === props.project.id) toProjects()
}

const items = computed<DropdownMenuItem[]>(() => [
  ...(props.project.ready ? [{ label: 'Download everything', icon: DownloadIcon, disabled: !!making.value.length, onSelect: () => void get((w) => api.downloadProject(props.project.id, svgToo.value, w)) }] : []),
  { label: copying.value.has(props.project.id) ? 'Making a copy…' : 'Duplicate', icon: CopyIcon, disabled: copying.value.has(props.project.id), onSelect: () => void again() },
  { label: 'Delete', icon: RemoveIcon, color: 'error', onSelect: () => void away() },
])
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton :icon="MoreIcon" variant="ghost" square class="max-md:size-11" :aria-label="`More for ${project.name}`" />
  </UDropdownMenu>
</template>
