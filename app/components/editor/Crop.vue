<script setup lang="ts">
import { isWhole, lay, shrunk, sizeOf, TILT, towards, turned, WHOLE, widest } from '~/utils/core/frame'

const { setFrame } = usePictures()
const { unsaved } = useStudio()

/** What is kept of a photo: drag the frame, turn, flip, make straight. Saved as you go. */
const props = defineProps<{ picture: Photo }>()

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

const state = computed(() => ({ flip: flip.value, turn: turn.value, tilt: tilt.value, shape: shape.value, upright: upright.value, wanted: wanted.value }))
const steps = useUndo(() => state.value, (was) => {
  flip.value = was.flip
  turn.value = was.turn
  tilt.value = was.tilt
  shape.value = was.shape
  upright.value = was.upright
  wanted.value = was.wanted
})
useDesk({ ...steps, saving, save: keep })
useKeys((e) => {
  const k = e.key.toLowerCase()
  if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y')) return
  e.preventDefault()
  if (k === 'y' || e.shiftKey) steps.redo()
  else steps.undo()
})

const watcher = new ResizeObserver(([e]) => Object.assign(room, { w: e!.contentRect.width, h: e!.contentRect.height }))
onMounted(() => watcher.observe(stage.value!))
onBeforeUnmount(() => {
  watcher.disconnect()
  closes(id, keep())
})
</script>

<template>
  <div ref="stage" class="stage" @pointermove="drag" @pointerup="drop" @pointercancel="drop">
    <template v-if="room.w">
      <div class="absolute" :style="{ left: px(corner[0]), top: px(corner[1]) }"><BasePic :src="src" alt="The whole photo" class="max-w-none" draggable="false" :style="lay(frame, input, z)" /></div>
      <div
        class="absolute cursor-move shadow-[0_0_0_200vmax_#000000b0] outline-2 outline-white focus-visible:outline-mark before:pointer-events-none before:absolute before:inset-x-1/3 before:inset-y-0 before:border-x before:border-white/35 after:pointer-events-none after:absolute after:inset-x-0 after:inset-y-1/3 after:border-y after:border-white/35"
        role="group" tabindex="0" aria-label="What is kept. Arrow keys move it, with Shift they change its size." :style="place"
        @pointerdown.prevent="grab($event, [0, 0])" @keydown="arrows"
      >
        <i
          v-for="h in handles" :key="h.join()" class="absolute z-1 -m-2 size-4 rounded-[5px] border-2 border-on-mark bg-mark after:absolute after:-inset-3.5" :style="{ left: `${50 + 50 * h[0]}%`, top: `${50 + 50 * h[1]}%`, cursor: cursor(h) }"
          @pointerdown.stop.prevent="grab($event, h)"
        />
      </div>
    </template>
  </div>

  <EditorSide>
    <BaseTitle big :title="pixels(output)" hint="Drag the frame or its corners. Only what is inside is kept." />
    <div class="grid grid-cols-2 gap-1.5">
      <UButton :icon="TurnLeftIcon" label="Turn left" class="px-2" @click="turnLeft" />
      <UButton :icon="TurnRightIcon" label="Turn right" class="px-2" @click="turnRight" />
      <UButton :icon="MirrorIcon" label="Flip sideways" class="gap-1 px-1" @click="mirror" />
      <UButton :icon="UpsideDownIcon" label="Flip over" class="px-2" @click="upsideDown" />
    </div>
    <BaseAmount v-model="tilt" label="Straighten" middle :min="-TILT" :max="TILT" :step="0.5" :reset="0" :text="`${tilt.toFixed(1)}°`" />
    <BaseGroup label="Shape">
      <BaseChoice label="Shape" :cols="3" :options="SHAPES.map(([value, label]) => ({ value, label }))" :model-value="shape" @pick="pick" />
      <BaseChoice v-if="sided" label="Upright or wide" :options="[{ value: true, label: 'Upright' }, { value: false, label: 'Wide' }]" :model-value="upright" @pick="stand" />
    </BaseGroup>
    <EditorFoot><UButton :icon="RestoreIcon" label="Back to the whole photo" variant="ghost" :disabled="whole" @click="reset" /></EditorFoot>
  </EditorSide>
</template>
