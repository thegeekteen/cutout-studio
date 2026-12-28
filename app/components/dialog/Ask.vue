<script setup lang="ts">
const { answer, question } = useDialogs()
const shown = ref(question.value) // stays while the dialog fades away
watch(question, (q) => { if (q) shown.value = q })
</script>

<template>
  <UModal :open="!!question" :title="shown?.title" :description="shown?.text" :close="false" :content="startAtMarked" :ui="{ content: 'max-w-[420px]' }" @update:open="answer(false)">
    <template #body>
      <div v-if="shown?.images?.length" class="flex items-center gap-2">
        <BasePic v-for="src in shown.images.slice(0, 5)" :key="src" :src="src" alt="" class="size-15 rounded-lg bg-mat object-contain p-1" />
        <span v-if="shown.images.length > 5" class="text-soft">+{{ shown.images.length - 5 }}</span>
      </div>
    </template>
    <template #footer>
      <UButton class="flex-1" :label="shown?.no" @click="answer(false)" />
      <UButton class="flex-1" :label="shown?.yes" variant="solid" :color="shown?.calm ? 'primary' : 'error'" autofocus @click="answer(true)" />
    </template>
  </UModal>
</template>
