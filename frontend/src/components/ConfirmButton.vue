<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ ask: string }>()
const emit = defineEmits<{ yes: [] }>()
const sure = ref(false)
let timer = 0

function press() {
  clearTimeout(timer)
  if (sure.value) emit('yes')
  sure.value = !sure.value
  if (sure.value) timer = window.setTimeout(() => (sure.value = false), 4000)
}
</script>

<template>
  <button type="button" class="btn quiet" :class="{ danger: sure }" @click="press" @blur="sure = false">
    <template v-if="sure">{{ ask }}</template>
    <slot v-else />
  </button>
</template>
