<script setup lang="ts">
const take = () => dispatchEvent(new Event('take-over'))
</script>

<template>
  <main class="empty">
    <button type="button" class="drop mat" @click="take">
      <strong>Cutout Studio is open in another tab</strong>
      <span>Two at once would overwrite each other's work.</span>
      <span>Click to use it here. The other tab stops.</span>
    </button>
  </main>
</template>
