<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { api, image, stickerAt, type Picture, type Sheet, type SheetItem } from '../api'
import { AddIcon, BackIcon, CloseIcon, CopyIcon, DownloadIcon, NextIcon, PreviousIcon, RedoIcon, RemoveIcon, TurnRightIcon, UndoIcon } from '../icons'
import { PAPER, attempt, get, length, question, ready, removeSheet, seenSheet, svgToo, unit, unsaved } from '../store'
import NameField from './NameField.vue'
import Pic from './Pic.vue'
import UnitSwitch from './UnitSwitch.vue'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ close: [] }>()

const AREA = { letter: [7.44, 9.94], a4: [7.2, 10.62] } as const
const doc = ref<Sheet>()
const page = ref(1)
const pickedId = ref('')
const picked = computed(() => doc.value?.items.find((i) => i.id === pickedId.value))
const here = computed(() => doc.value?.items.filter((i) => i.page === page.value) ?? [])
const area = computed(() => AREA[doc.value?.paper ?? 'letter'])
const pictures = computed(() => new Map(ready.value.map((p) => [p.id, p])))
const busy = ref(false)

// ---------- keeping it: every change is saved by itself ----------

type Kept = Pick<Sheet, 'paper' | 'gap_mm' | 'corners' | 'pages' | 'items'>
const saving = ref<'' | 'waiting' | 'busy' | 'failed'>('')
const past = ref<string[]>([]), future = ref<string[]>([])
let timer = 0
let running: Promise<void> | null = null

watch(saving, (s) => (s ? unsaved.add(props.id) : unsaved.delete(props.id)))

const kept = (d: Sheet): Kept => ({ paper: d.paper, gap_mm: d.gap_mm, corners: d.corners, pages: d.pages, items: d.items })
const snapshot = () => JSON.stringify(kept(doc.value!))

/** Call before changing something, so that it can be undone. */
function remember(was = snapshot()) {
  if (past.value.at(-1) === was) return
  past.value = [...past.value.slice(-99), was]
  future.value = []
}
function changed(wait = 300) {
  saving.value = 'waiting'
  clearTimeout(timer)
  timer = window.setTimeout(save, wait)
}
async function save() {
  clearTimeout(timer)
  if (running) return running
  running = (async () => {
    while (saving.value === 'waiting') {
      saving.value = 'busy'
      const d = doc.value!
      const r = await attempt(() => api.changeSheet(props.id, { name: d.name, ...kept(d) }))
      if (!r) saving.value = 'failed'
      else if ((saving.value as string) === 'busy') {
        saving.value = ''
        if (!drag) take(r)
      }
      if (r) seenSheet(r)
    }
  })()
  await running
  running = null
}
/** The server knows the exact sizes and what touches what. */
function take(r: Sheet) {
  doc.value = r
  page.value = Math.min(page.value, r.pages)
}
function travel(from: string[], to: string[]) {
  const s = from.pop()
  if (!s || drag) return
  to.push(snapshot())
  Object.assign(doc.value!, JSON.parse(s))
  page.value = Math.min(page.value, doc.value!.pages)
  changed(0)
}
const undo = () => travel(past.value, future.value)
const redo = () => travel(future.value, past.value)

async function ask(job: () => Promise<Sheet>) {
  if (busy.value) return
  busy.value = true
  await save()
  const was = snapshot()
  const r = await attempt(job)
  if (r) {
    remember(was)
    take(r)
    seenSheet(r)
  }
  busy.value = false
  return r
}

// ---------- the page on screen ----------

const stage = useTemplateRef('stage'), paper = useTemplateRef('paper')
const room = ref({ w: 600, h: 600 })
const ppi = computed(() => Math.min((room.value.w * 0.92) / area.value[0], (room.value.h * 0.9) / area.value[1]))
const watcher = new ResizeObserver(([e]) => (room.value = { w: e!.contentRect.width, h: e!.contentRect.height }))

const place = (i: SheetItem) => ({
  left: `${i.x * ppi.value}px`, top: `${i.y * ppi.value}px`, width: `${i.w * ppi.value}px`, height: `${i.h * ppi.value}px`,
  transform: `translate(-50%, -50%) rotate(${i.angle}deg)`,
})
// while dragging the size, the old picture is stretched; the exact one comes after letting go
const drawnAt = new Map<string, number>()
function src(i: SheetItem) {
  if (!(drag?.kind === 'size' && drag.item.id === i.id)) drawnAt.set(i.id, i.size_in)
  return stickerAt({ id: i.picture, revision: pictures.value.get(i.picture)?.revision ?? 0 }, drawnAt.get(i.id) ?? i.size_in)
}

// stickers slot into each other, so what counts is whether the pointer is on the sticker, not on its box
const shapes = new Map<string, { w: number; h: number; on: Uint8ClampedArray }>()
function loaded(i: SheetItem, e: Event) {
  const im = e.target as HTMLImageElement, k = 90 / Math.max(im.naturalWidth, im.naturalHeight)
  const c = document.createElement('canvas')
  c.width = Math.max(Math.round(im.naturalWidth * k), 1)
  c.height = Math.max(Math.round(im.naturalHeight * k), 1)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(im, 0, 0, c.width, c.height)
  shapes.set(i.id, { w: c.width, h: c.height, on: g.getImageData(0, 0, c.width, c.height).data })
}
function under(x: number, y: number): SheetItem | undefined {
  return [...here.value].reverse().find((i) => {
    const t = (-i.angle * Math.PI) / 180, dx = x - i.x, dy = y - i.y
    const u = (dx * Math.cos(t) - dy * Math.sin(t)) / i.w + 0.5, v = (dx * Math.sin(t) + dy * Math.cos(t)) / i.h + 0.5
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false
    const s = shapes.get(i.id)
    return !s || s.on[(Math.floor(v * s.h) * s.w + Math.floor(u * s.w)) * 4 + 3]! > 60
  })
}

// ---------- moving, sizing, turning ----------

let drag: { kind: 'move' | 'size' | 'turn'; item: SheetItem; from: { x: number; y: number }; was: SheetItem; undo: string; moved: boolean } | null = null
const dragging = ref(''), hovering = ref(false)

function at(e: PointerEvent) {
  const r = paper.value!.getBoundingClientRect()
  return { x: (e.clientX - r.left) / ppi.value, y: (e.clientY - r.top) / ppi.value }
}
function begin(kind: 'move' | 'size' | 'turn', item: SheetItem, e: PointerEvent) {
  stage.value!.setPointerCapture(e.pointerId)
  drag = { kind, item, from: at(e), was: { ...item }, undo: snapshot(), moved: false }
  dragging.value = item.id
}
function down(e: PointerEvent) {
  if (e.button || !doc.value || busy.value || drag) return
  ;(document.activeElement as HTMLElement | null)?.blur()
  const q = at(e), item = under(q.x, q.y)
  pickedId.value = item?.id ?? ''
  if (item) begin('move', item, e)
}
const tidy = (a: number) => Math.round((((a % 360) + 360) % 360) * 10) / 10 % 360
function move(e: PointerEvent) {
  const q = at(e)
  if (!drag) {
    hovering.value = !!under(q.x, q.y)
    return
  }
  const { item, was, from, kind } = drag
  if (!drag.moved && Math.hypot(q.x - from.x, q.y - from.y) * ppi.value < 3) return
  drag.moved = true
  if (kind === 'move') {
    item.x = Math.min(Math.max(was.x + q.x - from.x, 0), area.value[0])
    item.y = Math.min(Math.max(was.y + q.y - from.y, 0), area.value[1])
  } else if (kind === 'size') {
    const k = Math.hypot(q.x - was.x, q.y - was.y) / Math.max(Math.hypot(from.x - was.x, from.y - was.y), 0.01)
    resize(item, was, Math.round(was.size_in * k * 100) / 100)
  } else {
    let a = was.angle + ((Math.atan2(q.y - was.y, q.x - was.x) - Math.atan2(from.y - was.y, from.x - was.x)) * 180) / Math.PI
    const step = e.shiftKey ? 15 : 90, near = Math.round(a / step) * step
    if (e.shiftKey || Math.abs(a - near) < 4) a = near
    item.angle = tidy(a)
  }
}
function up() {
  if (!drag) return
  const d = drag
  drag = null
  dragging.value = ''
  if (!d.moved) return
  Object.assign(d.item, { x: +d.item.x.toFixed(4), y: +d.item.y.toFixed(4), touches: false, outside: false, corner: false })
  remember(d.undo)
  changed(0)
}
function resize(i: SheetItem, was: SheetItem, size: number) {
  i.size_in = Math.min(Math.max(size, 0.75), 12)
  i.w = (was.w * i.size_in) / was.size_in
  i.h = (was.h * i.size_in) / was.size_in
}

function edit(job: (i: SheetItem) => void) {
  if (!picked.value || busy.value) return
  remember()
  job(picked.value)
  changed()
}
const typedSize = (text: string) => {
  const v = parseFloat(text.replace(',', '.')) / factor.value
  if (v >= 0.75 && v <= 12) edit((i) => resize(i, { ...i }, +v.toFixed(3)))
}
const turn = () => edit((i) => (i.angle = tidy(i.angle + 90)))
function toPage(n: number) {
  edit((i) => (i.page = n))
  page.value = n
}
function drop() {
  if (!picked.value) return
  remember()
  doc.value!.items = doc.value!.items.filter((i) => i.id !== pickedId.value)
  pickedId.value = ''
  changed()
}
async function more(ids: string[], size?: number) {
  const had = new Set(doc.value!.items.map((i) => i.id))
  const r = await ask(() => api.addToSheet(props.id, ids, size ?? usual.value))
  const fresh = r?.items.filter((i) => !had.has(i.id)) ?? []
  if (fresh.length) page.value = fresh[0]!.page
  pickedId.value = fresh.length === 1 ? fresh[0]!.id : ''
}
const again = () => picked.value && more([picked.value.picture], picked.value.size_in)

// ---------- the whole sheet ----------

const factor = computed(() => (unit.value === 'in' ? 1 : 2.54))
const all = ref(3)
const usual = computed(() => doc.value?.items.at(-1)?.size_in ?? all.value)
const inUnit = (v: number) => String(+(v * factor.value).toFixed(2))
function typedAll(text: string) {
  const v = parseFloat(text.replace(',', '.')) / factor.value
  if (v >= 0.75 && v <= 12) all.value = +v.toFixed(3)
}
async function arrange(mode: 'keep' | 'size' | 'fit') {
  pickedId.value = ''
  const r = await ask(() => api.arrange(props.id, mode, all.value))
  if (r && mode === 'fit') all.value = r.items[0]!.size_in
}
function option(change: Partial<Kept>) {
  remember()
  Object.assign(doc.value!, change)
  changed()
}
function rename(name: string) {
  doc.value!.name = name
  changed(0)
}
const count = (p: Picture) => doc.value!.items.filter((i) => i.picture === p.id).length
const size = computed(() => doc.value?.page_sizes[page.value - 1])
const elsewhere = (test: (i: SheetItem) => boolean) => {
  const pages = [...new Set(doc.value!.items.filter(test).map((i) => i.page))].sort((a, b) => a - b)
  return doc.value!.pages > 1 && pages.length ? ` (page ${pages.join(', ')})` : ''
}
const problems = computed(() => {
  const list: string[] = [], items = doc.value?.items ?? []
  if (items.some((i) => i.touches)) list.push(`Stickers touch and would be cut as one piece${elsewhere((i) => i.touches)}. Move them apart.`)
  if (items.some((i) => i.outside)) list.push(`A sticker is partly off the page${elsewhere((i) => i.outside)}.`)
  if (items.some((i) => i.corner)) list.push(`A sticker is in a corner that the sensor marks need${elsewhere((i) => i.corner)}.`)
  return list
})
function dropPage() {
  remember()
  const d = doc.value!
  d.items.forEach((i) => { if (i.page > page.value) i.page-- })
  d.pages--
  page.value = Math.min(page.value, d.pages)
  changed(0)
}
function addPage() {
  option({ pages: doc.value!.pages + 1 })
  page.value = doc.value!.pages
}
watch(page, () => { if (picked.value && picked.value.page !== page.value) pickedId.value = '' })

async function download() {
  if (saving.value) await save() // what is on screen is what comes out
  if (!saving.value) get((w) => api.downloadSheet(props.id, svgToo.value, w))
}
async function away() {
  if (await removeSheet(doc.value!)) {
    saving.value = ''
    clearTimeout(timer)
    emit('close')
  }
}

function keys(e: KeyboardEvent) {
  if (question.value || (e.target as HTMLElement).matches('input[type=text]')) return
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
  const step = e.shiftKey ? 0.2 : 0.02
  const nudge = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k]
  if (ctrl && k === 'z') (e.shiftKey ? redo : undo)()
  else if (ctrl && k === 'y') redo()
  else if (ctrl && k === 'd') again()
  else if (k === 'escape') { if (pickedId.value) pickedId.value = ''; else emit('close') }
  else if ((k === 'delete' || k === 'backspace') && picked.value) drop()
  else if (nudge && picked.value && !(e.target as HTMLElement).matches('input')) edit((i) => { i.x += nudge[0]!; i.y += nudge[1]! })
  else return
  e.preventDefault()
}
const leaving = () => {
  if (document.hidden && saving.value === 'waiting') save()
}

onMounted(async () => {
  document.body.classList.add('locked')
  addEventListener('keydown', keys)
  document.addEventListener('visibilitychange', leaving)
  watcher.observe(stage.value!)
  const s = await attempt(() => api.sheet(props.id))
  if (!s) return emit('close')
  take(s)
  all.value = s.items[0]?.size_in ?? 3
})
onBeforeUnmount(() => {
  document.body.classList.remove('locked')
  removeEventListener('keydown', keys)
  document.removeEventListener('visibilitychange', leaving)
  watcher.disconnect()
  save().finally(() => unsaved.delete(props.id))
})
</script>

<template>
  <section class="detail sheet" role="dialog" aria-modal="true" aria-label="Sticker sheet">
    <header>
      <button type="button" class="btn" aria-label="All stickers" @click="$emit('close')"><BackIcon /><span class="long">All stickers</span></button>
      <NameField v-if="doc" class="title" :name="doc.name" :save="rename" aria-label="Name of the sheet" />
      <span class="hint long" role="status">
        <template v-if="saving === 'failed'">Not saved. <button type="button" class="link" @click="changed(0)">Save again</button></template>
        <template v-else>{{ saving ? 'Saving…' : 'Saved' }}</template>
      </span>
      <span class="grow" />
      <button type="button" class="btn" aria-label="Undo" :disabled="!past.length" @click="undo"><UndoIcon /><span class="long">Undo</span></button>
      <button type="button" class="btn" aria-label="Redo" :disabled="!future.length" @click="redo"><RedoIcon /><span class="long">Redo</span></button>
      <button v-if="doc?.items.length" type="button" class="btn main" @click="download"><DownloadIcon />Download</button>
    </header>

    <div
      ref="stage" class="stage mat"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    >
      <div
        v-if="doc" ref="paper" class="paper" :class="{ busy, moving: dragging, 'over-one': hovering }"
        :style="{ width: `${area[0] * ppi}px`, height: `${area[1] * ppi}px` }"
      >
        <template v-if="doc.corners"><i v-for="n in 4" :key="n" class="corner" :class="`c${n}`" :style="{ width: `${0.7 * ppi}px` }" /></template>
        <Pic
          v-for="i in here" :key="i.id" class="sticker" :class="{ lifted: dragging === i.id }" :src="src(i)" :style="place(i)"
          :alt="pictures.get(i.picture)?.name" draggable="false" @load="loaded(i, $event)"
        />
        <template v-for="i in here" :key="i.id">
          <div v-if="i.id === pickedId || i.touches || i.outside || i.corner" class="frame" :class="{ bad: i.touches || i.outside || i.corner, picked: i.id === pickedId }" :style="place(i)">
            <template v-if="i.id === pickedId">
              <i class="handle turn" title="Turn (hold Shift for steps)" @pointerdown.stop.prevent="begin('turn', i, $event)" />
              <i class="handle size" title="Size" @pointerdown.stop.prevent="begin('size', i, $event)" />
            </template>
          </div>
        </template>
      </div>
      <p v-if="busy" class="arranging" role="status">Arranging…</p>
      <p v-else-if="doc && !here.length" class="arranging">This page is empty.</p>
      <div v-if="doc" class="pages" @pointerdown.stop>
        <template v-if="doc.pages > 1">
          <button type="button" aria-label="Previous page" :disabled="page === 1" @click="page--"><PreviousIcon /></button>
          <span>Page {{ page }} of {{ doc.pages }}</span>
          <button type="button" aria-label="Next page" :disabled="page === doc.pages" @click="page++"><NextIcon /></button>
          <button v-if="!here.length" type="button" @click="dropPage">Remove page</button>
        </template>
        <button type="button" @click="addPage"><AddIcon />Add page</button>
      </div>
    </div>

    <div v-if="doc" class="side">
      <p v-for="w in problems" :key="w" class="tag warn wrap">{{ w }}</p>

      <div v-if="picked" class="picked-one">
        <strong>{{ pictures.get(picked.picture)?.name }}</strong>
        <div class="row">
          <label class="grow">Longest side <input type="text" inputmode="decimal" :value="inUnit(picked.size_in)" @change="typedSize(($event.target as HTMLInputElement).value)" @keydown.enter="($event.target as HTMLElement).blur()" /></label>
          <UnitSwitch />
        </div>
        <div class="buttons">
          <button type="button" class="btn" @click="turn"><TurnRightIcon />Turn 90°</button>
          <button type="button" class="btn" :disabled="busy" @click="again"><CopyIcon />Duplicate</button>
          <button v-if="doc.pages > 1" type="button" class="btn" @click="toPage((page % doc.pages) + 1)"><NextIcon />To page {{ (page % doc.pages) + 1 }}</button>
          <button type="button" class="btn" @click="drop"><CloseIcon />Take off</button>
        </div>
      </div>
      <div v-else class="result">
        <strong v-if="size?.width_in">{{ length(size.width_in) }} × {{ length(size.height_in) }} {{ unit }}</strong>
        <span class="hint"><template v-if="size?.width_in">Type this size in Design Space. </template>Drag a sticker to move it. Click it to size or turn it.</span>
      </div>

      <div class="settings">
        <fieldset>
          <legend>Arrange for me</legend>
          <label class="slider">
            <span>Space between</span><output>{{ doc.gap_mm }} mm</output>
            <input type="range" min="0" max="15" step="0.5" :value="doc.gap_mm" @change="option({ gap_mm: +($event.target as HTMLInputElement).value })" />
          </label>
          <div class="row">
            <span class="grow">Paper</span>
            <div class="seg small">
              <button v-for="(label, key) in PAPER" :key="key" type="button" :aria-pressed="doc.paper === key" @click="option({ paper: key })">{{ label }}</button>
            </div>
          </div>
          <label class="switch"><input type="checkbox" :checked="doc.corners" @change="option({ corners: ($event.target as HTMLInputElement).checked })" /><span>Keep corners free for the sensor marks</span></label>
          <div class="row">
            <label class="grow">All stickers <input type="text" inputmode="decimal" :value="inUnit(all)" @change="typedAll(($event.target as HTMLInputElement).value)" /></label>
            <UnitSwitch v-if="!picked" /><span v-else>{{ unit }}</span>
            <button type="button" class="btn" :disabled="busy || !doc.items.length" @click="arrange('size')">Apply</button>
          </div>
          <div class="buttons">
            <button type="button" class="btn" :disabled="busy || !doc.items.length" @click="arrange('fit')">Fill one page</button>
            <button type="button" class="btn" :disabled="busy || !doc.items.length" @click="arrange('keep')">Keep sizes</button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Add stickers</legend>
          <ul class="copies">
            <li v-for="p in ready" :key="p.id">
              <Pic :src="image(p, 'preview')" alt="" lazy />
              <span class="grow">{{ p.name }}</span>
              <span class="hint">{{ count(p) || '' }}</span>
              <button type="button" class="btn" :disabled="busy" :aria-label="`Add ${p.name}`" @click="more([p.id])"><AddIcon /></button>
            </li>
          </ul>
        </fieldset>
      </div>
      <div class="foot">
        <label class="switch"><input v-model="svgToo" type="checkbox" /><span>Download the cut line (SVG) too</span></label>
        <button type="button" class="btn quiet" @click="away"><RemoveIcon />Delete this sheet</button>
      </div>
    </div>
  </section>
</template>
