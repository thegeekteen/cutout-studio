<script setup lang="ts">
const { choose, state } = useStudio()
const h = computed(() => state.health)
const o = computed(() => state.options)
const slow = computed(() => h.value?.device === 'cpu')
</script>

<template>
  <div v-if="h && o" class="grid gap-6">
    <p class="text-soft">{{ slow ? 'No usable graphics card was found, so the processor does the work. That is slower.' : h.card ? `Using the graphics card (${h.card}).` : 'Using the graphics card.' }}</p>
    <BaseGroup label="Enlarging">
      <BaseChoice
        label="Enlarging" :options="[{ value: 'small', label: 'Fast' }, { value: 'heavy', label: 'Best quality', disabled: slow }]" :model-value="slow ? 'small' : o.enlarger"
        @pick="(enlarger) => choose({ enlarger: enlarger as Options['enlarger'] })"
      />
      <p class="text-[13px] text-soft">{{ slow ? 'Best quality needs a graphics card.' : 'Best quality takes about ten times as long.' }}</p>
    </BaseGroup>
    <BaseGroup label="Removing the background">
      <BaseChoice label="Removing the background" :options="choices({ precise: 'Precise', light: 'Light' })" :model-value="o.background" @pick="(background) => choose({ background })" />
      <p class="text-[13px] text-soft">Light needs half the memory, for phones and older computers. It makes more mistakes.</p>
    </BaseGroup>
    <p class="text-[13px] text-soft">This counts for pictures from now on. To use it for finished ones, tick them in a project and choose “Do again”.</p>
  </div>
  <p v-else class="text-soft">Starting…</p>
</template>
