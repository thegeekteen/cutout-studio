<script setup lang="ts">
/** All projects, and the things that are about the whole app. `narrow`: only the pictures and icons. */
defineProps<{ narrow?: boolean }>()
defineEmits<{ gone: [] }>() // something was chosen: a menu that slid in can leave

const { state } = useStudio()
const { naming, settings } = useDialogs()
const { projectId, openProject, toProjects } = useWhere()
const face = (p: Project['faces'][number]) => (p.status !== 'ready' ? image(p, 'thumb') : p.kind === 'photo' ? look(p, 300) : image(p, 'preview'))
const ITEM = 'flex min-h-11 w-full items-center gap-2.5 rounded-[9px] px-2.5 font-semibold transition-colors'
</script>

<template>
  <nav aria-label="Projects" class="flex min-h-0 flex-1 flex-col gap-4 p-3" :class="{ 'items-center px-2': narrow }" @click="($event.target as HTMLElement).closest('a, button:not([data-stay])') && $emit('gone')">
    <div class="flex w-full items-center gap-2 text-[17px] font-bold" :class="narrow ? 'justify-center' : 'pl-2'">
      <template v-if="!narrow"><img src="/icon.svg" alt="" class="size-6.5" /><span class="flex-1 truncate">Cutout Studio</span></template>
      <slot name="fold" />
    </div>
    <UButton :icon="AddIcon" :label="narrow ? undefined : 'New project'" :square="narrow" aria-label="New project" :title="narrow ? 'New project' : undefined" @click="naming = { files: [] }" />
    <div class="flex min-h-0 w-full flex-1 flex-col gap-0.5">
      <button type="button" :class="[ITEM, projectId ? 'text-soft hover:bg-raised hover:text-ink' : 'bg-raised text-ink', { 'justify-center': narrow }]" :aria-current="projectId ? undefined : 'page'" title="All projects" @click="toProjects">
        <ProjectsIcon class="mx-1.5" /><span :class="{ 'sr-only': narrow }">All projects</span>
      </button>
      <ul class="thin-scroll grid min-h-0 content-start gap-0.5 overflow-y-auto">
        <li v-for="q in state.projects" :key="q.id">
          <button type="button" :class="[ITEM, q.id === projectId ? 'bg-raised text-ink' : 'text-soft hover:bg-raised hover:text-ink', { 'justify-center px-0!': narrow }]" :aria-current="q.id === projectId ? 'page' : undefined" :title="q.name" @click="openProject(q)">
            <span class="size-[30px] flex-none rounded-[7px] bg-mat p-[3px]"><BasePic v-if="q.faces[0]" :src="face(q.faces[0])" alt="" lazy class="block size-full object-contain" /></span>
            <span class="flex-1 truncate text-left" :class="{ 'sr-only': narrow }">{{ q.name }}</span>
            <span v-if="q.busy && !narrow" class="text-xs font-medium whitespace-nowrap text-soft">{{ q.busy }} to go</span>
          </button>
        </li>
      </ul>
    </div>
    <div class="grid w-full gap-0.5 border-t border-line pt-2.5">
      <button v-for="[part, icon, name] in ([['backup', BackupIcon, 'Backup'], ['look', AppIcon, 'Settings']] as const)" :key="part" type="button" :class="[ITEM, 'text-soft hover:bg-raised hover:text-ink', { 'justify-center': narrow }]" :title="name" @click="settings = part">
        <component :is="icon" class="mx-1.5" /><span :class="{ 'sr-only': narrow }">{{ name }}</span>
      </button>
    </div>
  </nav>
</template>
