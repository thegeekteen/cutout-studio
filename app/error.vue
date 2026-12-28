<script setup lang="ts">
/** Something broke that nothing else caught. What was saved is not touched by it. */
const props = defineProps<{ error: { message?: string } }>()
const again = () => location.replace(location.pathname)
</script>

<template>
  <main class="empty">
    <button type="button" class="drop mat" @click="again">
      <strong>Something went wrong</strong>
      <span>Your projects are safe. Click to open Cutout Studio again.</span>
      <span>{{ props.error.message }}</span>
    </button>
  </main>
</template>
