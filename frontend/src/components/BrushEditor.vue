<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import { api, image, type Box, type Picture, type Stroke } from '../api'
import { AddIcon, AroundIcon, BrushIcon, EraseIcon, HandIcon, LessIcon, RedoIcon, RestoreIcon, SmartIcon, UndoIcon } from '../icons'
import { Painter, canvas, load, type Layers } from '../paint'
import { attempt, edit, note, nothingMissing, notMissing, put, unsaved } from '../store'
import { useView } from '../view'

const props = defineProps<{ picture: Picture }>()
const W = props.picture.editor_width!, H = props.picture.editor_height!

type Tool = 'smart' | 'restore' | 'erase' | 'area'
const tool = ref<Tool>(props.picture.plain_background ? 'smart' : 'restore')
const size = ref(28) // on the screen, so zooming in makes the brush finer
const ghost = ref(true)
const strokes = ref<Stroke[]>([])
const undone = ref<Stroke[]>([])
const saving = ref<'' | 'waiting' | 'busy' | 'failed'>('')
watch(saving, (s) => (s ? unsaved.add(props.picture.id) : unsaved.delete(props.picture.id)))

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen'), map = useTemplateRef('map')
const { room, view, near, fit, centre, zoom, halt, show, at: spot, wheel, fingers, drag } = useView(stage, () => [W, H], { most: () => 8, slack: 0.35 })
const layers = shallowRef<Layers>()
let painter: Painter | undefined

// ---------- drawing ----------

const pointer = ref<{ x: number; y: number } | null>(null) // on the stage
let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }

function paint() {
  frame = 0
  const c = screen.value, l = layers.value
  if (!c || !l || !painter) return
  if (live && !live.area) painter.show(live)
  const g = c.getContext('2d')!, dpr = devicePixelRatio
  fitTo(c, room.w * dpr, room.h * dpr)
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
  if (hint.value && asked.value) g.drawImage(hint.value, Math.round(asked.value[0]), Math.round(asked.value[1]))
  g.lineWidth = 2 / view.z
  for (const b of open.value) {
    const [x0, y0, x1, y1] = b
    g.setLineDash(asked.value && same(b, asked.value) ? [] : [8 / view.z, 6 / view.z])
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
  if (pointer.value && tool.value !== 'area' && !hand.value) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.beginPath()
    g.arc(pointer.value.x, pointer.value.y, (live?.radius ?? radius()) * view.z, 0, 7)
    g.lineWidth = 3
    g.strokeStyle = '#000a'
    g.stroke()
    g.lineWidth = 1.5
    g.strokeStyle = tool.value === 'erase' ? '#ff8f7a' : '#ffffff'
    g.stroke()
  }
  paintMap(l)
}

/** The whole picture, small, with a frame around what is on the stage. */
function paintMap(l: Layers) {
  const c = map.value
  if (!c) return
  const k = mapSize.value.k * devicePixelRatio
  fitTo(c, W * k, H * k)
  const g = c.getContext('2d')!
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.globalAlpha = 0.3
  g.drawImage(l.source, 0, 0, c.width, c.height)
  g.globalAlpha = 1
  g.drawImage(painter!.out, 0, 0, c.width, c.height)
  const line = 2 * devicePixelRatio
  const x0 = Math.max(-view.x / view.z, 0) * k, y0 = Math.max(-view.y / view.z, 0) * k
  const x1 = Math.min((room.w - view.x) / view.z, W) * k, y1 = Math.min((room.h - view.y) / view.z, H) * k
  g.lineWidth = line
  g.strokeStyle = '#ffd447'
  g.strokeRect(x0 + line / 2, y0 + line / 2, x1 - x0 - line, y1 - y0 - line)
}
const mapSize = computed(() => {
  const k = (room.w < 500 ? 90 : 150) / Math.max(W, H)
  return { k, width: `${W * k}px`, height: `${H * k}px` }
})
function fitTo(c: HTMLCanvasElement, w: number, h: number) {
  if (c.width !== Math.round(w)) c.width = Math.round(w)
  if (c.height !== Math.round(h)) c.height = Math.round(h)
}
function goTo(e: PointerEvent) {
  if (!e.buttons) return
  const c = e.currentTarget as HTMLElement, r = c.getBoundingClientRect()
  c.setPointerCapture(e.pointerId)
  centre((e.clientX - r.left) / mapSize.value.k, (e.clientY - r.top) / mapSize.value.k)
}

// ---------- painting ----------

let live: Stroke | null = null
const moving = ref(false) // the hand is switched on
const space = ref(false)
const panning = ref(false)
const hand = computed(() => moving.value || space.value || panning.value)
watch([view, room, ghost, size, tool, pointer, hand], draw)
/** Strokes are kept in the picture's own pixels, whatever the zoom was. */
const radius = () => Math.max(size.value / 2 / view.z, 1)

function at(e: PointerEvent) {
  const q = spot(e)
  return { ...q, px: (q.x - view.x) / view.z, py: (q.y - view.y) / view.z }
}
const round = (v: number) => Math.round(v * 10) / 10

function down(e: PointerEvent) {
  if (!painter) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, { x: q.x, y: q.y })
  panning.value = fingers.size > 1 || e.button > 0 || hand.value
  if (panning.value) {
    if (live) { // a second finger means zooming, not painting
      live = null
      painter.replay(strokes.value)
      draw()
    }
    return
  }
  live = { mode: tool.value === 'erase' || tool.value === 'area' ? 'erase' : 'restore', smart: tool.value === 'smart', area: tool.value === 'area', radius: round(radius()), points: [[round(q.px), round(q.py)]] }
  draw()
}

function move(e: PointerEvent) {
  const q = at(e)
  pointer.value = e.pointerType === 'touch' && !live ? null : { x: q.x, y: q.y }
  if (panning.value) drag(e.pointerId, q)
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: q.x, y: q.y })
  if (!live) return
  for (const ev of e.getCoalescedEvents?.() ?? [e]) {
    const r = at(ev), last = live.points.at(-1)!
    if (Math.hypot(r.px - last[0], r.py - last[1]) > Math.max(live.area ? 0 : live.radius / 8, Math.min(1.5 / view.z, 2))) live.points.push([round(r.px), round(r.py)])
  }
  draw()
}

const scroll = (e: WheelEvent) => { if (!live) wheel(e) }

function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) panning.value = false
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
const same = (a: Box, b: Box) => a.every((v, i) => v === b[i])
const left = ref<Box[]>([]) // left out just now, and not saved yet
const open = computed(() => props.picture.missing.filter((b) => !left.value.some((l) => same(l, b))).filter(([x0, y0, x1, y1]) =>
  !strokes.value.some((s) => s.mode === 'restore' && (s.box
    ? s.box[0] === x0 && s.box[1] === y0
    : s.points.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)))))
const bringBack = (boxes: Box[]) =>
  add(...boxes.map((box): Stroke => ({ mode: 'restore', smart: true, radius: 1, points: [], box: [...box] })))

// one by one: goes to each part and shows what would come back
const queue = ref<Box[]>([])
const step = ref(-1)
const asked = computed(() => queue.value[step.value])
const waits = computed(() => !!asked.value && open.value.some((b) => same(b, asked.value!))) // not painted over yet
const allDone = ref(false)
watch(open, (o) => { if (o.length) allDone.value = false })

function check() {
  queue.value = open.value.map((b) => [...b])
  step.value = 0
  show(asked.value!)
}
function next() {
  step.value = queue.value.findIndex((b, i) => i > step.value && open.value.some((o) => same(o, b)))
  if (asked.value) return show(asked.value)
  allDone.value = !open.value.length
  show(null)
}
function answer(back: boolean) {
  const box = asked.value!
  if (back) bringBack([box])
  else void leaveOut(box)
  next()
}
async function leaveOut(box: Box) {
  left.value.push(box)
  await notMissing(props.picture.id, box)
  left.value = left.value.filter((b) => !same(b, box)) // if saving failed, it is open again
}

/** What "Bring it back" would add, in yellow. */
const hint = computed(() => {
  if (!layers.value || !painter || !asked.value || !waits.value) return null
  void strokes.value // the brush may have changed this spot
  const [x0, y0, x1, y1] = asked.value.map(Math.round) as Box
  const c = canvas(x1 - x0, y1 - y0), g = c.getContext('2d')!
  g.drawImage(layers.value.smart, -x0, -y0)
  g.globalCompositeOperation = 'source-atop'
  g.fillStyle = '#ffd447b8'
  g.fillRect(0, 0, c.width, c.height)
  g.globalCompositeOperation = 'destination-out'
  g.drawImage(painter.out, -x0, -y0)
  return c
})
watch([hint, open], draw)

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
  const on = e.target as HTMLElement
  if (on.matches('input[type=text]')) return
  const k = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)() }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo() }
  else if (e.ctrlKey || e.metaKey || e.altKey) return
  else if (k === '[') size.value = Math.max(6, Math.round(size.value * 0.8))
  else if (k === ']') size.value = Math.min(160, Math.round(size.value * 1.25))
  // over the picture, space moves it, even when a button was used last
  else if (k === ' ' && (pointer.value || !on.matches('button, input'))) { e.preventDefault(); space.value = true }
  else if (k === 'h') moving.value = !moving.value
  else if (live) return
  else if (k === '+' || k === '=') zoom(1.5)
  else if (k === '-') zoom(1 / 1.5)
  else if (k === '0') fit()
}
function release(e: KeyboardEvent) {
  if (e.key !== ' ' || !space.value) return
  e.preventDefault()
  space.value = false
}
const leave = () => { space.value = false } // the key may come up in another window

onMounted(async () => {
  addEventListener('keydown', keys)
  addEventListener('keyup', release)
  addEventListener('blur', leave)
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
  removeEventListener('blur', leave)
  cancelAnimationFrame(frame)
  const { id } = props.picture
  send().finally(() => unsaved.delete(id))
})

const tools: { id: Tool; icon: Component; name: string; about: string }[] = [
  { id: 'smart', icon: SmartIcon, name: 'Bring back, smart', about: 'Paint roughly over a missing part. Only what differs from the background comes back.' },
  { id: 'restore', icon: BrushIcon, name: 'Bring back all', about: 'Everything under the brush comes back, background too. Good for white parts on white.' },
  { id: 'erase', icon: EraseIcon, name: 'Erase', about: 'Paint over what should go.' },
  { id: 'area', icon: AroundIcon, name: 'Erase an area', about: 'Draw a line around it. Everything inside goes, with a clean edge.' },
]
</script>

<template>
  <div
    ref="stage" class="stage mat paint" :class="{ area: tool === 'area', hand, held: panning }"
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="pointer = null"
    @wheel.prevent="scroll" @contextmenu.prevent
  >
    <canvas ref="screen" />
    <span v-if="!layers" class="loading">Opening…</span>
    <canvas
      v-if="near && layers" ref="map" class="map" aria-hidden="true" :style="{ width: mapSize.width, height: mapSize.height }"
      @pointerdown.stop.prevent="goTo" @pointermove.stop="goTo" @pointerenter="pointer = null"
    />
    <div class="zoom" @pointerdown.stop @pointermove.stop @pointerenter="pointer = null">
      <button type="button" class="mover" :aria-pressed="moving" aria-label="Move the picture" title="Move the picture (H, or hold space)" @click="moving = !moving">
        <HandIcon />
      </button>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)"><LessIcon /></button>
      <output>{{ Math.round(view.z * 100) }}%</output>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)"><AddIcon /></button>
      <button type="button" @click="fit">Fit</button>
    </div>
  </div>

  <div class="side">
    <p v-if="picture.kind === 'photo' && picture.frame" class="hint">This shows the whole photo. Your crop stays.</p>
    <div v-if="asked" class="found">
      <strong role="status">Part {{ step + 1 }} of {{ queue.length }}</strong>
      <template v-if="waits">
        <p class="hint">What is yellow would come back. Is it part of the picture? It can also be a shadow or a watermark.</p>
        <div class="row">
          <button type="button" class="btn main grow" @click="answer(true)">Bring it back</button>
          <button type="button" class="btn grow" @click="answer(false)">Leave it out</button>
        </div>
      </template>
      <template v-else>
        <p class="hint">You painted here. Go on when it looks right.</p>
        <button type="button" class="btn main" @click="next">{{ step + 1 < queue.length ? 'Next' : 'Done' }}</button>
      </template>
      <button type="button" class="btn quiet" @click="step = -1">Stop checking</button>
    </div>
    <div v-else-if="open.length" class="found">
      <strong>{{ open.length === 1 ? 'One part' : `${open.length} parts` }} may be missing</strong>
      <p class="hint">They have yellow frames. It can also be a shadow or a watermark.</p>
      <button type="button" class="btn main" :disabled="!layers" @click="check">{{ open.length === 1 ? 'Check it' : 'Check them one by one' }}</button>
      <button type="button" class="btn" :disabled="!layers" @click="bringBack(open)">{{ open.length === 1 ? 'Bring it back' : 'Bring all back' }}</button>
      <button type="button" class="btn" @click="nothingMissing(picture.id)">Nothing is missing</button>
    </div>
    <p v-else-if="allDone" class="found" role="status">All parts checked.</p>

    <div class="tools" role="radiogroup" aria-label="Brush">
      <button v-for="t in tools" :key="t.id" type="button" role="radio" :aria-checked="tool === t.id" @click="tool = t.id; moving = false">
        <strong><component :is="t.icon" />{{ t.name }}</strong><span>{{ t.about }}</span>
      </button>
    </div>
    <p v-if="!picture.plain_background && tool === 'smart'" class="hint">The background here is busy, so the smart brush may bring back too much.</p>

    <label v-if="tool !== 'area'" class="slider">
      <span>Brush size</span><output>{{ size }}</output>
      <input v-model.number="size" type="range" min="6" max="160" />
    </label>
    <label class="switch"><input v-model="ghost" type="checkbox" /><span>Show the original faintly</span></label>

    <div class="row">
      <button type="button" class="btn grow" :disabled="!strokes.length" @click="undo"><UndoIcon />Undo</button>
      <button type="button" class="btn grow" :disabled="!undone.length" @click="redo"><RedoIcon />Redo</button>
      <button type="button" class="btn grow" :disabled="!strokes.length" @click="reset"><RestoreIcon />Undo all</button>
    </div>
    <p class="hint" role="status">
      <template v-if="saving === 'failed'">Not saved. <button type="button" class="link" @click="save">Save again</button></template>
      <template v-else>{{ saving ? 'Saving…' : 'All changes are saved.' }}</template>
    </p>
    <p class="hint keys">Two fingers to move, pinch to zoom, hold space to drag, [ and ] for the brush size, Ctrl+Z to undo.</p>
  </div>
</template>
