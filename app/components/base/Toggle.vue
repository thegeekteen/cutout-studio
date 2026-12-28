<script setup lang="ts">
/** On or off. `undefined` = the chosen pictures differ. */
withDefaults(defineProps<{ modelValue?: boolean; label: string; disabled?: boolean }>(), { modelValue: undefined })
defineEmits<{ 'update:modelValue': [boolean] }>()
</script>

<template>
  <USwitch
    :model-value="modelValue ?? false" :disabled="disabled" size="lg" class="min-h-7 items-center" :ui="{ base: modelValue === undefined ? 'ring-2 ring-accent' : '' }"
    @update:model-value="(v) => $emit('update:modelValue', v as boolean)"
  >
    <template #label>{{ label }} <BaseMixed v-if="modelValue === undefined" /></template>
  </USwitch>
</template>
