<script setup lang="ts">
import { sheetImage, type SheetBrief } from '../api'
import { CloseIcon } from '../icons'
import { removeSheet, renameSheet } from '../store'
import NameField from './NameField.vue'
import Pic from './Pic.vue'

defineProps<{ sheet: SheetBrief }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <li class="tile">
    <button type="button" class="face page mat" :aria-label="`Edit ${sheet.name}`" @click="$emit('open')">
      <Pic :src="sheetImage(sheet)" alt="" />
    </button>
    <div class="about">
      <NameField :name="sheet.name" :save="(name) => renameSheet(sheet.id, name)" aria-label="Name of the sheet" />
      <button type="button" class="btn quiet x" :aria-label="`Delete ${sheet.name}`" @click="removeSheet(sheet)"><CloseIcon /></button>
    </div>
    <p class="size">{{ sheet.count }} {{ sheet.count === 1 ? 'sticker' : 'stickers' }}, {{ sheet.pages }} {{ sheet.pages === 1 ? 'page' : 'pages' }}</p>
  </li>
</template>
