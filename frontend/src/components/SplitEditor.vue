<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { api, image, type Box, type Sections, type Sticker } from '../api'
import { AddIcon, ApartIcon, AroundIcon, CloseIcon, JoinIcon, LessIcon, SplitIcon } from '../icons'
import { canvas, load } from '../paint'
import { attempt, split } from '../store'
import { useView } from '../view'

const props = defineProps<{ picture: Sticker }>()
const emit = defineEmits<{ done: []; fix: [] }>()
const W = props.picture.editor_width!, H = props.picture.editor_height!

/** What becomes one sticker: a part, or several that were joined. */
interface Group { parts: number[]; on: boolean }
const found = shallowRef<Sections>()
const groups = ref<Group[]>([])
const lines = ref<[number, number][][]>([])
const looking = ref(false)
const busy = ref(false)

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen')
const { room, view, near, fit, zoom, halt, at: spot, wheel, fingers, drag } = useView(stage, () => [W, H], { most: () => 8, slack: 0.35 })
const source = shallowRef<HTMLImageElement>()

const on = computed(() => groups.value.filter((g) => g.on))
const joined = computed(() => groups.value.some((g) => g.parts.length > 1))
const COLOURS = ['#ffd447', '#5cc8ff', '#ff8f7a', '#8ee07a', '#d59bff', '#ffb04d']
const colour = (n: number) => COLOURS[n % COLOURS.length]!

// ---------- finding ----------

let round = 0
async function look() {
  const mine = ++round
  looking.value = true
  const s = await attempt(() => api.sections(props.picture.id, lines.value))
  if (mine !== round) return
  looking.value = false
  if (!s) return
  // what did not change stays ticked and joined as it was
  const key = (b: Box) => b.join()
  const now = new Map(s.parts.map((p, i) => [key(p.box), i + 1]))
  const old = found.value
  const kept: Group[] = []
  for (const g of old ? groups.value : []) {
    const parts = g.parts.map((n) => now.get(key(old!.parts[n - 1]!.box)))
    if (parts.every((n) => n !== undefined)) kept.push({ parts: parts as number[], on: g.on })
  }
  const taken = new Set(kept.flatMap((g) => g.parts))
  const fresh = s.parts.flatMap((p, i) => (taken.has(i + 1) ? [] : [{ parts: [i + 1], on: p.on }]))
  found.value = s
  groups.value = [...kept, ...fresh].sort((a, b) => a.parts[0]! - b.parts[0]!)
}
watch(() => props.picture.revision, look) // brush work may still have been on its way

function join() {
  const parts = on.value.flatMap((g) => g.parts).sort((a, b) => a - b)
  groups.value = [...groups.value.filter((g) => !g.on), { parts, on: true }].sort((a, b) => a.parts[0]! - b.parts[0]!)
}
function apart() {
  groups.value = groups.value.flatMap((g) => g.parts.map((n) => ({ parts: [n], on: g.on }))).sort((a, b) => a.parts[0]! - b.parts[0]!)
}
async function go() {
  busy.value = true
  const ok = await split(props.picture, found.value!.revision, lines.value, on.value.map((g) => g.parts))
  busy.value = false
  if (ok) emit('done')
  else void look()
}

// ---------- drawing ----------

/** A colour and an edge for each ticked part; everything else is dimmed. */
const tint = computed(() => {
  const s = found.value
  if (!s) return null
  const { w, h, d } = s.map
  const of = new Int16Array(s.parts.length + 1).fill(-1)
  groups.value.forEach((g, n) => { if (g.on) for (const p of g.parts) of[p] = n })
  const rgb = groups.value.map((_, n) => [1, 3, 5].map((i) => parseInt(colour(n).slice(i, i + 2), 16)))
  const c = canvas(w, h), g = c.getContext('2d')!, out = g.createImageData(w, h)
  const E = 5
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const n = of[d[i]!]!
      if (n < 0) {
        out.data.set([11, 38, 35, 175], i * 4)
        continue
      }
      const edge = x < E || y < E || x >= w - E || y >= h - E || of[d[i - E]!] !== n || of[d[i + E]!] !== n || of[d[i - E * w]!] !== n || of[d[i + E * w]!] !== n
      out.data.set(rgb[n]!, i * 4)
      out.data[i * 4 + 3] = edge ? 255 : 26
    }
  g.putImageData(out, 0, 0)
  return c
})

/** The numbers sit in the middle of the largest part of each group. */
const badges = computed(() => groups.value.map((g, n) => {
  const [x0, y0, x1, y1] = g.parts.map((p) => found.value!.parts[p - 1]!).reduce((a, b) => (b.area > a.area ? b : a)).box
  return { g, n, style: { left: `${view.x + ((x0 + x1) / 2) * view.z}px`, top: `${view.y + ((y0 + y1) / 2) * view.z}px`, '--c': colour(n) } }
}))

let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }
function paint() {
  frame = 0
  const c = screen.value
  if (!c || !source.value) return
  const g = c.getContext('2d')!, dpr = devicePixelRatio
  const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)]
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, w, h)
  g.setTransform(view.z * dpr, 0, 0, view.z * dpr, view.x * dpr, view.y * dpr)
  g.imageSmoothingQuality = 'high'
  g.drawImage(source.value, 0, 0, W, H)
  if (tint.value) g.drawImage(tint.value, 0, 0, W, H)
  g.lineWidth = 2 / view.z
  g.strokeStyle = '#ffffff'
  for (const l of live ? [...lines.value, live] : lines.value) {
    g.setLineDash(l === live ? [] : [8 / view.z, 6 / view.z])
    g.beginPath()
    l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.stroke()
  }
  g.setLineDash([])
}
watch([view, room, tint, source, lines], draw)

// ---------- pointing ----------

const drawing = ref(false)
const missed = ref(false) // the last line had nothing in it
watch(drawing, () => (missed.value = false))
const held = ref(false)
let live: [number, number][] | null = null
let tap: { x: number; y: number } | null = null

function at(e: PointerEvent) {
  const q = spot(e)
  return { ...q, px: Math.round(((q.x - view.x) / view.z) * 10) / 10, py: Math.round(((q.y - view.y) / view.z) * 10) / 10 }
}
function down(e: PointerEvent) {
  if (!source.value || busy.value) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  const q = at(e)
  fingers.set(e.pointerId, { x: q.x, y: q.y })
  tap = null
  if (fingers.size > 1 || e.button > 0 || !drawing.value) {
    live = null // a second finger means zooming
    held.value = true
    if (fingers.size === 1 && !e.button) tap = { x: q.x, y: q.y }
  } else {
    live = [[q.px, q.py]]
    missed.value = false
  }
  draw()
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId)) return
  const q = at(e)
  if (tap && Math.hypot(q.x - tap.x, q.y - tap.y) < 6) return
  tap = null
  if (held.value) drag(e.pointerId, q)
  fingers.set(e.pointerId, { x: q.x, y: q.y })
  if (!live) return
  const last = live.at(-1)!
  if (Math.hypot(q.px - last[0], q.py - last[1]) * view.z > 2) live.push([q.px, q.py])
  draw()
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (!fingers.size) held.value = false
  const line = live, q = at(e)
  live = null
  if (e.type !== 'pointercancel') {
    if (line && line.length > 2) enclose(line)
    else if (tap) toggle(q.px, q.py)
  }
  tap = null
  draw()
}
const scroll = (e: WheelEvent) => { if (!live) wheel(e) }

function toggle(x: number, y: number) {
  const s = found.value
  if (!s || x < 0 || y < 0 || x >= W || y >= H) return
  const n = s.map.d[Math.floor((y / H) * s.map.h) * s.map.w + Math.floor((x / W) * s.map.w)]!
  const g = groups.value.find((g) => g.parts.includes(n))
  if (g) g.on = !g.on
}
function enclose(line: [number, number][]) {
  const s = found.value
  if (!s) return
  const c = canvas(s.map.w, s.map.h), g = c.getContext('2d', { willReadFrequently: true })!
  g.beginPath()
  line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.fill('evenodd')
  const inside = g.getImageData(0, 0, c.width, c.height).data
  if (!s.map.d.some((v, i) => v && inside[i * 4 + 3]! > 127)) return void (missed.value = true)
  lines.value = [...lines.value, line]
  drawing.value = false
  void look()
}
function noLines() {
  lines.value = []
  void look()
}

onMounted(async () => {
  void look()
  source.value = await attempt(() => load(image(props.picture, 'source')))
})
onBeforeUnmount(() => { round++; cancelAnimationFrame(frame) })
</script>

<template>
  <div
    ref="stage" class="stage mat splitting" :class="{ area: drawing, held, near }"
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @wheel.prevent="scroll" @contextmenu.prevent
  >
    <canvas ref="screen" />
    <span v-if="!source || !found" class="loading">Looking for parts…</span>
    <button
      v-for="b in source ? badges : []" :key="b.g.parts.join()" type="button" class="badge" role="checkbox" :aria-checked="b.g.on" :aria-label="`Part ${b.n + 1}`"
      :style="b.style" @pointerdown.stop @click="b.g.on = !b.g.on"
    >{{ b.n + 1 }}</button>
    <div class="zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)"><LessIcon /></button>
      <output>{{ Math.round(view.z * 100) }}%</output>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)"><AddIcon /></button>
      <button type="button" @click="fit">Fit</button>
    </div>
  </div>

  <div class="side">
    <div v-if="found" class="result" role="status">
      <template v-if="groups.length > 1">
        <strong>{{ on.length }} of {{ groups.length }} parts</strong>
        <span class="hint">Click a part to tick it or leave it out. Each ticked one becomes a sticker of its own.</span>
      </template>
      <template v-else>
        <strong>{{ groups.length ? 'One part' : 'No parts' }}</strong>
        <span class="hint">{{ groups.length ? 'Only one part was found. Draw around what you want on its own.' : 'Nothing is left of the cutout.' }}</span>
      </template>
    </div>
    <button type="button" class="btn main" :disabled="!on.length || looking || busy" @click="go">
      <SplitIcon />{{ busy ? 'Splitting…' : on.length === 1 ? 'Make 1 sticker' : `Split into ${on.length} stickers` }}
    </button>
    <p class="hint">This picture stays as it is. The new ones are made once more from the start, each on its own, for a finer edge.</p>

    <div class="foot">
      <button type="button" class="btn" :aria-pressed="drawing" :disabled="!groups.length || looking || busy" @click="drawing = !drawing"><CloseIcon v-if="drawing" /><AroundIcon v-else />{{ drawing ? 'Stop drawing' : 'Draw around one' }}</button>
      <p v-if="missed" class="hint bad" role="alert">Nothing was cut out there. Try again, or <button type="button" class="link" @click="$emit('fix')">bring it back first</button>.</p>
      <p v-else class="hint">{{ drawing ? 'Draw a line around it now. What is inside becomes a part of its own.' : 'For things that touch each other.' }}</p>
      <button v-if="lines.length" type="button" class="btn quiet" :disabled="looking || busy" @click="noLines">Remove the {{ lines.length === 1 ? 'line' : 'lines' }}</button>
      <button type="button" class="btn" :disabled="on.length < 2 || looking || busy" @click="join"><JoinIcon />Join ticked parts</button>
      <p class="hint">For one sticker of several parts.</p>
      <button v-if="joined" type="button" class="btn quiet" :disabled="looking || busy" @click="apart"><ApartIcon />Take joined parts apart</button>
    </div>
    <p class="hint">Is something not there at all? <button type="button" class="link" @click="$emit('fix')">Bring it back first</button></p>
  </div>
</template>
