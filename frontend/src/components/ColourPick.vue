<script setup lang="ts">
import MixedMark from './MixedMark.vue'

defineProps<{ color?: string }>() // none: the selected pictures differ
defineEmits<{ pick: [color: string, wait: number] }>()
const swatches = ['#ffffff', '#000000', '#ffd447', '#ff7aa8', '#6fc3ff']
</script>

<template>
  <div class="row">
    <span class="grow">Colour <MixedMark v-if="!color" /></span>
    <div class="swatches">
      <button
        v-for="c in swatches" :key="c" type="button" :style="{ background: c }" :aria-label="`Colour ${c}`"
        :aria-pressed="color === c" @click="$emit('pick', c, 0)"
      />
      <label class="pick" :class="{ on: color && !swatches.includes(color) }" :style="{ '--c': color }" title="Any colour">
        <input type="color" aria-label="Any colour" :value="color ?? '#ffffff'" @input="$emit('pick', ($event.target as HTMLInputElement).value, 150)" />
      </label>
    </div>
  </div>
</template>
