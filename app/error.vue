<script setup lang="ts">
/** Something broke that nothing else caught. What was saved is not touched by it. */
defineProps<{ error: { message?: string } }>()
const again = () => location.replace(location.pathname)
</script>

<template>
  <main class="grid min-h-dvh content-center bg-ground p-6">
    <AppBig title="Something went wrong" @click="again">
      <span>Your projects are safe. Click to open Cutout Studio again.</span>
      <span class="text-[13px] wrap-anywhere">{{ error.message }}</span>
    </AppBig>
  </main>
</template>
