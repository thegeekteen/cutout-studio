<script setup lang="ts">
/** The finished sticker on the mat, in its real size, and everything that can be set for it. */
const props = defineProps<{ picture: Sticker; shown: { src: string; w: number; h: number }; working: string; many: boolean }>()
defineEmits<{ go: ['fix' | 'split']; remove: [] }>()

const { change, retry, useForAll } = usePictures()
const panel = useTemplateRef('panel')
let last: Promise<unknown> = Promise.resolve()
const apply = (s: Partial<Settings>, ids: string[]) => { last = Promise.all([last, change(ids[0]!, s)]) }
defineExpose({ keep: () => { panel.value?.flush(); return last } })
const { get } = useStudio()
const { sizeText, unit } = useUnits()
const p = computed(() => props.picture)
const ready = computed(() => p.value.status === 'ready')

const stage = useTemplateRef('stage')
const room = ref({ w: 600, h: 600 })
// the mat's squares are real: one inch (or cm) at the sticker's finished size
const perInch = computed(() => {
  const { w, h } = props.shown
  return Math.min((room.value.w * 0.88) / w, (room.value.h * 0.88) / h)
})
const square = computed(() => (unit.value === 'in' ? perInch.value : perInch.value / 2.54))

const watcher = new ResizeObserver(([e]) => (room.value = { w: e!.contentRect.width, h: e!.contentRect.height }))
onMounted(() => watcher.observe(stage.value!))
onBeforeUnmount(() => watcher.disconnect())
const LINK = 'font-semibold underline'
</script>

<template>
  <div ref="stage" class="stage bg-[linear-gradient(#ffffff12_1px,transparent_1px),linear-gradient(90deg,#ffffff12_1px,transparent_1px)] bg-center" :style="{ backgroundSize: `${square}px ${square}px` }">
    <BasePic :src="shown.src" class="max-w-none" :alt="`Finished sticker of ${p.name}`" :style="{ width: `${shown.w * perInch}px`, height: `${shown.h * perInch}px` }" />
    <EditorWorking v-if="working" :what="working" :progress="p.progress" />
    <span class="absolute bottom-3 left-3.5 rounded bg-mat/80 px-1.5 text-[13px] text-white/80">1 square = 1 {{ unit }}</span>
  </div>
  <EditorSide>
    <BaseTitle v-if="!ready" big :title="working ? 'Making it again' : 'That did not work'">
      <template v-if="working">Your settings and brush work stay.</template>
      <span v-else class="text-warn">{{ p.error }} <button type="button" :class="LINK" @click="retry(p.id)">Try again</button></span>
    </BaseTitle>
    <div v-else class="grid gap-2">
      <BaseTitle big :title="sizeText(p)" hint="Print and cut it at this size." />
      <BaseTag v-for="w in warnings(p)" :key="w" kind="warn">{{ w }}</BaseTag>
      <p v-if="(p.pieces ?? 0) > 1" class="text-[13px] text-soft">A thicker outline can join the pieces. Or erase the loose bits. Are they separate things? <button type="button" :class="LINK" @click="$emit('go', 'split')">Split them</button></p>
      <BaseTag v-if="p.missing.length && !p.strokes_count" kind="maybe">Part may be missing. <button type="button" :class="LINK" @click="$emit('go', 'fix')">Have a look</button></BaseTag>
    </div>
    <PanelSticker ref="panel" :settings="[p.settings]" :ids="[p.id]" @change="apply" />
    <EditorFoot>
      <UButton v-if="many" :icon="AllIcon" label="Use these for all stickers" @click="useForAll(p)" />
      <UButton :icon="CutLineIcon" label="Download the cut line (SVG)" :disabled="!ready" @click="get((w) => api.cutLine(p.id, w))" />
      <UButton :icon="RemoveIcon" label="Remove" variant="ghost" @click="$emit('remove')" />
    </EditorFoot>
  </EditorSide>
</template>
