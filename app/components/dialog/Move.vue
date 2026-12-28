<script setup lang="ts">
const { sheetsWith } = usePictures()
const { moving } = useDialogs()
const { moveTo, newProject } = useProjects()
const { state } = useStudio()

const pictures = shallowRef<Picture[]>([]) // stays while the dialog fades away
const name = ref('')
const busy = ref(false)
const others = computed(() => state.projects?.filter((q) => q.id !== state.project) ?? [])
const sheets = computed(() => sheetsWith(pictures.value))
const what = computed(() => (pictures.value.length === 1 ? pictures.value[0]!.name : `${pictures.value.length} pictures`))

watch(moving, (m) => {
  if (!m) return
  pictures.value = m
  name.value = ''
})
async function go(to?: string) {
  if (busy.value || !moving.value) return
  busy.value = true
  const id = to ?? (await newProject(name.value))?.id
  if (id && (await moveTo(moving.value, id))) moving.value = null
  busy.value = false
}
</script>

<template>
  <UModal :open="!!moving" :title="`Move ${what} to`" :description="sheets.length ? `${pictures.length === 1 ? 'It leaves' : 'They leave'} ${sheets.join(', ')}.` : ''" :close="false" :content="dialog" :ui="{ content: 'max-w-[420px]' }" @update:open="moving = null">
    <template #body>
      <ul v-if="others.length" class="thin-scroll -mx-2 mb-4 grid max-h-[40dvh] gap-0.5 overflow-auto">
        <li v-for="q in others" :key="q.id">
          <button type="button" class="flex w-full items-center gap-3 rounded-[10px] p-2 text-left enabled:hover:bg-raised disabled:opacity-45" :disabled="busy" @click="go(q.id)">
            <span class="size-11 flex-none rounded-lg bg-mat p-1"><BasePic v-if="q.faces[0]" :src="image(q.faces[0], 'thumb')" alt="" class="size-full object-contain" /></span>
            <span class="grid min-w-0"><strong class="truncate font-semibold">{{ q.name }}</strong><small class="text-[13px] text-soft">{{ contents(q) || 'Empty' }}</small></span>
          </button>
        </li>
      </ul>
      <form class="grid gap-1.5" @submit.prevent="go()">
        <label for="move-new" class="text-[13px] font-semibold text-soft">{{ others.length ? 'Or a new project' : 'A new project' }}</label>
        <span class="flex gap-2"><UInput id="move-new" v-model="name" maxlength="80" placeholder="New project" autocomplete="off" spellcheck="false" /><UButton type="submit" label="Make and move" :disabled="busy" /></span>
      </form>
    </template>
    <template #footer><UButton class="flex-1" label="Cancel" @click="moving = null" /></template>
  </UModal>
</template>
