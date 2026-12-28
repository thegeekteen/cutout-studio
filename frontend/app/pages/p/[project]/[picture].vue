<script setup lang="ts">
const { state } = useStudio()

/** One picture, over the list it is from. */
definePageMeta({ key: 'picture' }) // the editors below are made anew for each picture, the old one gone first

const { pictureId, view, swap, home } = useWhere()
// a picture stays open while a change is being worked on
const openable = computed(() => state.pictures.filter((p) => p.kind === view.value && (p.status === 'ready' || !p.fresh)))
const open = computed(() => openable.value.find((p) => p.id === pictureId.value))

function step(by: number) {
  const all = openable.value
  const next = all[(all.findIndex((p) => p.id === pictureId.value) + by + all.length) % all.length]
  if (next) swap(next.id)
}
</script>

<template>
  <PhotoDetail v-if="open?.kind === 'photo'" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('photo')" @step="step" @sticker="home('sticker')" />
  <PictureDetail v-else-if="open" :key="open.id" :picture="open" :many="openable.length > 1" @close="home('sticker')" @step="step" @split="home('sticker')" />
</template>
