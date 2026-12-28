<script setup lang="ts" generic="T extends string">
/** The brushes of an editor, with what they do. On phones, and with `cols`, only icon and name. */
const props = defineProps<{ tools: Tool<T>[]; label: string; cols?: number; disabled?: boolean; modelValue: T }>()
defineEmits<{ 'update:modelValue': [T]; pick: [T] }>()
const style = computed(() => ({ '--cols': props.cols ?? Math.min(props.tools.length, 4) }))
</script>

<template>
  <div data-tools role="group" :aria-label="label" class="grid gap-1.5 max-md:grid-cols-[repeat(var(--cols),minmax(0,1fr))]" :class="{ 'grid-cols-[repeat(var(--cols),minmax(0,1fr))]': cols }" :style="style">
    <button
      v-for="t in tools" :key="t.id" type="button" :aria-pressed="modelValue === t.id" :disabled="disabled"
      class="grid rounded-[10px] border transition-colors disabled:opacity-45 max-md:justify-items-center max-md:px-1 max-md:text-center"
      :class="[modelValue === t.id ? 'border-accent bg-accent/10' : 'border-line hover:bg-raised', cols ? 'min-h-[54px] content-center justify-items-center gap-1 px-1 text-[13.5px]' : 'gap-0.5 px-3 py-2.5 text-left']"
      @click="$emit('update:modelValue', t.id); $emit('pick', t.id)"
    >
      <strong class="flex items-center gap-2 font-semibold max-md:flex-col max-md:gap-1 max-md:text-[13px]/4" :class="{ 'flex-col gap-1!': cols }"><component :is="t.icon" />{{ t.name }}</strong>
      <span v-if="t.about && !cols" class="text-[13px] text-soft max-md:hidden">{{ t.about }}</span>
    </button>
  </div>
</template>
