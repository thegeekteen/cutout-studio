<script setup lang="ts">
const { copying, renameProject } = useProjects()

defineProps<{ project: Project }>()
const { openProject } = useWhere()
const face = (p: Project['faces'][number]) => (p.status !== 'ready' ? image(p, 'thumb') : p.kind === 'photo' ? look(p, 300) : image(p, 'preview'))
</script>

<template>
  <li class="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
    <button
      type="button" class="grid aspect-4/3 w-full gap-2.5 rounded-[14px] bg-mat p-4 outline-offset-2 transition-[filter] hover:brightness-115 max-md:aspect-square max-md:gap-1.5 max-md:p-2.5"
      :class="project.faces.length > 1 ? 'grid-cols-2 grid-rows-2' : 'grid-cols-1 grid-rows-1'" :aria-label="`Open ${project.name}`" @click="openProject(project)"
    >
      <BasePic v-for="p in project.faces" :key="p.id" :src="face(p)" alt="" lazy class="size-full min-h-0 min-w-0 object-contain" />
      <span v-if="!project.faces.length" class="place-self-center text-[13px] text-white/75">Nothing in it yet</span>
    </button>
    <div class="grid grid-cols-[minmax(0,1fr)] gap-0.5">
      <div class="flex items-center gap-1"><BaseNameField class="-ml-1.5 flex-1" :name="project.name" :save="(name) => renameProject(project.id, name)" aria-label="Project name" /><ProjectMenu :project="project" /></div>
      <p class="text-[13px] text-soft tabular-nums">{{ copying.has(project.id) ? 'Making a copy…' : contents(project) || 'Empty' }}</p>
      <BaseTag v-if="project.busy" kind="maybe" class="mt-1">{{ project.busy }} to go</BaseTag>
    </div>
  </li>
</template>
