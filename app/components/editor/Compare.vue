<script setup lang="ts">
import { lay, turned, WHOLE } from '~/utils/core/frame'

/** Before on the left of the line, after on the right. Drag the line; pinch to look closer, two fingers to move. */
const props = defineProps<{ before: string; after: string | null; frame: Frame | null; input: [number, number]; size: [number, number]; edge: number; same: boolean; working: string; progress: number }>()

const stage = useTemplateRef('stage')
// scale 1 = the finished photo's pixels
const { room, view, near, fit, hold, zoom, halt, at, wheel, fingers, drag } = useView(stage, () => props.size, { most: (whole) => Math.max(4, whole * 8), slack: 0.04 })
const cut = ref(0.5) // of the stage's width
// another quality is another number of pixels: stay at the same spot
watch(() => props.size, (now, was) => {
  if (now[0] === was[0]) return
  if (view.z / fitting(room, was) < 1.01) return fit()
  view.z *= was[0] / now[0]
  hold()
})

const box = computed(() => ({ left: `${view.x}px`, top: `${view.y}px`, width: `${props.size[0] * view.z}px`, height: `${props.size[1] * view.z}px` }))
// the photo as it came, cropped and turned like the finished one
const old = computed(() => {
  const f = props.frame ?? WHOLE
  const [W, H] = turned(f.turn, props.input)
  return lay(f, props.input, ((props.size[0] - 2 * props.edge) * view.z) / ((f.box[2] - f.box[0]) * W), [f.box[0] * W, f.box[1] * H])
})
const line = computed(() => cut.value * room.w)
const clip = computed(() => `inset(0 ${Math.max(view.x + props.size[0] * view.z - line.value, 0)}px 0 0)`)

let sliding = false
const slide = (x: number) => (cut.value = Math.min(Math.max(x / room.w, 0), 1))
function down(e: PointerEvent) {
  if (e.button) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, q)
  sliding = !props.same && fingers.size === 1 && (!near.value || Math.abs(q.x - line.value) < 26)
  if (sliding) slide(q.x)
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId)) return
  const q = at(e)
  if (sliding) slide(q.x)
  else drag(e.pointerId, q)
  fingers.set(e.pointerId, q)
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) sliding = false
}
</script>

<template>
  <div
    ref="stage" class="stage" :class="near ? 'hand' : same ? '' : 'cursor-ew-resize'" @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    @wheel.prevent="wheel"
  >
    <template v-if="room.w">
      <BasePic v-if="after" :src="after" alt="After" class="absolute max-w-none" :style="box" />
      <div v-if="!after || !same" class="absolute bg-mat" :style="{ ...box, clipPath: after ? clip : undefined }"><div class="absolute overflow-hidden" :style="{ inset: `${edge * view.z}px` }"><BasePic :src="before" alt="Before" class="absolute max-w-none" :style="old" /></div></div>
      <template v-if="after && !same">
        <div
          class="absolute -ml-[1.5px] w-[3px] cursor-ew-resize bg-mark outline-offset-4" role="slider" tabindex="0" aria-label="Line between before and after" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(cut * 100)"
          :style="{ left: `${line}px`, top: `${Math.max(view.y, 0)}px`, height: `${Math.min(view.y + size[1] * view.z, room.h) - Math.max(view.y, 0)}px` }"
          @keydown.left.prevent="slide(line - room.w / 25)" @keydown.right.prevent="slide(line + room.w / 25)"
        ><i class="absolute top-1/2 left-1/2 grid size-[42px] -translate-1/2 place-items-center rounded-full bg-mark text-on-mark"><GripIcon class="size-6" /></i></div>
        <span v-for="(name, side) in { left: 'Before', right: 'After' }" :key="side" class="pointer-events-none absolute top-3.5 rounded-md border border-line bg-panel px-2.5 py-0.5 text-[13px] font-semibold" :style="{ [side]: '14px' }">{{ name }}</span>
      </template>
    </template>
    <EditorWorking v-if="working" :what="working" :progress="progress" />
    <BaseZoomBar @zoom="zoom" @fit="fit" />
  </div>
</template>
