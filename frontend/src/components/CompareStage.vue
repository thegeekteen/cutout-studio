<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { Frame } from '../api'
import { lay, turned, WHOLE } from '../core/frame'
import { fitting, useView } from '../view'
import Pic from './Pic.vue'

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
    ref="stage" class="stage mat compare" :class="{ near, same }" @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    @wheel.prevent="wheel"
  >
    <template v-if="room.w">
      <Pic v-if="after" :src="after" alt="After" :style="box" />
      <div v-if="!after || !same" class="old mat" :style="{ ...box, clipPath: after ? clip : undefined }"><div :style="{ inset: `${edge * view.z}px` }"><Pic :src="before" alt="Before" :style="old" /></div></div>
      <template v-if="after && !same">
        <div
          class="grip" role="slider" tabindex="0" aria-label="Line between before and after" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(cut * 100)"
          :style="{ left: `${line}px`, top: `${Math.max(view.y, 0)}px`, height: `${Math.min(view.y + size[1] * view.z, room.h) - Math.max(view.y, 0)}px` }"
          @keydown.left.stop.prevent="slide(line - room.w / 25)" @keydown.right.stop.prevent="slide(line + room.w / 25)"
        ><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" /></svg></i></div>
        <span class="lab l">Before</span><span class="lab r">After</span>
      </template>
    </template>
    <div v-if="working" class="working" role="status"><span>{{ working }}</span><progress :value="progress" :aria-label="working" /></div>
    <div class="zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)">−</button>
      <button type="button" @click="fit">Fit</button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)">+</button>
    </div>
  </div>
</template>
