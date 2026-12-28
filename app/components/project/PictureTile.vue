<script setup lang="ts">
const { remove, rename, retry } = usePictures()
const { sizeText } = useUnits()

const props = defineProps<{ picture: Picture; selected: boolean }>()
defineEmits<{ open: []; select: [MouseEvent] }>()

const p = computed(() => props.picture)
const says = computed(() => (p.value.step ? steps[p.value.step] : 'Waiting'))
const hint = computed(() => p.value.missing.length && !p.value.strokes_count)
</script>

<template>
  <li class="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1.5">
    <div class="group relative aspect-square rounded-[14px] bg-mat" :class="{ 'outline-3 outline-accent': selected }">
      <button v-if="p.status === 'ready'" type="button" class="absolute inset-0 rounded-[14px] p-4 outline-offset-2 transition-colors hover:bg-white/5 max-md:p-2.5" :aria-label="`Open ${p.name}`" @click="$emit('open')">
        <BasePic :src="p.kind === 'photo' ? look(p, 600) : image(p, 'preview')" alt="" lazy class="size-full object-contain" />
      </button>
      <template v-else>
        <BasePic :src="image(p, 'thumb')" alt="" class="absolute inset-0 size-full object-contain p-4 opacity-20" />
        <div class="absolute inset-3 grid content-center justify-items-center gap-2 text-center font-semibold text-white">
          <template v-if="p.status === 'failed'">
            <strong>Did not work</strong>
            <small class="max-h-[4.5em] overflow-hidden text-[13px] font-normal wrap-anywhere text-white/75">{{ p.error }}</small>
            <UButton :icon="AgainIcon" label="Try again" size="sm" @click="retry(p.id)" />
          </template>
          <template v-else>
            <span>{{ says }}</span>
            <BaseProgress v-if="p.status === 'processing'" class="w-4/5" :value="p.progress" :label="says" />
          </template>
        </div>
      </template>
      <button type="button" role="checkbox" class="on-mat absolute top-0 left-0 rounded-[14px] p-2.5" :aria-checked="selected" :aria-label="`Select ${p.name}`" @click="$emit('select', $event)"><ProjectTick :on="selected" /></button>
    </div>
    <div class="grid grid-cols-[minmax(0,1fr)] gap-0.5">
      <div class="flex items-center gap-1">
        <BaseNameField class="-ml-1.5 flex-1" :name="p.name" :save="(name) => rename(p.id, name)" aria-label="Name" />
        <UButton :icon="CloseIcon" variant="ghost" size="sm" square class="max-md:size-10" :aria-label="`${p.fresh && p.status !== 'failed' ? 'Cancel' : 'Remove'} ${p.name}`" @click="remove([p])" />
      </div>
      <div class="text-[13px] text-soft tabular-nums">
        <template v-if="p.kind === 'photo'"><p>{{ pixels(p.output) }}</p><p>{{ doneTo(p) }}</p></template>
        <p v-else>{{ p.status === 'ready' ? sizeText(p) : '\u00a0' }}</p>
      </div>
      <BaseTag v-for="w in warnings(p)" :key="w" kind="warn" class="mt-1">{{ w }}</BaseTag>
      <BaseTag v-if="hint" kind="maybe" class="mt-1">Part may be missing</BaseTag>
    </div>
  </li>
</template>
