<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { api, image, type Box, type Picture, type Stroke } from '../api'
import { Painter, load, type Layers } from '../paint'
import { attempt, edit, note, nothingMissing, put, unsaved } from '../store'

const props = defineProps<{ picture: Picture }>()
const W = props.picture.editor_width!, H = props.picture.editor_height!

type Tool = 'smart' | 'restore' | 'erase' | 'area'
const tool = ref<Tool>(props.picture.plain_background ? 'smart' : 'restore')
const size = ref(Math.round(Math.max(W, H) * 0.03))
const ghost = ref(true)
const strokes = ref<Stroke[]>([])
const undone = ref<Stroke[]>([])
const saving = ref<'' | 'waiting' | 'busy' | 'failed'>('')
watch(saving, (s) => (s ? unsaved.add(props.picture.id) : unsaved.delete(props.picture.id)))

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen')
const layers = shallowRef<Layers>()
let painter: Painter | undefined

// ---------- drawing ----------

const view = reactive({ x: 0, y: 0, z: 1 })
let fitZ = 1
const pointer = ref<{ x: number; y: number } | null>(null)
let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }

function paint() {
  frame = 0
  const c = screen.value, l = layers.value
  if (!c || !l || !painter) return
  if (live && !live.area) painter.show(live)
  const g = c.getContext('2d')!, dpr = devicePixelRatio
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, c.width, c.height)
  g.setTransform(view.z * dpr, 0, 0, view.z * dpr, view.x * dpr, view.y * dpr)
  g.imageSmoothingQuality = 'high'
  if (ghost.value) {
    g.globalAlpha = 0.35
    g.drawImage(l.source, 0, 0)
    g.globalAlpha = 1
  }
  g.drawImage(painter.out, 0, 0)
  g.lineWidth = 2 / view.z
  for (const [x0, y0, x1, y1] of open.value) {
    g.setLineDash([8 / view.z, 6 / view.z])
    g.strokeStyle = '#ffd447'
    g.strokeRect(x0, y0, x1 - x0, y1 - y0)
  }
  g.setLineDash([])
  if (live?.area) {
    g.beginPath()
    live.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.fillStyle = '#ff8f7a55'
    g.fill()
    g.lineWidth = 2 / view.z
    g.strokeStyle = '#ff8f7a'
    g.stroke()
  }
  if (pointer.value && tool.value !== 'area') {
    g.beginPath()
    g.arc(pointer.value.x, pointer.value.y, size.value / 2, 0, 7)
    g.lineWidth = 3 / view.z
    g.strokeStyle = '#000a'
    g.stroke()
    g.lineWidth = 1.5 / view.z
    g.strokeStyle = tool.value === 'erase' ? '#ff8f7a' : '#ffffff'
    g.stroke()
  }
}
watch([view, ghost, size, tool, pointer], draw)

function resize() {
  const c = screen.value!, r = stage.value!.getBoundingClientRect()
  const old = fitZ
  c.width = r.width * devicePixelRatio
  c.height = r.height * devicePixelRatio
  fitZ = Math.min(r.width / W, r.height / H) * 0.94
  if (view.z === old || view.z === 1) fit()
  draw()
}
function fit() {
  const r = stage.value!.getBoundingClientRect()
  Object.assign(view, { z: fitZ, x: (r.width - W * fitZ) / 2, y: (r.height - H * fitZ) / 2 })
}
function zoom(by: number, cx?: number, cy?: number) {
  const r = stage.value!.getBoundingClientRect()
  cx ??= r.width / 2
  cy ??= r.height / 2
  const z = Math.min(Math.max(view.z * by, fitZ * 0.7), 8)
  view.x = cx - ((cx - view.x) * z) / view.z
  view.y = cy - ((cy - view.y) * z) / view.z
  view.z = z
}

// ---------- painting ----------

let live: Stroke | null = null
const fingers = new Map<number, { x: number; y: number }>()
let panning = false
const space = ref(false)

function at(e: PointerEvent) {
  const r = stage.value!.getBoundingClientRect()
  return { sx: e.clientX - r.left, sy: e.clientY - r.top, x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }
}
const round = (v: number) => Math.round(v * 10) / 10

function down(e: PointerEvent) {
  if (!painter) return
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, { x: q.sx, y: q.sy })
  panning = fingers.size > 1 || e.button === 1 || space.value
  if (panning) {
    if (live) { // a second finger means zooming, not painting
      live = null
      painter.replay(strokes.value)
      draw()
    }
    return
  }
  if (e.button) return
  live = { mode: tool.value === 'erase' || tool.value === 'area' ? 'erase' : 'restore', smart: tool.value === 'smart', area: tool.value === 'area', radius: size.value / 2, points: [[round(q.x), round(q.y)]] }
  draw()
}

function move(e: PointerEvent) {
  const q = at(e)
  pointer.value = e.pointerType === 'touch' && !live ? null : { x: q.x, y: q.y }
  const was = fingers.get(e.pointerId)
  if (panning && was) {
    const others = [...fingers].filter(([id]) => id !== e.pointerId).map(([, f]) => f)
    if (others[0]) {
      const o = others[0]
      const d0 = Math.hypot(was.x - o.x, was.y - o.y), d1 = Math.hypot(q.sx - o.x, q.sy - o.y)
      if (d0 > 5) zoom(d1 / d0, (q.sx + o.x) / 2, (q.sy + o.y) / 2)
    }
    const share = others[0] ? 0.5 : 1
    view.x += (q.sx - was.x) * share
    view.y += (q.sy - was.y) * share
  }
  if (was) fingers.set(e.pointerId, { x: q.sx, y: q.sy })
  if (!live) return
  for (const ev of e.getCoalescedEvents?.() ?? [e]) {
    const r = at(ev), last = live.points.at(-1)!
    if (Math.hypot(r.x - last[0], r.y - last[1]) > (live.area ? 2 : Math.max(live.radius / 8, 1))) live.points.push([round(r.x), round(r.y)])
  }
  draw()
}

function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) panning = false
  if (e.pointerType === 'touch') pointer.value = null
  if (!live) return
  const s = live
  live = null
  if (e.type === 'pointercancel') painter!.replay(strokes.value)
  else if (!s.area || s.points.length > 2) add(s)
  draw()
}

function add(...news: Stroke[]) {
  for (const s of news) {
    painter!.show(s)
    painter!.commit()
  }
  strokes.value = [...strokes.value, ...news]
  undone.value = []
  save()
  draw()
}
function undo() {
  const s = strokes.value.at(-1)
  if (!s || live) return
  strokes.value = strokes.value.slice(0, -1)
  undone.value.push(s)
  again()
}
function redo() {
  const s = undone.value.pop()
  if (!s || live) return
  strokes.value = [...strokes.value, s]
  again()
}
function reset() {
  undone.value = [...strokes.value].reverse()
  strokes.value = []
  again()
}
function again() {
  painter!.replay(strokes.value)
  save()
  draw()
}

// ---------- parts the model may have missed ----------

// a place counts as handled once a stroke or "bring back" touches it
const open = computed(() => props.picture.missing.filter(([x0, y0, x1, y1]) =>
  !strokes.value.some((s) => s.mode === 'restore' && (s.box
    ? s.box[0] === x0 && s.box[1] === y0
    : s.points.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)))))
const bringBack = (boxes: Box[]) =>
  add(...boxes.map((box): Stroke => ({ mode: 'restore', smart: true, radius: 1, points: [], box: [...box] })))

// ---------- saving ----------

let timer = 0
let running: Promise<void> | null = null
function save() {
  saving.value = 'waiting'
  clearTimeout(timer)
  timer = window.setTimeout(send, 500)
}
async function send() {
  clearTimeout(timer)
  if (running) return // it looks again when it finishes
  while (saving.value === 'waiting') {
    saving.value = 'busy'
    let ok = false
    running = edit(() => api.paint(props.picture.id, strokes.value), (p) => { put(p); ok = true })
    await running
    running = null
    if ((saving.value as string) === 'busy') saving.value = ok ? '' : 'failed'
  }
}

function keys(e: KeyboardEvent) {
  if ((e.target as HTMLElement).matches('input[type=text]')) return
  const k = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)() }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo() }
  else if (k === '[') size.value = Math.max(4, Math.round(size.value * 0.8))
  else if (k === ']') size.value = Math.min(300, Math.round(size.value * 1.25))
  else if (k === ' ' && !(e.target as HTMLElement).matches('button')) { e.preventDefault(); space.value = true }
}
const release = (e: KeyboardEvent) => { if (e.key === ' ') space.value = false }

const watcher = new ResizeObserver(resize)
onMounted(async () => {
  addEventListener('keydown', keys)
  addEventListener('keyup', release)
  watcher.observe(stage.value!)
  await attempt(async () => {
    const p = props.picture
    const [source, base, smart, saved] = await Promise.all([
      load(image(p, 'source')), load(image(p, 'base')), load(image(p, 'smart')), api.strokes(p.id)])
    painter = new Painter({ source, base, smart })
    strokes.value = saved.strokes
    painter.replay(strokes.value)
    layers.value = { source, base, smart }
    draw()
  })
  if (!painter) note('The editor could not open. Try again.')
})
onBeforeUnmount(() => {
  removeEventListener('keydown', keys)
  removeEventListener('keyup', release)
  watcher.disconnect()
  cancelAnimationFrame(frame)
  const { id } = props.picture
  send().finally(() => unsaved.delete(id))
})

const tools: { id: Tool; name: string; about: string }[] = [
  { id: 'smart', name: 'Bring back, smart', about: 'Paint roughly over a missing part. Only what differs from the background comes back.' },
  { id: 'restore', name: 'Bring back all', about: 'Everything under the brush comes back, background too. Good for white parts on white.' },
  { id: 'erase', name: 'Erase', about: 'Paint over what should go.' },
  { id: 'area', name: 'Erase an area', about: 'Draw a line around it. Everything inside goes, with a clean edge.' },
]
</script>

<template>
  <div
    ref="stage" class="stage mat paint" :class="{ pan: space, area: tool === 'area' }"
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="pointer = null"
    @wheel.prevent="(e) => zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY)"
  >
    <canvas ref="screen" />
    <span v-if="!layers" class="loading">Opening…</span>
    <div class="zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)">−</button>
      <button type="button" @click="fit">Fit</button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)">+</button>
    </div>
  </div>

  <div class="side">
    <div v-if="open.length" class="found">
      <strong>{{ open.length === 1 ? 'One part' : `${open.length} parts` }} may be missing</strong>
      <p class="hint">Look inside the yellow frames. It can also be a shadow or a watermark.</p>
      <button type="button" class="btn main" :disabled="!layers" @click="bringBack(open)">{{ open.length === 1 ? 'Bring it back' : 'Bring all back' }}</button>
      <button type="button" class="btn" @click="nothingMissing(picture.id)">Nothing is missing</button>
    </div>

    <div class="tools" role="radiogroup" aria-label="Brush">
      <button v-for="t in tools" :key="t.id" type="button" role="radio" :aria-checked="tool === t.id" @click="tool = t.id">
        <strong>{{ t.name }}</strong><span>{{ t.about }}</span>
      </button>
    </div>
    <p v-if="!picture.plain_background && tool === 'smart'" class="hint">The background here is busy, so the smart brush may bring back too much.</p>

    <label v-if="tool !== 'area'" class="slider">
      <span>Brush size</span><output>{{ size }}</output>
      <input v-model.number="size" type="range" min="4" max="300" />
    </label>
    <label class="switch"><input v-model="ghost" type="checkbox" /><span>Show the original faintly</span></label>

    <div class="row">
      <button type="button" class="btn grow" :disabled="!strokes.length" @click="undo">Undo</button>
      <button type="button" class="btn grow" :disabled="!undone.length" @click="redo">Redo</button>
      <button type="button" class="btn grow" :disabled="!strokes.length" @click="reset">Undo all</button>
    </div>
    <p class="hint" role="status">
      <template v-if="saving === 'failed'">Not saved. <button type="button" class="link" @click="save">Save again</button></template>
      <template v-else>{{ saving ? 'Saving…' : 'All changes are saved.' }}</template>
    </p>
    <p class="hint keys">Scroll to zoom, hold space to move, [ and ] for the brush size, Ctrl+Z to undo.</p>
  </div>
</template>
