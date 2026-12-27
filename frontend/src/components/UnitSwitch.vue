<script setup lang="ts">
import { unit } from '../store'
</script>

<template>
  <div class="seg small" role="group" aria-label="Unit">
    <button type="button" :aria-pressed="unit === 'in'" @click="unit = 'in'">in</button>
    <button type="button" :aria-pressed="unit === 'cm'" @click="unit = 'cm'">cm</button>
  </div>
</template>
