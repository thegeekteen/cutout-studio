<script setup lang="ts">
import type { PhotoSettings } from '~/types' // by name: the browser has another one
import { plain } from '~/utils/core/light'

const { change, makeSticker, remove, rename, retry, settled, useForAll } = usePictures()
const { get } = useStudio()

const props = defineProps<{ picture: Photo; many: boolean }>()
const emit = defineEmits<{ close: []; step: [number]; sticker: [] }>()

const p = computed(() => props.picture)
type Tab = 'look' | 'crop' | 'light' | 'mark' | 'touch' | 'fix'
const tab = ref<Tab>('look')
const cropper = useTemplateRef('cropper'), lighter = useTemplateRef('lighter'), marker = useTemplateRef('marker'), toucher = useTemplateRef('toucher'), cutter = useTemplateRef('cutter'), panel = useTemplateRef('panel')
let last: Promise<unknown> = Promise.resolve()
const apply = (s: Partial<PhotoSettings>, ids: string[]) => { last = Promise.all([last, change(ids[0]!, s)]) }
/** What is chosen here is saved. The other tabs would still show the old one before that. False: a tool could not save, and stays. */
async function kept(): Promise<boolean> {
  panel.value?.flush()
  lighter.value?.keep()
  await cropper.value?.keep()
  await marker.value?.keep()
  if ((await toucher.value?.keep()) === false || (await cutter.value?.keep()) === false) return false
  await last
  await whenClosed(p.value.id)
  return true
}
async function go(to: Tab) {
  if ((await kept()) && (ready.value || to === 'look')) tab.value = to
}
async function download() {
  const q = p.value
  if (!(await kept())) return
  await settled(q) // the models may have to work on it again
  if (q.status === 'ready') get((w) => api.download(q.id, w))
}
const canFix = computed(() => p.value.editor_width !== null)
const ready = computed(() => p.value.status === 'ready')
watch([canFix, ready], ([can, r]) => { if (!r || (!can && tab.value === 'fix')) tab.value = 'look' })

// while the models work on a change, the last result stays on screen
const after = ref<string | null>(null)
const same = ref(false) // as before: nothing to compare
watch(p, (q) => {
  if (q.status !== 'ready') return
  after.value = look(q, 3200)
  const { settings: s } = q
  same.value = q.whole[0] === q.input[0] && s.background === 'keep' && !q.see_through && !s.border && !q.extras_count && !q.touched && plain(s)
}, { immediate: true, deep: true })
const working = computed(() => (p.value.status === 'ready' || p.value.status === 'failed' ? '' : p.value.step ? steps[p.value.step] : 'Waiting'))

useKeys((e) => {
  if (e.key === 'Escape') emit('close')
  if (tab.value === 'look' && props.many && !onSlider(e)) {
    if (e.key === 'ArrowRight') emit('step', 1)
    if (e.key === 'ArrowLeft') emit('step', -1)
  }
})
const making = ref(false)
async function sticker() {
  making.value = true
  await kept()
  if (await makeSticker(p.value)) emit('sticker')
  making.value = false
}
async function away() {
  if (await remove([p.value])) emit('close')
}
const tabs = computed((): EditorTab[] => [
  { id: 'look', label: 'Settings', icon: SettingsIcon },
  { id: 'crop', label: 'Crop', icon: CropIcon, disabled: !ready.value },
  { id: 'light', label: 'Light', icon: LightIcon, disabled: !ready.value },
  { id: 'mark', label: 'Text', icon: TextIcon, title: 'Text and drawings', disabled: !ready.value },
  { id: 'touch', label: 'Touch up', icon: TouchIcon, disabled: !ready.value },
  ...(canFix.value || p.value.settings.background !== 'keep' ? [{ id: 'fix', label: 'Cutout', icon: CutoutIcon, title: 'Put back or erase parts', disabled: !canFix.value, dot: p.value.missing.length && !p.value.strokes_count ? 'Part may be missing' : undefined }] : []),
])
const LINK = 'font-semibold underline'
</script>

<template>
  <EditorShell :name="p.name" what="photo" back="Photos" :tabs="tabs" :tab="tab" :many="many" :ready="ready" :rename="(name) => rename(p.id, name)" @close="$emit('close')" @step="(by) => $emit('step', by)" @go="(t) => go(t as Tab)" @download="download">
    <EditorCrop v-if="tab === 'crop'" ref="cropper" :picture="p" />
    <EditorLight v-else-if="tab === 'light'" ref="lighter" :picture="p" @change="apply" />
    <EditorMark v-else-if="tab === 'mark'" ref="marker" :picture="p" />
    <EditorTouch v-else-if="tab === 'touch'" ref="toucher" :picture="p" @done="tab = 'look'" />
    <EditorCutout v-else-if="tab === 'fix'" ref="cutter" :picture="p" />
    <template v-else>
      <EditorCompare :before="image(p, 'before')" :after="after" :frame="p.frame" :input="p.input" :size="p.output" :edge="p.edge" :same="same" :working="working" :progress="p.progress" />
      <EditorSide>
        <div class="grid gap-2">
          <BaseTitle big :title="pixels(p.output)">{{ pixels(p.output) === pixels(p.input) ? 'The size it came in.' : `Was ${pixels(p.input)}.` }} Downloads as {{ { jpg: 'JPG', png: 'PNG', webp: 'WebP' }[p.ends] }}.</BaseTitle>
          <BaseTag v-if="p.missing.length && !p.strokes_count" kind="maybe">Part may be missing. <button type="button" :class="LINK" @click="go('fix')">Have a look</button></BaseTag>
          <p v-if="p.status === 'failed'" class="text-[13px] text-warn" role="alert">That did not work: {{ p.error }} <button type="button" :class="LINK" @click="retry(p.id)">Try again</button></p>
        </div>
        <PanelPhoto ref="panel" :settings="[p.settings]" :ids="[p.id]" :growth="growth(p)" :back="p.back" @change="apply" />
        <EditorFoot class="border-t-0 pt-0">
          <UButton v-if="canFix" :icon="CutoutIcon" label="Put back or erase parts" @click="go('fix')" />
          <UButton :icon="StickerIcon" label="Make a sticker of this" :disabled="making" @click="sticker" />
          <UButton v-if="many" :icon="AllIcon" label="Use these for all photos" @click="useForAll(p)" />
          <UButton :icon="RemoveIcon" label="Remove" variant="ghost" @click="away" />
        </EditorFoot>
      </EditorSide>
    </template>
  </EditorShell>
</template>
