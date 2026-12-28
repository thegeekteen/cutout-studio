<script setup lang="ts" generic="T">
/** One of a few, next to each other. Nothing is marked while the chosen pictures differ. */
defineProps<{ options: Choice<T>[]; label?: string; small?: boolean; cols?: number; disabled?: boolean }>()
const value = defineModel<T>()
defineEmits<{ pick: [T] }>() // also when it is the one chosen already
</script>

<template>
  <div
    role="group" :aria-label="label" class="gap-0.5 rounded-[10px] bg-raised p-[3px]" :class="cols ? 'grid' : 'flex'"
    :style="cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined"
  >
    <button
      v-for="o in options" :key="String(o.value)" type="button" :aria-pressed="o.value === value" :disabled="disabled || o.disabled" :title="o.title"
      class="flex flex-1 items-center justify-center gap-[7px] rounded-[7px] px-2.5 font-semibold whitespace-nowrap transition-colors disabled:opacity-45"
      :class="[small ? 'min-h-7' : 'min-h-[34px]', o.value === value ? 'bg-on text-ink shadow-xs' : 'text-soft enabled:hover:text-ink']"
      @click="value = o.value; $emit('pick', o.value)"
    >
      <component :is="o.icon" v-if="o.icon" /><slot :option="o">{{ o.label }}</slot>
    </button>
  </div>
</template>
