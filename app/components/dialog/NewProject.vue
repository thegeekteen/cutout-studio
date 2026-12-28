<script setup lang="ts">
const { addFiles } = usePictures()
const { naming } = useDialogs()
const { newProject } = useProjects()
const { toProject } = useWhere()

const open = computed({ get: () => !!naming.value, set: (on) => { if (!on) naming.value = null } })
const files = ref<File[]>([]) // stays while the dialog fades away
const name = ref('')
const kind = ref<Kind>('sticker')
const busy = ref(false)
const pdf = computed(() => files.value.some(isPdf))
const about = computed(() => {
  const n = files.value.length, what = pdf.value ? 'file' : 'picture'
  return n ? `${n === 1 ? `Your ${what} goes` : `Your ${n} ${what}s go`} into it.${pdf.value ? ' You choose the pages of a PDF next.' : ''}` : ''
})

watch(naming, (n) => {
  if (!n) return
  files.value = n.files
  name.value = ''
  kind.value = pdf.value ? 'photo' : 'sticker'
})
async function make() {
  if (busy.value || !naming.value) return
  busy.value = true
  const q = await newProject(name.value)
  busy.value = false
  if (!q) return // the reason is on the screen, and the files are still here
  naming.value = null
  toProject(q.id, kind.value)
  if (files.value.length) addFiles(files.value, kind.value, q.id)
}
</script>

<template>
  <UModal v-model:open="open" title="New project" :description="about" :close="false" :content="dialog" :ui="{ content: 'max-w-[420px]' }">
    <template #body>
      <form id="new-project" class="grid gap-4" @submit.prevent="make">
        <label class="grid gap-1.5 text-[13px] font-semibold text-soft">Name<UInput v-model="name" maxlength="80" placeholder="New project" autocomplete="off" spellcheck="false" autofocus /></label>
        <BaseGroup :label="files.length ? 'Add as' : 'Start with'">
          <BaseChoice v-model="kind" :label="files.length ? 'Add as' : 'Start with'" :options="choices(VIEWS, VIEW_ICONS)" />
          <p class="text-[13px] text-soft">Every project has room for both.</p>
        </BaseGroup>
      </form>
    </template>
    <template #footer>
      <UButton class="flex-1" label="Cancel" @click="open = false" />
      <UButton class="flex-1" type="submit" form="new-project" label="Make project" color="primary" variant="solid" :disabled="busy" />
    </template>
  </UModal>
</template>
