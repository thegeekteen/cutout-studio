<script setup lang="ts">
const { state } = useStudio()

/** One picture, over the list it is from. */
definePageMeta({ key: 'picture' }) // the editors below are made anew for each picture, the old one gone first

const { projectId, pictureId, view, swap, home } = useWhere()
// a picture stays open while a change is being worked on
const openable = computed(() => state.pictures.filter((p) => p.kind === view.value && canOpen(p)))
const open = computed(() => openable.value.find((p) => p.id === pictureId.value))
// removed, here or earlier: the list is what is left
watch(() => !!pictureId.value && state.project === projectId.value && !!state.defaults && !open.value, (lost) => {
  if (lost) swap(view.value === 'photo' ? 'photos' : '')
}, { immediate: true })

function step(by: number) {
  const all = openable.value
  const next = all[(all.findIndex((p) => p.id === pictureId.value) + by + all.length) % all.length]
  if (next) swap(next.id)
}
</script>

<template>
  <EditorPhoto v-if="open?.kind === 'photo'" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('photo')" @step="step" @sticker="home('sticker')" />
  <EditorSticker v-else-if="open" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('sticker')" @step="step" @split="home('sticker')" />
</template>
