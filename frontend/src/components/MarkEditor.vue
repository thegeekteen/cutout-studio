<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import { api, clean, type DrawnItem, type Extra, type Font, type Photo, type TextItem } from '../api'
import { around, draw as drawExtras, hide, isText, measure, placed } from '../core/extras'
import { css, fonts } from '../core/fonts'
import { WHOLE } from '../core/frame'
import type { Pixels } from '../core/pixels'
import { AddIcon, AddTextIcon, ArrowIcon, BoxIcon, CopyIcon, DoneIcon, HideIcon, LessIcon, LineIcon, MarkerIcon, OvalIcon, PenIcon, RedoIcon, RemoveIcon, SelectIcon, UndoIcon } from '../icons'
import { canvas, pixelsOf } from '../paint'
import { attempt, note, setExtras, unsaved } from '../store'
import { useView } from '../view'
import ColourPick from './ColourPick.vue'

/** Text and drawings on a photo. Every one of them can be changed later. Saved as you go. */
const props = defineProps<{ picture: Photo }>()
defineEmits<{ done: [] }>()
const { id, input } = props.picture
const frame = props.picture.frame ?? WHOLE

type Shape = DrawnItem['kind']
type Tool = 'pick' | Shape
type Point = [number, number]
const TOOLS: [Tool, string, Component][] = [
  ['pick', 'Select', SelectIcon], ['pen', 'Pen', PenIcon], ['marker', 'Marker', MarkerIcon], ['arrow', 'Arrow', ArrowIcon],
  ['line', 'Line', LineIcon], ['box', 'Box', BoxIcon], ['oval', 'Oval', OvalIcon], ['hide', 'Hide', HideIcon],
]
const FONTS: [Font, string][] = [['plain', 'Plain'], ['script', 'Script'], ['poster', 'Poster'], ['serif', 'Serif']]
const STYLES: [TextItem['style'], string][] = [['plain', 'Plain'], ['outline', 'Outline'], ['box', 'Box']]
const EMOJI = ['❤️', '⭐', '😄', '😎', '🎉', '👑', '✨', '🔥', '🌸', '👍']

const tool = ref<Tool>('pick')
const color = ref('#ff4d5e')
const width = ref(12) // of 1000 parts of the long side
const font = ref<Font>('plain')
const style = ref<TextItem['style']>('outline')

const items = shallowRef<Extra[]>([])
const chosen = ref(-1)
const one = computed(() => items.value[chosen.value])
const words = computed(() => (one.value && isText(one.value) ? one.value : null))

// ---------- the photo ----------

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen'), field = useTemplateRef('field')
const base = shallowRef<Pixels>()
const size = ref<Point>([...props.picture.output])
const { room, view, fit, zoom, halt, at: spot, wheel, fingers, drag } = useView(stage, () => size.value, { most: (whole) => Math.max(4, whole * 8), slack: 0.2 })
const place = computed(() => placed(frame, input, size.value[0])) // from the photo as it came to `base`
const long = computed(() => Math.max(...size.value) / place.value.k) // of what is kept, in pixels of the photo as it came

let photo: HTMLCanvasElement | null = null // with its hidden parts
let hidden = ''
function under() {
  const p = base.value!
  const now = JSON.stringify(items.value.filter((e) => e.kind === 'hide'))
  if (photo && now === hidden) return photo
  hidden = now
  photo ??= canvas(p.width, p.height)
  const out = hide({ ...p, data: new Uint8ClampedArray(p.data) }, items.value, place.value)
  photo.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
  return photo
}

let frameId = 0
const draw = () => { frameId ||= requestAnimationFrame(paint) }
function paint() {
  frameId = 0
  const c = screen.value
  if (!c || !base.value || !room.w) return
  const dpr = devicePixelRatio
  const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)]
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h })
  const g = c.getContext('2d')!
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, w, h)
  g.setTransform(view.z * dpr, 0, 0, view.z * dpr, view.x * dpr, view.y * dpr)
  g.imageSmoothingQuality = 'high'
  g.drawImage(under(), 0, 0)
  g.save()
  g.beginPath()
  g.rect(0, 0, ...size.value)
  g.clip()
  drawExtras(g, items.value, place.value)
  g.restore()
  if (!one.value) return
  // what is selected, with its handles
  const s = bounds(one.value)
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.save()
  g.translate(s.x, s.y)
  g.rotate(s.angle)
  g.strokeStyle = '#ffd447'
  g.lineWidth = 2
  if (one.value.kind !== 'line' && one.value.kind !== 'arrow') g.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h)
  g.restore()
  for (const q of handles(one.value)) {
    g.beginPath()
    g.arc(q.x, q.y, 9, 0, 7)
    g.fillStyle = '#ffd447'
    g.strokeStyle = '#14231f'
    g.fill()
    g.stroke()
    if (q.what !== 'turn') continue
    g.beginPath()
    g.arc(q.x, q.y, 4, 0.6, 5.4)
    g.stroke()
  }
}
watch([items, chosen, view, room, base], draw, { deep: true })

// ---------- what is where, on the stage ----------

const toStage = ([x, y]: readonly [number, number]): Point => [x * view.z + view.x, y * view.z + view.y]
const toPhoto = (q: { x: number; y: number }) => place.value.from([(q.x - view.x) / view.z, (q.y - view.y) / view.z])
const pen = canvas(1, 1).getContext('2d')!

function bounds(e: Extra) {
  const k = place.value.k * view.z
  if (isText(e)) {
    const [x, y] = toStage(place.value.to(e.at))
    const [w, h] = measure(pen, e)
    return { x, y, w: w * e.size * k, h: h * e.size * k, angle: (e.angle * Math.PI) / 180 }
  }
  const [x0, y0, x1, y1] = around(e.points.map((p) => toStage(place.value.to(p))), e.kind === 'hide' ? 0 : (e.width * k) / 2 + 3)
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, angle: 0 }
}
type Handle = { x: number; y: number; what: 'size' | 'turn' | number }
function handles(e: Extra): Handle[] {
  if (isText(e)) {
    const s = bounds(e)
    const [c, n] = [Math.cos(s.angle), Math.sin(s.angle)]
    const spin = (x: number, y: number) => ({ x: s.x + x * c - y * n, y: s.y + x * n + y * c })
    return [{ ...spin(s.w / 2, s.h / 2), what: 'size' }, { ...spin(0, -s.h / 2 - 26), what: 'turn' }]
  }
  if (e.kind === 'pen' || e.kind === 'marker') return []
  return [0, 1].map((i) => { const [x, y] = toStage(place.value.to(e.points[i]!)); return { x, y, what: i } })
}
function near([px, py]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const [dx, dy] = [bx - ax, by - ay]
  const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1)
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}
function hit(q: { x: number; y: number }): number {
  for (let i = items.value.length - 1; i >= 0; i--) {
    const e = items.value[i]!
    if (e.kind === 'pen' || e.kind === 'marker' || e.kind === 'line' || e.kind === 'arrow') {
      const pts = e.points.map((p) => toStage(place.value.to(p)))
      const room = (e.width * place.value.k * view.z) / 2 + 10
      if (pts.some((p, n) => near([q.x, q.y], p, pts[n + 1] ?? p) < room)) return i
      continue
    }
    const s = bounds(e)
    const [dx, dy, c, n] = [q.x - s.x, q.y - s.y, Math.cos(s.angle), Math.sin(s.angle)]
    if (Math.abs(dx * c + dy * n) < s.w / 2 + 6 && Math.abs(dy * c - dx * n) < s.h / 2 + 6) return i
  }
  return -1
}

// ---------- changing, and back again ----------

const past = shallowRef<Extra[][]>([])
const future = shallowRef<Extra[][]>([])
let lastTag = ''
/** Changes with the same tag right after each other count as one step. */
function set(next: Extra[], tag = '') {
  if (!tag || tag !== lastTag) past.value = [...past.value.slice(-200), items.value]
  lastTag = tag
  future.value = []
  items.value = next
  save()
}
const swap = (i: number, e: Extra, tag = '') => set(items.value.map((o, n) => (n === i ? e : o)), tag)
function back(from: typeof past, to: typeof past) {
  const was = from.value.at(-1)
  if (!was) return
  from.value = from.value.slice(0, -1)
  to.value = [...to.value, items.value]
  items.value = was
  chosen.value = -1
  lastTag = ''
  save()
}
const undo = () => back(past, future)
const redo = () => back(future, past)

function addText(text: string, own: Partial<TextItem> = {}) {
  const middle = toPhoto({ x: room.w / 2, y: room.h / 2 })
  const [x, y] = place.value.to(middle)
  let there = x > 0 && y > 0 && x < size.value[0] && y < size.value[1] ? middle : place.value.from([size.value[0] / 2, size.value[1] / 2])
  // not right on top of another one
  const step = long.value * 0.05
  while (items.value.some((e) => isText(e) && Math.hypot(e.at[0] - there[0], e.at[1] - there[1]) < step / 2)) there = [there[0] + step, there[1] + step]
  set([...items.value, { kind: 'text', text, at: there, size: long.value * 0.09, angle: 0, color: style.value === 'outline' ? '#ffffff' : color.value, font: font.value, style: style.value, ...own }])
  tool.value = 'pick'
  chosen.value = items.value.length - 1
}
function write() {
  addText('Your text')
  void nextTick(() => field.value?.select()) // before the next key
}
function remove() {
  if (!one.value) return
  const i = chosen.value
  chosen.value = -1
  set(items.value.filter((_, n) => n !== i))
}
function again() {
  const e = one.value
  if (!e) return
  const by = long.value * 0.04
  const move = ([x, y]: Point): Point => [x + by, y + by]
  set([...items.value, isText(e) ? { ...e, at: move(e.at) } : { ...e, points: e.points.map(move) }])
  chosen.value = items.value.length - 1
}
function choose(t: Tool) {
  tool.value = t
  if (t !== 'pick') chosen.value = -1
}
const patch = (p: Partial<TextItem>, tag = '') => { if (words.value) swap(chosen.value, { ...words.value, ...p }, tag && `${tag} ${chosen.value}`) }

// the panel shows what is selected, or what comes next
const shownColour = computed(() => one.value?.color ?? color.value)
function paintIt(c: string) {
  if (one.value) swap(chosen.value, { ...one.value, color: c }, `colour ${chosen.value}`)
  else color.value = c
}
const thick = computed(() => {
  const e = one.value
  if (!e) return width.value
  return Math.max(Math.round(((isText(e) ? e.size : e.width) / long.value) * 1000), 1)
})
function thicken(v: number) {
  const e = one.value
  if (!e) return void (width.value = v)
  const px = (v / 1000) * long.value
  swap(chosen.value, isText(e) ? { ...e, size: px } : { ...e, width: px }, `size ${chosen.value}`)
}
const sized = computed(() => (words.value ? 'Size' : (one.value?.kind ?? tool.value) === 'hide' || (!one.value && tool.value === 'pick') ? '' : 'Thickness'))
const coloured = computed(() => (one.value ? one.value.kind !== 'hide' : tool.value !== 'pick' && tool.value !== 'hide'))

// ---------- the pointer ----------

let gesture: { move: (q: { x: number; y: number }) => void; end?: () => void; before: Extra[]; steps: Extra[][] } | null = null
let count = 0
const moving = ref(false)

function down(e: PointerEvent) {
  if (!base.value) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  const q = spot(e)
  fingers.set(e.pointerId, q)
  if (fingers.size > 1 || e.button) { // two fingers move and zoom; what one of them had begun does not count
    if (gesture) {
      items.value = gesture.before
      past.value = gesture.steps
      if (chosen.value >= items.value.length) chosen.value = -1
      gesture = null
      save()
    }
    moving.value = true
    return
  }
  ;(document.activeElement as HTMLElement | null)?.blur()
  const start = toPhoto(q)
  const tag = `drag ${++count}`
  const [before, steps] = [items.value, past.value]
  if (tool.value !== 'pick') {
    const kind = tool.value
    const i = items.value.length
    const item: DrawnItem = { kind, points: kind === 'pen' || kind === 'marker' ? [start] : [start, start], width: ((kind === 'marker' ? 3 : 1) * width.value * long.value) / 1000, color: color.value }
    set([...items.value, item], tag)
    let last = q
    gesture = {
      before, steps,
      move(r) {
        if (Math.hypot(r.x - last.x, r.y - last.y) < 2) return
        last = r
        const now = items.value[i] as DrawnItem
        swap(i, { ...now, points: kind === 'pen' || kind === 'marker' ? [...now.points, toPhoto(r)] : [start, toPhoto(r)] }, tag)
      },
      end() {
        if (kind === 'pen' || kind === 'marker') return
        if (Math.hypot(last.x - q.x, last.y - q.y) < 6) { items.value = before; past.value = steps }
      },
    }
    return
  }
  const handle = one.value && handles(one.value).map((h) => ({ h, d: Math.hypot(h.x - q.x, h.y - q.y) })).filter((h) => h.d < (e.pointerType === 'touch' ? 26 : 16)).sort((a, b) => a.d - b.d)[0]?.h
  if (handle && one.value) {
    const [i, was] = [chosen.value, one.value]
    if (isText(was)) {
      const s = bounds(was)
      const far = Math.max(Math.hypot(q.x - s.x, q.y - s.y), 1)
      gesture = {
        before, steps,
        move: (r) => {
          if (handle.what === 'size') return swap(i, { ...was, size: Math.max((was.size * Math.hypot(r.x - s.x, r.y - s.y)) / far, long.value * 0.008) }, tag)
          let angle = (Math.atan2(r.y - s.y, r.x - s.x) * 180) / Math.PI + 90
          angle = Math.round(((angle + 540) % 360) - 180)
          const straight = Math.round(angle / 45) * 45
          swap(i, { ...was, angle: Math.abs(angle - straight) < 4 ? straight : angle }, tag)
        },
      }
    } else gesture = { before, steps, move: (r) => swap(i, { ...was, points: was.points.map((p, n) => (n === handle.what ? toPhoto(r) : p)) }, tag) }
    return
  }
  const i = hit(q)
  chosen.value = i
  if (i < 0) {
    moving.value = true
    return
  }
  const was = items.value[i]!
  const move = (r: { x: number; y: number }) => {
    if (Math.hypot(r.x - q.x, r.y - q.y) < 3 && items.value === before) return
    const [x, y] = toPhoto(r)
    const by = ([px, py]: Point): Point => [px + x - start[0], py + y - start[1]]
    swap(i, isText(was) ? { ...was, at: by(was.at) } : { ...was, points: was.points.map(by) }, tag)
  }
  gesture = { before, steps, move }
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId)) return
  const q = spot(e)
  if (gesture) gesture.move(q)
  else if (moving.value) drag(e.pointerId, q)
  fingers.set(e.pointerId, q)
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  gesture?.end?.()
  gesture = null
  if (!fingers.size) moving.value = false
}

function keys(e: KeyboardEvent) {
  if ((e.target as HTMLElement).matches('textarea, input:not([type=range],[type=checkbox])')) {
    if (e.key === 'Escape') { (e.target as HTMLElement).blur(); e.stopPropagation() }
    return
  }
  const k = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)() }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo() }
  else if (e.ctrlKey || e.metaKey || e.altKey) return
  else if ((k === 'delete' || k === 'backspace') && one.value) { e.preventDefault(); remove() }
  else if (k === 'escape' && (one.value || tool.value !== 'pick')) { e.stopPropagation(); chosen.value = -1; tool.value = 'pick' }
}

// ---------- keeping ----------

const saving = ref<'' | 'waiting' | 'busy' | 'failed'>('')
let timer = 0
let running: Promise<void> | null = null
function save() {
  saving.value = 'waiting'
  unsaved.add(id)
  clearTimeout(timer)
  timer = window.setTimeout(keep, 600)
}
/** Comes back when everything is saved, or could not be. */
function keep(): Promise<void> {
  clearTimeout(timer)
  return (running ??= (async () => {
    while (saving.value === 'waiting' || saving.value === 'failed') {
      saving.value = 'busy'
      const ok = await setExtras(id, items.value)
      if ((saving.value as string) === 'waiting') continue // changed meanwhile
      saving.value = ok ? '' : 'failed'
      if (ok) unsaved.delete(id)
      else break
    }
  })().finally(() => (running = null)))
}
defineExpose({ keep })

onMounted(async () => {
  addEventListener('keydown', keys, true)
  await attempt(async () => {
    const [p, old] = await Promise.all([pixelsOf(clean(props.picture, 1800)), api.extras(id), fonts()])
    size.value = [p.width, p.height]
    fit()
    items.value = old
    base.value = p
  })
  if (!base.value) note('The editor could not open. Try again.')
})
onBeforeUnmount(() => {
  removeEventListener('keydown', keys, true)
  cancelAnimationFrame(frameId)
  void keep().finally(() => unsaved.delete(id))
})
const about: Record<Tool, string> = {
  pick: 'Click something to move or change it.', pen: 'Draw with the mouse or a finger.', marker: 'Draws see-through, to mark something.',
  arrow: 'Drag from the start to the point.', line: 'Drag from one end to the other.', box: 'Drag from corner to corner.', oval: 'Drag from corner to corner.',
  hide: 'Drag over a face, a name or a number. It becomes blocks, also in the download.',
}
</script>

<template>
  <div
    ref="stage" class="stage mat marking" :class="{ area: tool !== 'pick', held: moving }" @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    @wheel.prevent="wheel" @contextmenu.prevent
  >
    <canvas ref="screen" role="img" aria-label="The photo with its text and drawings" />
    <span v-if="!base" class="loading">Opening…</span>
    <div class="zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)"><LessIcon /></button>
      <button type="button" @click="fit">Fit</button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)"><AddIcon /></button>
    </div>
  </div>

  <div class="side marks">
    <button type="button" class="btn main" :disabled="!base" @click="write"><AddTextIcon />Add text</button>
    <div class="emoji" role="group" aria-label="Add an emoji">
      <button v-for="e in EMOJI" :key="e" type="button" :disabled="!base" :aria-label="`Add ${e}`" @click="addText(e, { size: long * 0.14, style: 'plain', font: 'plain' })">{{ e }}</button>
    </div>
    <div class="pens" role="radiogroup" aria-label="Tool">
      <button v-for="[t, name, icon] in TOOLS" :key="t" type="button" role="radio" :aria-checked="tool === t" @click="choose(t)"><component :is="icon" />{{ name }}</button>
    </div>
    <p v-if="!one" class="hint">{{ about[tool] }}</p>

    <template v-if="words">
      <textarea ref="field" :value="words.text" rows="2" maxlength="2000" aria-label="Text" spellcheck="false" @input="patch({ text: ($event.target as HTMLTextAreaElement).value }, 'text')" />
      <div class="seg fonts">
        <button v-for="[f, name] in FONTS" :key="f" type="button" :aria-pressed="words.font === f" :style="{ font: css(f, 15) }" @click="patch({ font: f }); font = f">{{ name }}</button>
      </div>
      <div class="seg">
        <button v-for="[s, name] in STYLES" :key="s" type="button" :aria-pressed="words.style === s" @click="patch({ style: s }); style = s">{{ name }}</button>
      </div>
    </template>
    <ColourPick v-if="coloured" :color="shownColour" @pick="paintIt" />
    <label v-if="sized" class="slider">
      <span>{{ sized }}</span><output>{{ thick }}</output>
      <input :value="thick" type="range" :min="words ? 10 : 2" :max="words ? 400 : 80" @input="thicken(+($event.target as HTMLInputElement).value)" />
    </label>
    <div v-if="one" class="row">
      <button type="button" class="btn grow" @click="again"><CopyIcon />Copy</button>
      <button type="button" class="btn grow" @click="remove"><RemoveIcon />Delete</button>
    </div>

    <div class="foot">
      <div class="row">
        <button type="button" class="btn grow" :disabled="!past.length" @click="undo"><UndoIcon />Undo</button>
        <button type="button" class="btn grow" :disabled="!future.length" @click="redo"><RedoIcon />Redo</button>
        <button type="button" class="btn grow" :disabled="!items.length" @click="chosen = -1; set([])"><RemoveIcon />Clear all</button>
      </div>
      <button type="button" class="btn main" @click="$emit('done')"><DoneIcon />Done</button>
    </div>
    <p class="hint" role="status">
      <template v-if="saving === 'failed'">Not saved. <button type="button" class="link" @click="keep">Save again</button></template>
      <template v-else>{{ saving ? 'Saving…' : 'All changes are saved.' }}</template>
    </p>
  </div>
</template>
