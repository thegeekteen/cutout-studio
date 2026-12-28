<script setup lang="ts">
const { remove, rename, settled } = usePictures()
const { get } = useStudio()

const props = defineProps<{ picture: Sticker; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number]; split: [] }>()

const p = computed(() => props.picture)
const tab = ref<'sticker' | 'touch' | 'fix' | 'split'>('sticker')
// while it is made again, the last result stays on screen
const ready = computed(() => p.value.status === 'ready')
watch(ready, (r) => { if (!r) tab.value = 'sticker' })
const shown = ref({ src: image(p.value, 'thumb'), w: 5, h: (5 * p.value.input[1]) / p.value.input[0] })
watch(p, (q) => {
  if (q.status === 'ready') shown.value = { src: image(q, 'preview'), w: q.width_in ?? 0, h: q.height_in ?? 0 }
}, { immediate: true, deep: true })
const sizer = useTemplateRef('sizer'), toucher = useTemplateRef('toucher'), cutter = useTemplateRef('cutter')
/** Saves what the open tool still has. False when that did not work: the tool then stays, with what is in it. */
async function kept(): Promise<boolean> {
  await sizer.value?.keep()
  if ((await toucher.value?.keep()) === false || (await cutter.value?.keep()) === false) return false
  await whenClosed(p.value.id)
  return true
}
async function go(to: typeof tab.value) {
  if ((await kept()) && (ready.value || to === 'sticker')) tab.value = to
}
async function download() {
  const q = p.value
  if (!(await kept())) return
  await settled(q) // touch-ups make it once more from the start
  if (q.status === 'ready') get((w) => api.download(q.id, w))
}
const working = computed(() => (ready.value || p.value.status === 'failed' ? '' : p.value.step ? steps[p.value.step] : 'Waiting'))

useKeys((e) => {
  if (e.key === 'Escape') emit('close')
  if (tab.value === 'sticker' && props.many && !onSlider(e)) {
    if (e.key === 'ArrowRight') emit('step', 1)
    if (e.key === 'ArrowLeft') emit('step', -1)
  }
})
async function away() {
  if (await remove([p.value])) emit('close')
}
const tabs = computed((): EditorTab[] => [
  { id: 'sticker', label: 'Settings', icon: SettingsIcon },
  { id: 'touch', label: 'Touch up', icon: TouchIcon, disabled: !ready.value },
  { id: 'fix', label: 'Cutout', icon: CutoutIcon, title: 'Put back or erase parts', disabled: !ready.value, dot: p.value.missing.length && !p.value.strokes_count ? 'Part may be missing' : undefined },
  { id: 'split', label: 'Split', icon: SplitIcon, title: 'Make several stickers of it', disabled: !ready.value },
])
</script>

<template>
  <EditorShell :name="p.name" what="sticker" back="Stickers" :tabs="tabs" :tab="tab" :many="many" :ready="ready" :rename="(name) => rename(p.id, name)" @close="$emit('close')" @step="(by) => $emit('step', by)" @go="(t) => go(t as typeof tab)" @download="download">
    <EditorTouch v-if="tab === 'touch'" ref="toucher" :picture="p" @done="tab = 'sticker'" />
    <EditorCutout v-else-if="tab === 'fix'" ref="cutter" :picture="p" />
    <EditorSplit v-else-if="tab === 'split'" :picture="p" @done="$emit('split')" @fix="tab = 'fix'" />
    <EditorSize v-else ref="sizer" :picture="p" :shown="shown" :working="working" :many="many" @go="go" @remove="away" />
  </EditorShell>
</template>
