<script setup lang="ts">
/** What counts for the whole app, not for a picture. */
const { settings } = useDialogs()
const part = ref<AppPart>('look') // stays while the dialog fades away
watch(settings, (s) => { if (s) part.value = s })
const PARTS: Choice<AppPart>[] = [
  { value: 'look', label: 'Appearance', icon: ColoursIcon }, { value: 'speed', label: 'Speed and quality', icon: SpeedIcon },
  { value: 'files', label: 'Units and files', icon: SizeIcon }, { value: 'backup', label: 'Backup', icon: BackupIcon },
]
</script>

<template>
  <UModal :open="!!settings" title="Settings" :content="dialog" :ui="{ content: 'max-w-[820px]', header: 'pb-4 border-b border-line', body: 'p-0 sm:p-0 flex max-md:flex-col min-h-[420px]' }" @update:open="settings = null">
    <template #body>
      <nav aria-label="Settings" class="grid flex-none content-start gap-0.5 border-line p-3 max-md:grid-cols-2 max-md:border-b md:w-[220px] md:border-r">
        <button
          v-for="p in PARTS" :key="p.value" type="button" :aria-pressed="part === p.value" class="flex min-h-11 items-center gap-2.5 rounded-[9px] px-3 text-left font-semibold transition-colors max-md:px-2 max-md:text-sm/4"
          :class="part === p.value ? 'bg-raised text-ink' : 'text-soft hover:bg-raised hover:text-ink'" @click="settings = p.value"
        >
          <component :is="p.icon" />{{ p.label }}
        </button>
      </nav>
      <div class="min-w-0 flex-1 p-5 md:px-6">
        <AppLook v-if="part === 'look'" />
        <AppSpeed v-else-if="part === 'speed'" />
        <AppFiles v-else-if="part === 'files'" />
        <AppBackup v-else />
      </div>
    </template>
  </UModal>
</template>
