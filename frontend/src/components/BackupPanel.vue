<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from '../api'
import { get, making, openBackup, opening, state } from '../store'

const zip = ref<HTMLInputElement>(), folder = ref<HTMLInputElement>()
const room = ref<Awaited<ReturnType<typeof api.room>>>()
onMounted(async () => (room.value = await api.room().catch(() => undefined)))
const size = (n: number) => (n < 1e9 ? `${Math.max(Math.round(n / 1e6), 1)} MB` : `${(n / 1e9).toFixed(1)} GB`)

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  openBackup([...(input.files ?? [])])
  input.value = ''
}
</script>

<template>
  <section class="backup" aria-label="Backup">
    <p>
      Your projects are kept in this browser, on this device only.
      <template v-if="state.projects?.length">Save a backup now and then: they are gone when you clear the data of this site.</template>
      <template v-if="room && room.used > 1e7"> In use: {{ size(room.used) }}, models included.</template>
    </p>
    <div class="row">
      <button v-if="state.projects?.length" type="button" class="btn" :disabled="!!making" @click="get(api.saveBackup)">Save a backup</button>
      <button type="button" class="btn" :disabled="opening !== null" @click="zip?.click()">{{ opening === null ? 'Open a backup' : `Opening… ${Math.round(opening * 100)} %` }}</button>
      <button type="button" class="btn quiet" :disabled="opening !== null" title="The data folder of the first version of Cutout Studio" @click="folder?.click()">Open an old data folder</button>
    </div>
    <input ref="zip" type="file" accept=".zip,application/zip" hidden @change="picked" />
    <input ref="folder" type="file" webkitdirectory hidden @change="picked" />
  </section>
</template>
