<script setup lang="ts">
import type { PhotoSettings } from '~/types' // by name: the browser has another one
import { hex } from '~/utils/core/colour'
import { NO_LIGHT, shade, tone } from '~/utils/core/light'
import { onto } from '~/utils/core/onto'
import type { Pixels } from '~/utils/core/pixels'

const { attempt } = useStudio()

/** Light and colour of one photo, shown while you drag. */
const props = defineProps<{ picture: Photo }>()
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]] }>()
const panel = useTemplateRef('panel')
defineExpose({ keep: () => panel.value?.flush() })

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen')
const { s, base } = { s: props.picture.settings, base: shallowRef<Pixels>() }
const size = ref<[number, number]>([...props.picture.output])
const { room, view, fit, zoom, halt, at, wheel, fingers, drag } = useView(stage, () => size.value, { most: (whole) => Math.max(4, whole * 8), slack: 0.04 })
const sample = shallowRef<Pixels>()
let behind: Pixels | null = null
const copy = (p: Pixels): Pixels => ({ ...p, data: new Uint8ClampedArray(p.data) })

const lightOf = (from: Light) => Object.fromEntries((Object.keys(NO_LIGHT) as (keyof Light)[]).map((k) => [k, from[k]])) as unknown as Light
const light = shallowRef(lightOf(s)) // what the panel says now
const before = ref(false) // while the button is held
let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }
function paint() {
  frame = 0
  const p = base.value, c = screen.value
  if (!p || !c) return
  const now = before.value ? NO_LIGHT : light.value
  const out = tone(copy(p), now)
  if (s.background === 'color') onto(out, hex(s.color))
  if (behind) onto(out, s.background === 'blur' ? tone(copy(behind), now) : behind) // the blur is of the photo itself
  shade(out, now)
  c.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
}
function live(l: Light) {
  light.value = l
  draw()
}
function hold(yes: boolean) {
  before.value = yes
  draw()
}

// through the panel: it shows them at once, and sends them on
const steps = useUndo(() => light.value, (was) => panel.value?.set(was))
useDesk(steps)
useKeys((e) => {
  const k = e.key.toLowerCase()
  if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y')) return
  e.preventDefault()
  if (k === 'y' || e.shiftKey) steps.redo()
  else steps.undo()
})

function down(e: PointerEvent) {
  if (e.button) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, at(e))
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId)) return
  drag(e.pointerId, at(e))
  fingers.set(e.pointerId, at(e))
}

onMounted(() => attempt(async () => {
  const [name, under] = [bare(props.picture, 1400), ground(props.picture, 1400)] // of now: a change here gives new names
  const p = await pixelsOf(name)
  const k = 96 / Math.max(p.width, p.height)
  const [small, back] = await Promise.all([
    pixelsOf(name, Math.max(Math.round(p.width * k), 1), Math.max(Math.round(p.height * k), 1)),
    s.background === 'blur' || s.background === 'picture' ? pixelsOf(under, p.width, p.height) : null,
  ])
  if (!screen.value) return // closed already
  size.value = [p.width, p.height]
  fit()
  Object.assign(screen.value, { width: p.width, height: p.height })
  sample.value = small
  behind = back
  base.value = p
  draw()
}))
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <div ref="stage" class="stage hand" @pointerdown.prevent="down" @pointermove="move" @pointerup="fingers.delete($event.pointerId)" @pointercancel="fingers.delete($event.pointerId)" @wheel.prevent="wheel">
    <canvas v-show="base && room.w" ref="screen" role="img" aria-label="The photo with this light" :style="{ left: `${view.x}px`, top: `${view.y}px`, width: `${size[0] * view.z}px`, height: `${size[1] * view.z}px` }" />
    <span v-if="!base" class="text-white/80">Opening…</span>
    <!-- on a narrow stage it is at the top: the zoom bar needs the bottom -->
    <UButton
      label="Hold to see before" class="absolute bottom-4 left-4 z-2 touch-none max-lg:top-4 max-lg:bottom-auto max-md:top-2.5 max-md:left-2.5" :aria-pressed="before"
      @pointerdown.stop.prevent="hold(true)" @pointerup="hold(false)" @pointerleave="hold(false)" @pointercancel="hold(false)"
      @keydown.space.prevent="hold(true)" @keyup.space="hold(false)" @blur="hold(false)" @contextmenu.prevent
    />
    <BaseZoomBar @zoom="zoom" @fit="fit" />
  </div>
  <EditorSide>
    <PanelLight ref="panel" :settings="[picture.settings]" :ids="[picture.id]" :sample="sample" @live="live" @change="(c, ids) => emit('change', c, ids)" />
  </EditorSide>
</template>
