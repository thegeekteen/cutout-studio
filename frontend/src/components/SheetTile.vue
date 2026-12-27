<script setup lang="ts">
import type { SheetBrief } from '../api'
import { removeSheet, renameSheet } from '../store'

const props = defineProps<{ sheet: SheetBrief }>()
defineEmits<{ open: [] }>()

function named(e: Event) {
  const input = e.target as HTMLInputElement
  const name = input.value.trim()
  if (name && name !== props.sheet.name) renameSheet(props.sheet.id, name)
  else input.value = props.sheet.name
}
</script>

<template>
  <li class="tile">
    <button type="button" class="face page mat" :aria-label="`Edit ${sheet.name}`" @click="$emit('open')">
      <img :src="`/api/sheets/${sheet.id}/preview.png?v=${sheet.revision}`" alt="" />
    </button>
    <div class="about">
      <input class="name" :value="sheet.name" aria-label="Name of the sheet" spellcheck="false" maxlength="80" @change="named" @keydown.enter="($event.target as HTMLElement).blur()" />
      <button type="button" class="btn quiet x" :aria-label="`Delete ${sheet.name}`" @click="removeSheet(sheet)">✕</button>
    </div>
    <p class="size">{{ sheet.count }} {{ sheet.count === 1 ? 'sticker' : 'stickers' }}, {{ sheet.pages }} {{ sheet.pages === 1 ? 'page' : 'pages' }}</p>
  </li>
</template>
