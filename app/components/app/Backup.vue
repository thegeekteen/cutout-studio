<script setup lang="ts">
const { get, making, state } = useStudio()
const { openBackup, opening } = useProjects()

const zip = ref<HTMLInputElement>()
const room = ref<Awaited<ReturnType<typeof api.room>>>()
onMounted(async () => (room.value = await api.room().catch(() => undefined)))
const size = (n: number) => (n < 1e9 ? `${Math.max(Math.round(n / 1e6), 1)} MB` : `${(n / 1e9).toFixed(1)} GB`)

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  openBackup(input.files?.[0])
  input.value = ''
}
</script>

<template>
  <div class="grid gap-4">
    <p>
      Your projects are kept in this browser, on this device only.
      <template v-if="state.projects?.length">Save a backup now and then: they are gone when you clear the data of this site.</template>
    </p>
    <p v-if="room && room.used > 1e7" class="text-soft">In use: {{ size(room.used) }}, models included.</p>
    <div class="flex flex-wrap gap-2">
      <UButton v-if="state.projects?.length" :icon="BackupIcon" label="Save a backup" :disabled="!!making.length" @click="get(api.saveBackup)" />
      <UButton :icon="OpenIcon" :label="opening === null ? 'Open a backup' : `Opening… ${Math.round(opening * 100)} %`" :disabled="opening !== null" @click="zip?.click()" />
    </div>
    <p class="text-[13px] text-soft">Opening a backup never replaces what is there.</p>
    <input ref="zip" type="file" accept=".zip,application/zip" hidden @change="picked" />
  </div>
</template>
