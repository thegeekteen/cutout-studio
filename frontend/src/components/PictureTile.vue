<script setup lang="ts">
import { computed } from 'vue'
import { image, look, type Picture } from '../api'
import { done, pixels, remove, rename, retry, sizeText, steps, warnings } from '../store'
import Pic from './Pic.vue'

const props = defineProps<{ picture: Picture; selected: boolean }>()
defineEmits<{ open: []; select: [MouseEvent] }>()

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
  <li class="tile" :class="{ selected }">
    <button v-if="p.status === 'ready'" type="button" class="face mat" :aria-label="`Open ${p.name}`" @click="$emit('open')">
      <Pic :src="p.kind === 'photo' ? look(p, 600) : image(p, 'preview')" alt="" lazy />
    </button>
    <div v-else class="face mat waiting" :class="p.status">
      <Pic :src="image(p, 'thumb')" alt="" />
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
      <button type="button" class="btn quiet x" :aria-label="`${p.fresh && p.status !== 'failed' ? 'Cancel' : 'Remove'} ${p.name}`" @click="remove([p])">✕</button>
    </div>
    <template v-if="p.kind === 'photo'">
      <p class="size">{{ pixels(p.output) }}</p>
      <p class="size">{{ done(p) }}</p>
    </template>
    <p v-else class="size">{{ p.status === 'ready' ? sizeText(p) : '\u00a0' }}</p>
    <p v-for="w in warnings(p)" :key="w" class="tag warn">{{ w }}</p>
    <p v-if="hint" class="tag maybe">Part may be missing</p>
  </li>
</template>
