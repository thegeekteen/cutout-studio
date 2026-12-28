<script setup lang="ts">
const { mode, scheme } = useAppearance()
const MODES = choices({ light: 'Light', dark: 'Dark', system: 'Auto' }, { light: SunIcon, dark: MoonIcon, system: DeviceIcon })
</script>

<template>
  <div class="grid gap-6">
    <BaseGroup label="Mode"><BaseChoice v-model="mode.preference" label="Mode" :options="MODES" /><p v-if="mode.preference === 'system'" class="text-[13px] text-soft">Follows your device.</p></BaseGroup>
    <BaseGroup label="Colours">
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <button
          v-for="(name, id) in SCHEMES" :key="id" type="button" :aria-pressed="scheme === id" class="grid gap-2 rounded-xl border-2 bg-raised p-2 pb-2.5 font-semibold transition-colors"
          :class="scheme === id ? 'border-accent' : 'border-transparent hover:border-line'" @click="scheme = id"
        >
          <span class="grid h-13 grid-cols-2 overflow-hidden rounded-lg" aria-hidden="true">
            <AppSwatch v-for="m in (['dark', 'light'] as const)" :key="m" :scheme="id" :mode="m" />
          </span>
          {{ name }}
        </button>
      </div>
    </BaseGroup>
    <p class="text-[13px] text-soft">Behind your pictures it always stays dark, so white edges show.</p>
  </div>
</template>
