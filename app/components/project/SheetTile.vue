<script setup lang="ts">
const { removeSheet, renameSheet } = useSheets()

defineProps<{ sheet: SheetBrief }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <li class="flex min-w-0 items-center gap-3.5 rounded-[14px] border border-line bg-panel p-2.5 pr-2">
    <button type="button" class="grid h-22 w-20 flex-none place-items-center rounded-[9px] bg-mat p-1.5 transition-[filter] hover:brightness-115" :aria-label="`Edit ${sheet.name}`" @click="$emit('open')">
      <BasePic :src="sheetImage(sheet)" alt="" class="max-h-full min-h-0 max-w-full rounded-[3px] bg-white/8 object-contain" />
    </button>
    <div class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5">
      <BaseNameField class="-ml-1.5" :name="sheet.name" :save="(name) => renameSheet(sheet.id, name)" aria-label="Name of the sheet" />
      <p class="text-[13px] text-soft">{{ sheet.count }} {{ sheet.count === 1 ? 'sticker' : 'stickers' }}, {{ sheet.pages }} {{ sheet.pages === 1 ? 'page' : 'pages' }}</p>
    </div>
    <UButton :icon="CloseIcon" variant="ghost" size="sm" square class="max-md:size-10" :aria-label="`Delete ${sheet.name}`" @click="removeSheet(sheet)" />
  </li>
</template>
