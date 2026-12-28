<script setup lang="ts">
const { state } = useStudio()
</script>

<template><p v-if="state.health?.message" class="bg-accent px-5 py-2.5 font-semibold text-on-accent" role="status">{{ state.health.message }}</p></template>
