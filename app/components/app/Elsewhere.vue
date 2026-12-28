<script setup lang="ts">
defineEmits<{ take: [] }>()
</script>

<template>
  <main class="p-5">
    <AppBig title="Cutout Studio is open in another tab" @click="$emit('take')">
      <span>Two at once would overwrite each other's work.</span>
      <span>Click to use it here. The other tab stops.</span>
    </AppBig>
  </main>
</template>
