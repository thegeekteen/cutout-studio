<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import { api, image, type Box, type Mark, type Patch, type Picture } from '../api'
import { boxOf, groups, holeOf, markOf, moved, roomFor } from '../core/heal'
import { MOST, STEP, around } from '../core/spots'
import { AddIcon, DoneIcon, FillIcon, FindIcon, HandIcon, LessIcon, LikeIcon, RedoIcon, RestoreIcon, UndoIcon } from '../icons'
import { canvas, load } from '../paint'
import { ask, attempt, note, question, touch, unsaved } from '../store'
import { useView } from '../view'

/** Fills small spots in the picture as it came. It finds them, the user decides. */
const props = defineProps<{ picture: Picture }>()
const emit = defineEmits<{ done: [] }>()
const [W, H] = props.picture.input

type Tool = 'find' | 'like' | 'all'
type Point = [number, number]
const tool = ref<Tool>('find')
const sizes = ref<Record<Tool, number>>({ find: 36, like: 20, all: 20 }) // on the screen, as in the other brush
const size = computed({ get: () => sizes.value[tool.value], set: (v) => { sizes.value[tool.value] = v } })
const more = ref(50)

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen')
const { room, view, fit, zoom, halt, at: spot, wheel, fingers, drag } = useView(stage, () => [W, H], { most: (whole) => Math.max(8, whole * 8), slack: 0.35 })

// ---------- the picture ----------

let full: HTMLCanvasElement | undefined
let small: HTMLCanvasElement | undefined // for looking at a large one from afar: much quicker to draw
const SMALL = Math.min(2000 / Math.max(W, H), 1)
const opened = ref(false)
const pixels = ([x0, y0, x1, y1]: Box) => {
  const { data } = full!.getContext('2d')!.getImageData(x0, y0, x1 - x0, y1 - y0)
  return { width: x1 - x0, height: y1 - y0, data }
}

type Fill = Patch & { before: Uint8ClampedArray }
const steps = shallowRef<Fill[][]>([])
const undone = shallowRef<Fill[][]>([])

function paste({ box, d }: Mark, data: Uint8Array | Uint8ClampedArray) {
  const [x0, y0, x1, y1] = box
  const g = full!.getContext('2d')!
  const now = g.getImageData(x0, y0, x1 - x0, y1 - y0)
  for (let i = 0; i < d.length; i++) if (d[i]) now.data.set(data.subarray(i * 4, i * 4 + 3), i * 4)
  g.putImageData(now, x0, y0)
  if (!small) return
  const pad = Math.ceil(2 / SMALL) // whole pixels of the small one, and their neighbours
  const [a, b, c, e] = [Math.floor((x0 - pad) * SMALL), Math.floor((y0 - pad) * SMALL), Math.ceil((x1 + pad) * SMALL), Math.ceil((y1 + pad) * SMALL)]
  const s = small.getContext('2d')!
  s.clearRect(a, b, c - a, e - b)
  s.drawImage(full!, a / SMALL, b / SMALL, (c - a) / SMALL, (e - b) / SMALL, a, b, c - a, e - b)
}

// ---------- filling ----------

const filling = shallowRef<Mark[]>([]) // not filled yet, shown until they are
let last: Promise<void> = Promise.resolve()
function fill(marks: Mark[]) {
  filling.value = [...filling.value, ...marks]
  last = last.then(async () => {
    const done = await attempt(() => Promise.all(groups(marks, W, H).map(async (g): Promise<Fill> => {
      const [box, wide] = [boxOf(g), roomFor(boxOf(g), W, H)]
      const p = await api.heal(pixels(wide), holeOf(marks, wide))
      const [w, h] = [box[2] - box[0], box[3] - box[1]]
      const data = new Uint8Array(w * h * 4)
      for (let y = 0; y < h; y++) {
        const from = ((y + box[1] - wide[1]) * p.width + box[0] - wide[0]) * 4
        data.set(p.data.subarray(from, from + w * 4), y * w * 4)
      }
      return { box, d: holeOf(g, box).d, data, before: pixels(box).data }
    })))
    filling.value = filling.value.filter((m) => !marks.includes(m))
    if (!done) return
    for (const f of done) paste(f, f.data)
    steps.value = [...steps.value, done]
    undone.value = []
  })
}

function undo() {
  if (live || filling.value.length) return
  if (areas.value.length) return void (areas.value = areas.value.slice(0, -1))
  const s = steps.value.at(-1)
  if (!s) return
  for (const f of [...s].reverse()) paste(f, f.before)
  steps.value = steps.value.slice(0, -1)
  undone.value = [...undone.value, s]
}
function redo() {
  const s = undone.value.at(-1)
  if (!s || live || filling.value.length) return
  for (const f of s) paste(f, f.data)
  undone.value = undone.value.slice(0, -1)
  steps.value = [...steps.value, s]
}
function undoAll() {
  clear()
  while (steps.value.length) undo()
}

// ---------- finding ----------

const areas = shallowRef<Mark[]>([]) // painted, or the one example
const left = ref<Point[]>([]) // clicked: the marks here are left out
const found = shallowRef<Mark[]>([])
const all = ref(0)
const looking = ref(false)
const looked = ref(false)

const inside = (m: Mark, x: number, y: number, slack = 0) => {
  const [x0, y0, x1, y1] = m.box
  if (x < x0 - slack || y < y0 - slack || x >= x1 + slack || y >= y1 + slack) return false
  return slack > 0 || !!m.d[(Math.floor(y) - y0) * (x1 - x0) + Math.floor(x) - x0]
}
const kept = computed(() => found.value.filter((m) => !left.value.some(([x, y]) => inside(m, x, y))))

let round = 0
async function find() {
  const mine = ++round
  if (!areas.value.length) {
    found.value = []
    left.value = []
    looking.value = looked.value = false
    return
  }
  looking.value = true
  const [what, some, how] = [tool.value, areas.value, more.value]
  await last // what is being filled is not found again
  if (mine !== round) return
  const got = await attempt(async () => {
    if (what === 'like') return api.marksLike(pixels([0, 0, W, H]), some[0]!, how)
    const marks = (await Promise.all(some.map(async (a) => {
      const box = around(a.box, W, H)
      return (await api.marksIn(pixels(box), moved(a, -box[0], -box[1]), how)).map((m) => moved(m, box[0], box[1]))
    }))).flat()
    return { marks, all: marks.length }
  })
  if (mine !== round) return
  looking.value = false
  looked.value = !!got
  found.value = got?.marks ?? []
  all.value = got?.all ?? 0
}
watch(areas, find)
let timer = 0
watch(more, () => {
  clearTimeout(timer)
  if (areas.value.length) timer = window.setTimeout(find, 120)
})
const clear = () => { areas.value = [] }
watch(tool, clear)

function fillFound() {
  if (!kept.value.length || looking.value) return
  fill(kept.value)
  clear()
}
/** A click on a mark: leave it out, or take it back. */
function toggle(x: number, y: number): boolean {
  const slack = 6 / view.z // small ones are hard to hit
  const hits = found.value.filter((m) => inside(m, x, y))
  const m = hits.length ? hits : found.value.filter((m) => inside(m, x, y, slack)).slice(0, 1)
  if (!m.length) return false
  if (m.some((n) => kept.value.includes(n))) {
    // a spot that belongs to the mark, also when the click was next to it
    for (const n of m) {
      const i = n.d.findIndex(Boolean), w = n.box[2] - n.box[0]
      left.value.push([n.box[0] + (i % w), n.box[1] + Math.floor(i / w)])
    }
  } else left.value = left.value.filter(([a, b]) => !m.some((n) => inside(n, a, b)))
  return true
}

// ---------- drawing ----------

const pointer = ref<{ x: number; y: number } | null>(null)
let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }

const pictures = new WeakMap<Mark, HTMLCanvasElement>()
function yellow(m: Mark) {
  let c = pictures.get(m)
  if (c) return c
  const [w, h] = [m.box[2] - m.box[0], m.box[3] - m.box[1]]
  c = canvas(w, h)
  const g = c.getContext('2d')!, out = g.createImageData(w, h)
  for (let i = 0; i < m.d.length; i++) if (m.d[i]) out.data.set([255, 212, 71, 255], i * 4)
  g.putImageData(out, 0, 0)
  pictures.set(m, c)
  return c
}

function paint() {
  frame = 0
  const c = screen.value
  if (!c || !full || !opened.value) return
  const g = c.getContext('2d')!, dpr = devicePixelRatio
  const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)]
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, w, h)
  g.setTransform(view.z * dpr, 0, 0, view.z * dpr, view.x * dpr, view.y * dpr)
  g.imageSmoothingEnabled = view.z * dpr < 4
  g.imageSmoothingQuality = 'high'
  g.drawImage(small && view.z * dpr <= SMALL * 1.2 ? small : full, 0, 0, W, H)

  g.lineWidth = 1.5 / view.z
  const show = (m: Mark, on: boolean) => {
    const [x0, y0, x1, y1] = m.box
    g.globalAlpha = on ? 0.8 : 0
    if (on) g.drawImage(yellow(m), x0, y0)
    g.globalAlpha = 1
    // too small to see from here, or left out: a ring
    const tiny = Math.max(x1 - x0, y1 - y0) * view.z < 9
    if (on && !tiny) return
    g.strokeStyle = on ? '#ffd447' : '#ffffffb0'
    g.setLineDash(on ? [] : [4 / view.z, 4 / view.z])
    g.beginPath()
    g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max((x1 - x0) / 2, 0) + 5 / view.z, Math.max((y1 - y0) / 2, 0) + 5 / view.z, 0, 0, 7)
    g.stroke()
    g.setLineDash([])
  }
  for (const m of filling.value) show(m, true)
  for (const m of found.value) show(m, kept.value.includes(m))

  if (live) {
    g.lineCap = g.lineJoin = 'round'
    g.lineWidth = live.radius * 2
    g.strokeStyle = '#ffd44770'
    g.beginPath()
    live.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (live.points.length === 1) g.lineTo(live.points[0]![0] + 0.01, live.points[0]![1])
    g.stroke()
  }
  if (pointer.value && !hand.value) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.beginPath()
    g.arc(pointer.value.x, pointer.value.y, (live?.radius ?? radius()) * view.z, 0, 7)
    g.lineWidth = 3
    g.strokeStyle = '#000a'
    g.stroke()
    g.lineWidth = 1.5
    g.strokeStyle = '#ffffff'
    g.stroke()
  }
}

// ---------- pointing ----------

let live: { radius: number; points: Point[] } | null = null
let still = true // a click so far, not a stroke
let from = { x: 0, y: 0 }
const moving = ref(false) // the hand is switched on
const space = ref(false)
const panning = ref(false)
const hand = computed(() => moving.value || space.value || panning.value)
watch([view, room, size, tool, pointer, hand, found, kept, filling, steps, undone, opened], draw, { deep: 1 })
const radius = () => Math.max(size.value / 2 / view.z, 1.5)

const at = (e: PointerEvent) => {
  const q = spot(e)
  return { ...q, px: (q.x - view.x) / view.z, py: (q.y - view.y) / view.z }
}
function down(e: PointerEvent) {
  if (!opened.value || saving.value) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, { x: q.x, y: q.y })
  panning.value = fingers.size > 1 || e.button > 0 || hand.value
  live = panning.value ? null : { radius: radius(), points: [[q.px, q.py]] } // a second finger means zooming, not painting
  still = true
  from = { x: q.x, y: q.y }
  draw()
}
function move(e: PointerEvent) {
  const q = at(e)
  pointer.value = e.pointerType === 'touch' && !live ? null : { x: q.x, y: q.y }
  if (panning.value) drag(e.pointerId, q)
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: q.x, y: q.y })
  if (!live) return
  still &&= Math.hypot(q.x - from.x, q.y - from.y) < 5
  for (const ev of e.getCoalescedEvents?.() ?? [e]) {
    const r = at(ev), p = live.points.at(-1)!
    if (Math.hypot(r.px - p[0], r.py - p[1]) > Math.max(live.radius / 8, 1.5 / view.z)) live.points.push([r.px, r.py])
  }
  draw()
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) panning.value = false
  if (e.pointerType === 'touch') pointer.value = null
  const s = live
  live = null
  draw()
  if (!s || e.type === 'pointercancel') return
  if (still && toggle(...s.points[0]!)) return
  const m = markOf({ mode: 'erase', smart: false, ...s }, W, H)
  if (!m) return
  if (tool.value === 'all') return fill([m])
  if (tool.value === 'like') left.value = []
  areas.value = tool.value === 'like' ? [m] : [...areas.value, m]
}
const scroll = (e: WheelEvent) => { if (!live) wheel(e) }

function keys(e: KeyboardEvent) {
  if (saving.value || question.value) return
  const on = e.target as HTMLElement
  if (on.matches('input[type=text]')) return
  const k = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)() }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo() }
  else if (e.ctrlKey || e.metaKey || e.altKey) return
  // first the marks go, only then the picture closes
  else if (k === 'escape' && areas.value.length) { e.stopImmediatePropagation(); clear() }
  else if (k === 'enter' && kept.value.length && !on.matches('header button, .side button:not([role=radio])')) { e.preventDefault(); fillFound() }
  else if (k === '[') size.value = Math.max(6, Math.round(size.value * 0.8))
  else if (k === ']') size.value = Math.min(160, Math.round(size.value * 1.25))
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
const leave = () => { space.value = false }

// ---------- keeping ----------

const saving = ref(false)
const changed = computed(() => !!steps.value.length || !!filling.value.length)
const { id } = props.picture
watch(changed, (c) => (c ? unsaved.add(id) : unsaved.delete(id)))

/** Everything is made again from the changed picture. */
async function keep(): Promise<boolean> {
  await last
  const mine = steps.value
  if (!mine.length) return true
  steps.value = [] // the page may take this editor away before the answer is there
  unsaved.add(id)
  const patches = mine.flat().map(({ box, d, data }): Patch => ({ box, d, data }))
  const ok = await touch(id, patches)
  if (ok) unsaved.delete(id)
  else steps.value = mine
  return ok
}
async function done() {
  saving.value = true
  if (await keep()) emit('done')
  saving.value = false
}
async function original() {
  const yes = await ask({
    title: 'Put the original back?', text: 'All touch-ups of this picture go, also the ones from before. Settings and the cutout brush stay.',
    yes: 'Put it back', no: 'Keep them',
  })
  if (!yes) return
  saving.value = true
  await last
  const mine = steps.value
  steps.value = []
  if (!props.picture.touched || (await touch(id, null))) emit('done')
  else steps.value = mine
  saving.value = false
}

onMounted(async () => {
  addEventListener('keydown', keys, true)
  addEventListener('keyup', release)
  addEventListener('blur', leave)
  await attempt(async () => {
    const i = await load(image(props.picture, 'input'))
    const c = canvas(W, H)
    c.getContext('2d')!.drawImage(i, 0, 0)
    if (SMALL < 1) {
      small = canvas(Math.round(W * SMALL), Math.round(H * SMALL))
      const g = small.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.drawImage(i, 0, 0, W * SMALL, H * SMALL)
    }
    full = c
    opened.value = true
  })
  if (!full) note('The editor could not open. Try again.')
})
onBeforeUnmount(() => {
  removeEventListener('keydown', keys, true)
  removeEventListener('keyup', release)
  removeEventListener('blur', leave)
  cancelAnimationFrame(frame)
  clearTimeout(timer)
  round++
  if (!changed.value) return
  void keep().then((ok) => {
    if (ok) return
    unsaved.delete(id)
    note('The touch-ups could not be kept.')
  })
})

const tools: { id: Tool; icon: Component; name: string; about: string }[] = [
  { id: 'find', icon: FindIcon, name: 'Find marks', about: 'Paint roughly over text, a date or dots. Only the marks themselves are chosen.' },
  { id: 'like', icon: LikeIcon, name: 'Find more like this', about: 'Paint over one dot, best one that stands free. Others like it are chosen too.' },
  { id: 'all', icon: FillIcon, name: 'Fill all', about: 'Everything under the brush is filled at once. For a small object.' },
]
</script>

<template>
  <div
    ref="stage" class="stage mat paint" :class="{ hand, held: panning }"
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="pointer = null"
    @wheel.prevent="scroll" @contextmenu.prevent
  >
    <canvas ref="screen" />
    <span v-if="!opened" class="loading">Opening…</span>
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
    <div class="tools three" role="radiogroup" aria-label="Brush">
      <button v-for="t in tools" :key="t.id" type="button" role="radio" :aria-checked="tool === t.id" :disabled="saving" @click="tool = t.id; moving = false">
        <strong><component :is="t.icon" />{{ t.name }}</strong><span>{{ t.about }}</span>
      </button>
    </div>

    <div v-if="areas.length" class="found">
      <strong role="status">
        <template v-if="looking || !looked">Looking…</template>
        <template v-else>{{ found.length ? `${kept.length} ${kept.length === 1 ? 'mark' : 'marks'} chosen` : 'Nothing found here' }}</template>
      </strong>
      <p v-if="all > MOST" class="hint">There are {{ all }}. These are the {{ MOST }} closest; look again after filling them.</p>
      <p v-else-if="found.length" class="hint">Click a yellow one to leave it out{{ tool === 'find' ? ', or paint to add more' : '' }}.</p>
      <p v-else-if="looked && !looking" class="hint">Move the slider to "more", or use "Fill all".</p>
      <label class="slider">
        <span>Find less</span><output>Find more</output>
        <input v-model.number="more" type="range" min="0" max="100" :step="STEP" aria-label="How much to find" />
      </label>
      <div class="row">
        <button type="button" class="btn main grow" :disabled="!kept.length || looking" @click="fillFound">Fill in</button>
        <button type="button" class="btn grow" @click="clear">Clear</button>
      </div>
    </div>

    <label class="slider">
      <span>Brush size</span><output>{{ size }}</output>
      <input v-model.number="size" type="range" min="6" max="160" />
    </label>

    <div class="row">
      <button type="button" class="btn grow" :disabled="(!steps.length && !areas.length) || !!filling.length || saving" @click="undo"><UndoIcon />Undo</button>
      <button type="button" class="btn grow" :disabled="!undone.length || !!filling.length || saving" @click="redo"><RedoIcon />Redo</button>
      <button type="button" class="btn grow" :disabled="!steps.length || !!filling.length || saving" @click="undoAll"><RestoreIcon />Undo all</button>
    </div>

    <div class="foot">
      <button type="button" class="btn" :class="{ main: !areas.length }" :disabled="!changed || saving" @click="done"><DoneIcon />{{ saving ? 'Keeping them…' : 'Done' }}</button>
      <p class="hint" role="status">{{ filling.length ? 'Filling…' : changed ? 'The result is made again when you are done, or when you leave.' : 'For small spots. This changes the picture itself, before anything else is done to it.' }}</p>
      <button v-if="picture.touched" type="button" class="btn quiet" :disabled="saving" @click="original"><RestoreIcon />Put the original back</button>
    </div>
    <p class="hint keys">Two fingers to move, pinch to zoom, hold space to drag, [ and ] for the brush size, Enter to fill in, Ctrl+Z to undo.</p>
  </div>
</template>
