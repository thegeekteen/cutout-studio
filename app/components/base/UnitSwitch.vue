<script setup lang="ts">
const { unit } = useUnits()
</script>

<template><BaseChoice v-model="unit" small label="Unit" :options="choices({ in: 'in', cm: 'cm' })" /></template>
