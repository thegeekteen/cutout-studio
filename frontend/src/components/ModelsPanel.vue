<script setup lang="ts">
import { computed } from 'vue'
import type { Picture } from '../api'
import { AgainIcon, SpeedIcon } from '../icons'
import { choose, doAgain, state } from '../store'

const props = defineProps<{ selected: Picture[]; open: boolean }>()
const open = props.open // only from the start; after that it is up to the user

const h = computed(() => state.health)
const o = computed(() => state.options)
const slow = computed(() => h.value?.device === 'cpu')
const finished = computed(() => props.selected.filter((p) => p.status === 'ready' || p.status === 'failed'))
</script>

<template>
  <details v-if="h && o" class="models" :open="open">
    <summary><SpeedIcon />Speed and quality</summary>
    <p class="hint">{{ slow ? 'No usable graphics card was found, so the processor does the work. That is slower.' : h.card ? `Using the graphics card (${h.card}).` : 'Using the graphics card.' }}</p>
    <fieldset>
      <legend>Enlarging</legend>
      <div class="seg">
        <button type="button" :aria-pressed="slow || o.enlarger === 'small'" @click="choose({ enlarger: 'small' })">Fast</button>
        <button type="button" :aria-pressed="!slow && o.enlarger === 'heavy'" :disabled="slow" @click="choose({ enlarger: 'heavy' })">Best quality</button>
      </div>
      <p class="hint">{{ slow ? 'Best quality needs a graphics card.' : 'Best quality takes about ten times as long.' }}</p>
    </fieldset>
    <fieldset>
      <legend>Removing the background</legend>
      <div class="seg">
        <button type="button" :aria-pressed="o.background === 'precise'" @click="choose({ background: 'precise' })">Precise</button>
        <button type="button" :aria-pressed="o.background === 'light'" @click="choose({ background: 'light' })">Light</button>
      </div>
      <p class="hint">Light needs half the memory, for phones and older computers. It makes more mistakes.</p>
    </fieldset>
    <p class="hint">This counts for pictures from now on.</p>
    <button v-if="finished.length" type="button" class="btn" @click="doAgain(finished)"><AgainIcon />Do <span class="cut">{{ finished.length === 1 ? finished[0]!.name : `the ${finished.length} selected` }}</span> again</button>
  </details>
</template>
