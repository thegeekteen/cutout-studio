<script setup lang="ts">
withDefaults(defineProps<{ color?: string; label?: string }>(), { color: undefined, label: 'Colour' }) // no colour: the chosen pictures differ
defineEmits<{ pick: [color: string, wait: number] }>()
const swatches = { '#ffffff': 'White', '#000000': 'Black', '#ffd447': 'Yellow', '#ff7aa8': 'Pink', '#6fc3ff': 'Blue' }
const RING = 'outline-2 outline-offset-2 outline-accent'
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <span>{{ label }} <BaseMixed v-if="!color" /></span>
    <div class="flex gap-2.5">
      <button
        v-for="(name, c) in swatches" :key="c" type="button" class="size-[26px] rounded-full border-2 border-line" :class="{ [RING]: color === c }" :style="{ background: c }" :aria-label="name"
        :aria-pressed="color === c" @click="$emit('pick', c, 0)"
      />
      <label
        class="relative size-[26px] cursor-pointer rounded-full border-2 border-line bg-[conic-gradient(#f66,#fd4,#6d6,#5cf,#a7f,#f66)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        :class="{ [RING]: color && !(color in swatches) }" :style="color && !(color in swatches) ? { background: color } : undefined" title="Any colour"
      >
        <input type="color" class="absolute inset-0 size-full cursor-pointer opacity-0" aria-label="Any colour" :value="color ?? '#ffffff'" @input="$emit('pick', ($event.target as HTMLInputElement).value, 150)" />
      </label>
    </div>
  </div>
</template>
