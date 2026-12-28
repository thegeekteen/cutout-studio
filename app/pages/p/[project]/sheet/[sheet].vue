<script setup lang="ts">
const { state } = useStudio()

/** One sticker sheet, over the list it is from. */
definePageMeta({ key: 'sheet' })
const { projectId, sheetId, swap, home } = useWhere()
const open = computed(() => state.sheets.find((s) => s.id === sheetId.value))
// deleted, here or earlier: the list is what is left
watch(() => !!sheetId.value && state.project === projectId.value && !!state.defaults && !open.value, (lost) => { if (lost) swap('') }, { immediate: true })
</script>

<template>
  <EditorSheet v-if="open" :id="open.id" :key="open.id" @close="home('sticker')" />
</template>
