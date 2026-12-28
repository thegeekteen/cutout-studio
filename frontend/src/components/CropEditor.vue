<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { type Box, type Frame, type Photo, uncropped } from '../api'
import { isWhole, lay, shrunk, sizeOf, TILT, towards, turned, WHOLE, widest } from '../core/frame'
import { DoneIcon, MirrorIcon, RestoreIcon, TurnLeftIcon, TurnRightIcon, UpsideDownIcon } from '../icons'
import { pixels, setFrame, unsaved } from '../store'
import { fitting } from '../view'
import Pic from './Pic.vue'

/** What is kept of a photo: drag the frame, turn, flip, make straight. Saved as you go. */
const props = defineProps<{ picture: Photo }>()
defineEmits<{ done: [] }>()

const { id, input } = props.picture
const src = uncropped(props.picture, 2000) // the same all the time: only the frame changes here
const least = Math.min(32, ...input)

// ---------- the frame, in pixels of the turned photo ----------

const was = props.picture.frame ?? WHOLE
const flip = ref(was.flip)
const turn = ref(was.turn)
const tilt = ref(was.tilt)
const size = computed(() => turned(turn.value, input))
const all = (): Box => [0, 0, ...size.value]
/** What was chosen. While the photo is tilted the frame may have to be smaller, but it grows back. */
const wanted = shallowRef<Box>(was.box.map((v, i) => v * size.value[i % 2]!) as Box)
const box = computed(() => shrunk(wanted.value, size.value, tilt.value))
const frame = computed((): Frame => {
  const part = box.value.map((v, i) => Math.min(Math.max(Math.round((v / size.value[i % 2]!) * 1e6) / 1e6, 0), 1)) as Box
  return { flip: flip.value, turn: turn.value, tilt: tilt.value, box: part }
})
const whole = computed(() => isWhole(frame.value))
const output = computed(() => sizeOf(frame.value, props.picture.whole))

const SHAPES = [['free', 'Free'], ['own', 'Original'], ['1', '1 : 1'], ['1.25', '5 : 4'], ['1.5', '3 : 2'], [`${16 / 9}`, '16 : 9']] as const
const shape = ref('free')
const upright = ref(size.value[1] > size.value[0])
const sided = computed(() => +shape.value > 1) // can stand or lie
const ratio = computed(() => {
  if (shape.value === 'free') return null
  if (shape.value === 'own') return size.value[0] / size.value[1]
  return upright.value ? 1 / +shape.value : +shape.value
})
function pick(s: string) {
  shape.value = s
  if (ratio.value) wanted.value = widest(size.value, tilt.value, ratio.value)
}
function stand(yes: boolean) {
  upright.value = yes
  pick(shape.value)
}

function turnRight() {
  const [x0, y0, x1, y1] = wanted.value
  const h = size.value[1]
  wanted.value = [h - y1, x0, h - y0, x1]
  turn.value = ((turn.value + 1) % 4) as Frame['turn']
  upright.value = !upright.value
}
function turnLeft() {
  for (let i = 0; i < 3; i++) turnRight()
}
function mirror() {
  const [x0, y0, x1, y1] = wanted.value
  const w = size.value[0]
  wanted.value = [w - x1, y0, w - x0, y1]
  turn.value = ((4 - turn.value) % 4) as Frame['turn'] // the flip comes before the turn
  flip.value = !flip.value
  tilt.value = -tilt.value || 0
}
function upsideDown() {
  mirror()
  turnRight()
  turnRight()
}
function reset() {
  flip.value = false
  turn.value = 0
  tilt.value = 0
  shape.value = 'free'
  upright.value = size.value[1] > size.value[0]
  wanted.value = all()
}

// ---------- dragging ----------

const stage = useTemplateRef('stage')
const room = reactive({ w: 0, h: 0 })
const z = computed(() => fitting(room, size.value))
const corner = computed(() => [(room.w - size.value[0] * z.value) / 2, (room.h - size.value[1] * z.value) / 2] as const)
const px = (v: number) => `${v}px`
const place = computed(() => {
  const [x0, y0, x1, y1] = box.value.map((v) => v * z.value) as Box
  return { left: px(corner.value[0] + x0), top: px(corner.value[1] + y0), width: px(x1 - x0), height: px(y1 - y0) }
})

type Side = -1 | 0 | 1
const handles = computed(() => {
  const corners: [Side, Side][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  return ratio.value ? corners : [...corners, [0, -1], [1, 0], [0, 1], [-1, 0]] as [Side, Side][]
})
const cursor = ([x, y]: [Side, Side]) => (!x ? 'ns-resize' : !y ? 'ew-resize' : x === y ? 'nwse-resize' : 'nesw-resize')

/** The box with this side or corner moved by dx, dy; without either, all of it. */
function pull(start: Box, [hx, hy]: [Side, Side], dx: number, dy: number) {
  const [x0, y0, x1, y1] = start
  const go = (b: Box, to: Box) => towards(b, to, size.value, tilt.value)
  let now = box.value
  if (hx && hy && ratio.value) {
    const [ax, ay] = [hx > 0 ? x0 : x1, hy > 0 ? y0 : y1] // this corner stays
    const w = Math.max(x1 - x0 + hx * dx, (y1 - y0 + hy * dy) * ratio.value, least, least * ratio.value)
    const [bx, by] = [ax + hx * w, ay + (hy * w) / ratio.value]
    wanted.value = go(now, [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)])
    return
  }
  // one direction after the other, so that it slides along an edge
  const [l, r] = hx || hy ? [hx < 0 ? Math.min(x0 + dx, x1 - least) : x0, hx > 0 ? Math.max(x1 + dx, x0 + least) : x1] : [x0 + dx, x1 + dx]
  const [t, b] = hx || hy ? [hy < 0 ? Math.min(y0 + dy, y1 - least) : y0, hy > 0 ? Math.max(y1 + dy, y0 + least) : y1] : [y0 + dy, y1 + dy]
  now = go(now, [l, now[1], r, now[3]])
  wanted.value = go(now, [now[0], t, now[2], b])
}

let held: { id: number; x: number; y: number; start: Box; side: [Side, Side] } | null = null
function grab(e: PointerEvent, side: [Side, Side]) {
  if (e.button || held) return
  stage.value!.setPointerCapture(e.pointerId)
  held = { id: e.pointerId, x: e.clientX, y: e.clientY, start: box.value, side }
}
function drag(e: PointerEvent) {
  if (held?.id === e.pointerId) pull(held.start, held.side, (e.clientX - held.x) / z.value, (e.clientY - held.y) / z.value)
}
function drop(e: PointerEvent) {
  if (held?.id === e.pointerId) held = null
}
/** Arrows move the frame; with Shift they change its size. */
function arrows(e: KeyboardEvent) {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
  if (!d) return
  e.preventDefault()
  const by = Math.max(...size.value) / 100
  if (e.shiftKey && ratio.value) pull(box.value, [1, 1], (d[0]! + d[1]!) * by, (d[0]! + d[1]!) * by / ratio.value)
  else pull(box.value, e.shiftKey ? [Math.abs(d[0]!) as Side, Math.abs(d[1]!) as Side] : [0, 0], d[0]! * by, d[1]! * by)
}

// ---------- keeping ----------

const saving = ref<'' | 'busy' | 'failed'>('')
let kept = JSON.stringify(frame.value)
let timer = 0
let last = Promise.resolve()
/** Comes back when the frame of now is saved, or could not be. */
function keep(): Promise<void> {
  clearTimeout(timer)
  if (JSON.stringify(frame.value) !== kept) last = send()
  else if (saving.value !== 'busy') unsaved.delete(id) // changed and changed back
  return last
}
async function send() {
  const now = JSON.stringify(frame.value)
  const before = kept
  kept = now
  saving.value = 'busy'
  const ok = await setFrame(id, whole.value ? null : frame.value)
  if (kept !== now) return // a newer one is on its way
  if (!ok) kept = before
  saving.value = ok ? '' : 'failed'
  if (JSON.stringify(frame.value) === now) unsaved.delete(id)
}
watch(frame, () => {
  unsaved.add(id)
  clearTimeout(timer)
  timer = window.setTimeout(keep, 500)
})
defineExpose({ keep })

const watcher = new ResizeObserver(([e]) => Object.assign(room, { w: e!.contentRect.width, h: e!.contentRect.height }))
onMounted(() => watcher.observe(stage.value!))
onBeforeUnmount(() => {
  watcher.disconnect()
  void keep()
})
</script>

<template>
  <div ref="stage" class="stage mat cropping" @pointermove="drag" @pointerup="drop" @pointercancel="drop">
    <template v-if="room.w">
      <div class="under" :style="{ left: px(corner[0]), top: px(corner[1]) }"><Pic :src="src" alt="The whole photo" draggable="false" :style="lay(frame, input, z)" /></div>
      <div
        class="cropbox" role="group" tabindex="0" aria-label="What is kept. Arrow keys move it, with Shift they change its size." :style="place"
        @pointerdown.prevent="grab($event, [0, 0])" @keydown="arrows"
      >
        <i
          v-for="h in handles" :key="h.join()" :style="{ left: `${50 + 50 * h[0]}%`, top: `${50 + 50 * h[1]}%`, cursor: cursor(h) }"
          @pointerdown.stop.prevent="grab($event, h)"
        />
      </div>
    </template>
  </div>

  <div class="side">
    <div class="result">
      <strong>{{ pixels(output) }}</strong>
      <span class="hint">Drag the frame or its corners. Only what is inside is kept.</span>
    </div>
    <div class="buttons">
      <button type="button" class="btn" @click="turnLeft"><TurnLeftIcon />Turn left</button>
      <button type="button" class="btn" @click="turnRight"><TurnRightIcon />Turn right</button>
      <button type="button" class="btn" @click="mirror"><MirrorIcon />Flip sideways</button>
      <button type="button" class="btn" @click="upsideDown"><UpsideDownIcon />Flip over</button>
    </div>
    <label class="slider">
      <span>Straighten</span><output>{{ tilt.toFixed(1) }}°</output>
      <input v-model.number="tilt" type="range" :min="-TILT" :max="TILT" step="0.5" />
    </label>
    <div class="settings">
      <fieldset>
        <legend>Shape</legend>
        <div class="seg shapes">
          <button v-for="[s, label] in SHAPES" :key="s" type="button" :aria-pressed="shape === s" @click="pick(s)">{{ label }}</button>
        </div>
        <div v-if="sided" class="seg">
          <button type="button" :aria-pressed="upright" @click="stand(true)">Upright</button>
          <button type="button" :aria-pressed="!upright" @click="stand(false)">Wide</button>
        </div>
      </fieldset>
    </div>
    <div class="foot">
      <button type="button" class="btn main" @click="$emit('done')"><DoneIcon />Done</button>
      <button type="button" class="btn quiet" :disabled="whole" @click="reset"><RestoreIcon />Back to the whole photo</button>
    </div>
    <p class="hint" role="status">
      <template v-if="saving === 'failed'">Not saved. <button type="button" class="link" @click="keep">Save again</button></template>
      <template v-else>{{ saving ? 'Saving…' : 'All changes are saved.' }}</template>
    </p>
  </div>
</template>
