<script setup lang="ts">
const { state } = useStudio()

/** One sticker sheet, over the list it is from. */
definePageMeta({ key: 'sheet' })
const { sheetId, home } = useWhere()
const open = computed(() => state.sheets.find((s) => s.id === sheetId.value))
</script>

<template>
  <EditorSheet v-if="open" :id="open.id" :key="open.id" @close="home('sticker')" />
</template>
