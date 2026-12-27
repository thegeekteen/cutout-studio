<script setup lang="ts">
import type { PhotoSettings } from '../api'
import { usePanel } from '../panel'
import { state } from '../store'
import ColourPick from './ColourPick.vue'
import MixedMark from './MixedMark.vue'

const props = defineProps<{ settings: PhotoSettings[]; ids: string[]; growth?: number }>()
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]] }>()
const { mine, set } = usePanel<PhotoSettings>(props, (s, ids) => emit('change', s, ids))

const QUALITY = { 1: 'Original', 2: '2× larger', 4: '4× larger' }
const BACKGROUND = { keep: 'Keep', remove: 'Remove', color: 'Colour' } as const
</script>

<template>
  <div class="settings">
    <fieldset>
      <legend>Quality <MixedMark v-if="mine.quality === undefined" /></legend>
      <div class="seg">
        <button v-for="(label, q) in QUALITY" :key="q" type="button" :aria-pressed="mine.quality === +q" @click="set({ quality: +q as 1 | 2 | 4 })">{{ label }}</button>
      </div>
      <p v-if="mine.quality !== 1 && growth === 1" class="hint">This photo is very large already, so it stays as it is.</p>
      <p v-else-if="growth && mine.quality && mine.quality !== 1 && growth < mine.quality" class="hint">Sharpens. This photo is large already, so it only gets {{ growth }}× larger.</p>
      <p v-else-if="mine.quality !== 1" class="hint">
        Sharpens and enlarges. Fine detail is guessed, so check faces and small text.
        <template v-if="state.health?.device === 'cpu'"> Large photos can take many minutes.</template>
      </p>
      <p v-else class="hint">Keeps its size and look.</p>
    </fieldset>
    <fieldset>
      <legend>Background <MixedMark v-if="mine.background === undefined" /></legend>
      <div class="seg">
        <button v-for="(label, b) in BACKGROUND" :key="b" type="button" :aria-pressed="mine.background === b" @click="set({ background: b })">{{ label }}</button>
      </div>
      <ColourPick v-if="mine.background === 'color'" :color="mine.color" @pick="(color, wait) => set({ color }, wait)" />
    </fieldset>
  </div>
</template>
