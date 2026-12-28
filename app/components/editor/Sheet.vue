<script setup lang="ts">
const { attempt, get, state, unsaved } = useStudio()
const { length, unit } = useUnits()
const { ready, removeSheet, seenSheet, svgToo } = useSheets()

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
let slid = 0 // when the space between was changed last

watch(saving, (s) => (s ? unsaved.add(props.id) : unsaved.delete(props.id)))

const kept = (d: Sheet): Kept => ({ paper: d.paper, gap_mm: d.gap_mm, corners: d.corners, pages: d.pages, items: d.items })
const snapshot = () => JSON.stringify(kept(doc.value!))

/** Call before changing something, so that it can be undone. */
function remember(was = snapshot()) {
  slid = 0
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
  slid = 0
  to.push(snapshot())
  Object.assign(doc.value!, JSON.parse(s))
  page.value = Math.min(page.value, doc.value!.pages)
  changed(0)
}
const undo = () => travel(past.value, future.value)
const redo = () => travel(future.value, past.value)
useDesk({ undo, redo, canUndo: computed(() => past.value.length > 0), canRedo: computed(() => future.value.length > 0), saving, save: () => changed(0) })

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
const ppi = computed(() => Math.min((room.value.w * 0.92) / area.value[0], (room.value.h * 0.97) / area.value[1]))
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
function typedSize(e: Event) {
  const field = e.target as HTMLInputElement, v = parseFloat(field.value.replace(',', '.')) / factor.value
  if (v >= 0.75 && v <= 12) edit((i) => resize(i, { ...i }, +v.toFixed(3)))
  if (picked.value) field.value = inUnit(picked.value.size_in) // what it is now, also after something impossible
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
function typedAll(e: Event) {
  const field = e.target as HTMLInputElement, v = parseFloat(field.value.replace(',', '.')) / factor.value
  if (v >= 0.75 && v <= 12) all.value = +v.toFixed(3)
  field.value = inUnit(all.value)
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
/** While the slider is dragged it is all one step for undo. */
function space(gap_mm: number) {
  if (performance.now() - slid > 600) remember()
  slid = performance.now()
  doc.value!.gap_mm = gap_mm
  changed()
}
const brief = computed(() => state.sheets.find((s) => s.id === props.id))
function rename(name: string) {
  if (!doc.value) return
  doc.value.name = name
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
  if (items.some((i) => i.corner)) list.push(`A sticker is in a corner that the cutting marks need${elsewhere((i) => i.corner)}.`)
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

useKeys((e) => {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
  const step = e.shiftKey ? 0.2 : 0.02
  const nudge = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k]
  if (ctrl && k === 'z') (e.shiftKey ? redo : undo)()
  else if (ctrl && k === 'y') redo()
  else if (ctrl && k === 'd') again()
  else if (k === 'escape') { if (pickedId.value) pickedId.value = ''; else emit('close') }
  else if ((k === 'delete' || k === 'backspace') && picked.value) drop()
  else if (nudge && picked.value && !onSlider(e)) edit((i) => { i.x += nudge[0]!; i.y += nudge[1]! })
  else return
  e.preventDefault()
})
const leaving = () => {
  if (document.hidden && saving.value === 'waiting') save()
}

onMounted(async () => {
  document.addEventListener('visibilitychange', leaving)
  watcher.observe(stage.value!)
  await whenClosed(props.id)
  const s = await attempt(() => api.sheet(props.id))
  if (!s) return emit('close')
  take(s)
  all.value = s.items[0]?.size_in ?? 3
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', leaving)
  watcher.disconnect()
  if (saving.value === 'failed') saving.value = 'waiting' // once more
  const { id } = props
  closes(id, save().finally(() => unsaved.delete(id)))
})
</script>

<template>
  <EditorShell :name="doc?.name ?? brief?.name ?? ''" what="sheet" back="Stickers" :ready="!!doc?.items.length" :rename="rename" @close="$emit('close')" @download="download">
    <!-- the room at the bottom is for the pages -->
    <div ref="stage" class="stage pt-4 pb-[74px]" :class="{ hand: hovering, held: dragging }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
      <div v-if="doc" ref="paper" class="relative bg-white/5 outline-[1.5px] outline-white/30 outline-dashed" :class="{ 'opacity-45': busy }" :style="{ width: `${area[0] * ppi}px`, height: `${area[1] * ppi}px` }">
        <template v-if="doc.corners">
          <i
            v-for="at in ['top-0 left-0', 'top-0 right-0', 'bottom-0 left-0', 'right-0 bottom-0']" :key="at" :class="at" :style="{ width: `${0.7 * ppi}px` }"
            class="pointer-events-none absolute aspect-square bg-[repeating-linear-gradient(45deg,#ffffff24_0_2px,transparent_2px_7px)]"
          />
        </template>
        <BasePic
          v-for="i in here" :key="i.id" class="pointer-events-none absolute max-w-none" :class="{ 'drop-shadow-[0_6px_8px_#0008]': dragging === i.id }" :src="src(i)" :style="place(i)"
          :alt="pictures.get(i.picture)?.name" draggable="false" @load="loaded(i, $event)"
        />
        <template v-for="i in here" :key="i.id">
          <div
            v-if="i.id === pickedId || i.touches || i.outside || i.corner" class="pointer-events-none absolute rounded-sm border-2" :style="place(i)"
            :class="[i.touches || i.outside || i.corner ? 'border-bad-mark' : 'border-mark', { 'border-dashed': i.id !== pickedId }]"
          >
            <template v-if="i.id === pickedId">
              <i
                class="pointer-events-auto absolute -top-7 left-1/2 -m-[9px] size-[18px] cursor-grab touch-none rounded-full border-2 border-on-mark bg-mark before:absolute before:top-4 before:left-1.5 before:h-3.5 before:w-0.5 before:bg-mark after:absolute after:-inset-3"
                title="Turn (hold Shift for steps)" @pointerdown.stop.prevent="begin('turn', i, $event)"
              />
              <i
                class="pointer-events-auto absolute right-0 bottom-0 -m-[9px] size-[18px] cursor-nwse-resize touch-none rounded-[5px] border-2 border-on-mark bg-mark after:absolute after:-inset-3"
                title="Size" @pointerdown.stop.prevent="begin('size', i, $event)"
              />
            </template>
          </div>
        </template>
      </div>
      <p v-if="busy || (doc && !here.length)" class="pointer-events-none absolute -translate-y-7 rounded-lg bg-black/75 px-3.5 py-1.5 font-semibold text-white" :role="busy ? 'status' : undefined">{{ busy ? 'Arranging…' : 'This page is empty.' }}</p>
      <div v-if="doc" class="absolute inset-x-0 bottom-4 z-2 mx-auto flex w-fit cursor-default items-center rounded-xl border border-line bg-panel p-[3px] max-md:bottom-2.5" @pointerdown.stop @pointermove.stop>
        <template v-if="doc.pages > 1">
          <UButton :icon="PreviousIcon" variant="ghost" square aria-label="Previous page" :disabled="page === 1" @click="page--" />
          <span class="px-1 text-[13px] whitespace-nowrap text-soft tabular-nums" role="status"><span class="max-md:sr-only">Page </span>{{ page }} of {{ doc.pages }}</span>
          <UButton :icon="NextIcon" variant="ghost" square aria-label="Next page" :disabled="page === doc.pages" @click="page++" />
          <UButton v-if="!here.length" label="Remove page" variant="ghost" class="px-2.5 max-md:px-1.5" @click="dropPage" />
        </template>
        <UButton :icon="AddIcon" label="Add page" variant="ghost" class="px-2.5 max-md:px-1.5" @click="addPage" />
      </div>
    </div>

    <EditorSide>
      <template v-if="doc">
        <div v-if="problems.length" class="grid gap-2"><BaseTag v-for="w in problems" :key="w" kind="warn">{{ w }}</BaseTag></div>

        <div v-if="picked" class="grid gap-3 rounded-xl bg-raised p-3.5">
          <strong class="truncate">{{ pictures.get(picked.picture)?.name }}</strong>
          <div class="flex items-center gap-2.5">
            <label class="flex min-w-0 flex-1 items-center gap-2.5"><span class="flex-1">Longest side</span><UInput class="w-16" inputmode="decimal" :model-value="inUnit(picked.size_in)" @change="typedSize" @keydown.enter="($event.target as HTMLElement).blur()" /></label>
            <BaseUnitSwitch class="bg-ground!" />
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <UButton :icon="TurnRightIcon" label="Turn 90°" class="px-2" @click="turn" />
            <UButton :icon="CopyIcon" label="Duplicate" class="px-2" :disabled="busy" @click="again" />
            <UButton v-if="doc.pages > 1" :icon="NextIcon" :label="`To page ${(page % doc.pages) + 1}`" class="px-2" @click="toPage((page % doc.pages) + 1)" />
            <UButton :icon="CloseIcon" label="Take off" class="px-2" @click="drop" />
          </div>
        </div>
        <BaseTitle v-else-if="size?.width_in" big :title="`${length(size.width_in)} × ${length(size.height_in)} ${unit}`" hint="Print and cut it at this size. Drag a sticker to move it. Click it to size or turn it." />
        <p v-else class="text-[13px] text-soft">Drag a sticker to move it. Click it to size or turn it.</p>

        <BaseGroup label="Arrange for me">
          <BaseAmount label="Space between" :model-value="doc.gap_mm" :max="15" :step="0.5" :text="`${doc.gap_mm} mm`" @update:model-value="space" />
          <BaseRow label="Paper"><BaseChoice label="Paper" small :options="choices(PAPER)" :model-value="doc.paper" @pick="(paper) => option({ paper })" /></BaseRow>
          <BaseToggle label="Keep corners free for cutting marks" :model-value="doc.corners" @update:model-value="(corners) => option({ corners })" />
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex min-w-[134px] flex-1 items-center gap-2"><span class="flex-1">All stickers</span><UInput class="w-16 shrink-0" inputmode="decimal" :model-value="inUnit(all)" @change="typedAll" @keydown.enter="($event.target as HTMLElement).blur()" /></label>
            <BaseUnitSwitch v-if="!picked" /><span v-else>{{ unit }}</span>
            <UButton label="Apply" class="ml-auto px-2.5" :disabled="busy || !doc.items.length" @click="arrange('size')" />
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <UButton label="Fill one page" class="px-2" :disabled="busy || !doc.items.length" @click="arrange('fit')" />
            <UButton label="Keep sizes" class="px-2" :disabled="busy || !doc.items.length" @click="arrange('keep')" />
          </div>
        </BaseGroup>

        <BaseGroup label="Add stickers">
          <ul class="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            <li v-for="p in ready" :key="p.id" class="flex items-center gap-2.5">
              <BasePic :src="image(p, 'preview')" alt="" lazy class="size-[42px] rounded-md bg-mat object-contain p-[3px]" />
              <span class="min-w-0 flex-1 truncate">{{ p.name }}</span>
              <span class="text-[13px] text-soft tabular-nums">{{ count(p) || '' }}</span>
              <UButton :icon="AddIcon" square class="max-md:size-11" :disabled="busy" :aria-label="`Add ${p.name}`" @click="more([p.id])" />
            </li>
          </ul>
        </BaseGroup>

        <EditorFoot>
          <BaseToggle v-model="svgToo" label="Download the cut line (SVG) too" />
          <UButton :icon="RemoveIcon" label="Delete this sheet" variant="ghost" @click="away" />
        </EditorFoot>
      </template>
    </EditorSide>
  </EditorShell>
</template>
