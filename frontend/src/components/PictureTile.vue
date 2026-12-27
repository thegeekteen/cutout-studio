<script setup lang="ts">
import { computed } from 'vue'
import { image, type Picture } from '../api'
import { remove, rename, retry, sizeText, warnings } from '../store'

const props = defineProps<{ picture: Picture; selected: boolean; selecting: boolean }>()
defineEmits<{ open: []; select: [MouseEvent] }>()

const steps = { enlarging: 'Enlarging', removing_background: 'Removing background', cleaning_edges: 'Cleaning edges' }
const p = computed(() => props.picture)
const says = computed(() => (p.value.step ? steps[p.value.step] : 'Waiting'))
const hint = computed(() => p.value.missing.length && !p.value.strokes_count)

function named(e: Event) {
  const input = e.target as HTMLInputElement
  const name = input.value.trim()
  if (name && name !== p.value.name) rename(p.value.id, name)
  else input.value = p.value.name
}
</script>

<template>
  <li class="tile" :class="{ selected, selecting }">
    <button v-if="p.status === 'ready'" type="button" class="face mat" :aria-label="`Open ${p.name}`" @click="(e) => (selecting ? $emit('select', e) : $emit('open'))">
      <img :src="image(p, 'preview')" alt="" loading="lazy" />
    </button>
    <div v-else class="face mat waiting" :class="p.status">
      <img :src="image(p, 'thumb')" alt="" />
      <div class="state">
        <template v-if="p.status === 'failed'">
          <strong>Did not work</strong>
          <small>{{ p.error }}</small>
          <button type="button" class="btn" @click="retry(p.id)">Try again</button>
        </template>
        <template v-else>
          <span>{{ says }}</span>
          <progress v-if="p.status === 'processing'" :value="p.progress" :aria-label="says" />
        </template>
      </div>
    </div>
    <button type="button" class="check" role="checkbox" :aria-checked="selected" :aria-label="`Select ${p.name}`" @click="$emit('select', $event)">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.500l3.200 3.200L13 4.800" /></svg>
    </button>
    <div class="about">
      <input class="name" :value="p.name" aria-label="Name" spellcheck="false" maxlength="80" @change="named" @keydown.enter="($event.target as HTMLElement).blur()" />
      <button type="button" class="btn quiet x" :aria-label="`${p.status === 'ready' || p.status === 'failed' ? 'Remove' : 'Cancel'} ${p.name}`" @click="remove([p])">✕</button>
    </div>
    <p class="size">{{ p.status === 'ready' ? sizeText(p) : '\u00a0' }}</p>
    <p v-for="w in warnings(p)" :key="w" class="tag warn">{{ w }}</p>
    <p v-if="hint" class="tag maybe">Part may be missing</p>
  </li>
</template>
