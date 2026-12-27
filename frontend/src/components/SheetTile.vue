<script setup lang="ts">
import type { SheetBrief } from '../api'
import { removeSheet } from '../store'

defineProps<{ sheet: SheetBrief }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <li class="tile">
    <button type="button" class="face page mat" :aria-label="`Edit ${sheet.name}`" @click="$emit('open')">
      <img :src="`/api/sheets/${sheet.id}/preview.png?v=${sheet.revision}`" alt="" />
    </button>
    <div class="about">
      <strong class="grow">{{ sheet.name }}</strong>
      <button type="button" class="btn quiet x" :aria-label="`Delete ${sheet.name}`" @click="removeSheet(sheet)">✕</button>
    </div>
    <p class="size">{{ sheet.count }} {{ sheet.count === 1 ? 'sticker' : 'stickers' }}, {{ sheet.pages }} {{ sheet.pages === 1 ? 'page' : 'pages' }}</p>
  </li>
</template>
