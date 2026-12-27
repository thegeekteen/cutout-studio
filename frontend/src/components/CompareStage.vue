<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import Pic from './Pic.vue'

/** Before on the left of the line, after on the right. Drag the line; scroll or pinch to look closer. */
const props = defineProps<{ before: string; after: string | null; size: [number, number]; working: string; progress: number }>()

const stage = useTemplateRef('stage')
const room = reactive({ w: 0, h: 0 })
const view = reactive({ x: 0, y: 0, z: 1 }) // of the finished photo's pixels
const cut = ref(0.5) // of the stage's width
const EDGE = 24
const fitZ = computed(() => Math.min((room.w - 2 * EDGE) / props.size[0], (room.h - 2 * EDGE) / props.size[1]))
const near = computed(() => view.z > fitZ.value * 1.01)

function fit() {
  const z = fitZ.value
  Object.assign(view, { z, x: (room.w - props.size[0] * z) / 2, y: (room.h - props.size[1] * z) / 2 })
}
function hold() { // the photo never leaves the stage
  const w = props.size[0] * view.z, h = props.size[1] * view.z
  view.x = w <= room.w ? (room.w - w) / 2 : Math.min(EDGE, Math.max(view.x, room.w - w - EDGE))
  view.y = h <= room.h ? (room.h - h) / 2 : Math.min(EDGE, Math.max(view.y, room.h - h - EDGE))
}
function zoom(by: number, cx = room.w / 2, cy = room.h / 2) {
  const z = Math.min(Math.max(view.z * by, fitZ.value), Math.max(4, fitZ.value * 8))
  view.x = cx - ((cx - view.x) * z) / view.z
  view.y = cy - ((cy - view.y) * z) / view.z
  view.z = z
  hold()
}
// another quality is another number of pixels: stay at the same spot
watch(() => props.size, (now, was) => {
  if (now[0] === was[0]) return
  const close = view.z / (Math.min((room.w - 2 * EDGE) / was[0], (room.h - 2 * EDGE) / was[1]))
  if (close < 1.01) return fit()
  view.z *= was[0] / now[0]
  hold()
})

const box = computed(() => ({ left: `${view.x}px`, top: `${view.y}px`, width: `${props.size[0] * view.z}px`, height: `${props.size[1] * view.z}px` }))
const line = computed(() => cut.value * room.w)
const clip = computed(() => `inset(0 ${Math.max(view.x + props.size[0] * view.z - line.value, 0)}px 0 0)`)

const fingers = new Map<number, { x: number; y: number }>()
let sliding = false
const at = (e: PointerEvent) => {
  const r = stage.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
const slide = (x: number) => (cut.value = Math.min(Math.max(x / room.w, 0), 1))
function down(e: PointerEvent) {
  if (e.button) return
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, q)
  sliding = fingers.size === 1 && (!near.value || Math.abs(q.x - line.value) < 26)
  if (sliding) slide(q.x)
}
function move(e: PointerEvent) {
  const was = fingers.get(e.pointerId)
  if (!was) return
  const q = at(e)
  fingers.set(e.pointerId, q)
  if (sliding) return void slide(q.x)
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1]
  if (other) {
    const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(q.x - other.x, q.y - other.y)
    if (d0 > 5) zoom(d1 / d0, (q.x + other.x) / 2, (q.y + other.y) / 2)
  }
  view.x += (q.x - was.x) * (other ? 0.5 : 1)
  view.y += (q.y - was.y) * (other ? 0.5 : 1)
  hold()
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) sliding = false
}

const watcher = new ResizeObserver(([e]) => {
  const whole = !near.value || !room.w
  Object.assign(room, { w: e!.contentRect.width, h: e!.contentRect.height })
  if (whole) fit()
  else hold()
})
onMounted(() => watcher.observe(stage.value!))
onBeforeUnmount(() => watcher.disconnect())
</script>

<template>
  <div
    ref="stage" class="stage mat compare" :class="{ near }" @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    @wheel.prevent="(e) => { const r = stage!.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top) }"
  >
    <template v-if="room.w">
      <Pic v-if="after" :src="after" alt="After" :style="box" />
      <div class="old mat" :style="{ ...box, clipPath: after ? clip : undefined }"><Pic :src="before" alt="Before" /></div>
      <template v-if="after">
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
