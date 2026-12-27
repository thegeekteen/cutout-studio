<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { api, image, type Picture, type SheetResult } from '../api'
import { PAPER, attempt, length, state, svgToo, unit } from '../store'
import UnitSwitch from './UnitSwitch.vue'

const props = defineProps<{ pictures: Picture[] }>()
const emit = defineEmits<{ close: [] }>()

const copies = reactive<Record<string, number>>(Object.fromEntries(props.pictures.map((p) => [p.id, 1])))
const saved = JSON.parse(localStorage.getItem('sheet') ?? '{}')
const opts = reactive({
  mode: 'size' as 'size' | 'fit' | 'own', size_in: 3, gap_mm: 3, corners: true, ...saved,
  paper: (state.defaults?.paper ?? 'letter') as 'letter' | 'a4',
})
const result = ref<SheetResult>()
const busy = ref(true)
const page = ref(1)

let timer = 0
let turn = 0
function later(ms = 250) {
  busy.value = true
  clearTimeout(timer)
  timer = window.setTimeout(arrange, ms)
}
async function arrange() {
  const mine = ++turn
  const items = props.pictures.filter((p) => copies[p.id]! > 0).map((p) => ({ id: p.id, copies: copies[p.id]! }))
  const r = items.length ? await attempt(() => api.sheet({ items, ...opts })) : { version: 0, size_in: null, pages: [], too_big: [] }
  if (mine !== turn) return
  if (r) {
    result.value = r
    page.value = Math.min(page.value, Math.max(r.pages.length, 1))
  }
  busy.value = false
}
watch(opts, () => {
  const { mode, size_in, gap_mm, corners } = opts
  localStorage.setItem('sheet', JSON.stringify({ mode, size_in, gap_mm, corners }))
  later()
})
watch(copies, () => later(400))

const now = computed(() => result.value?.pages[page.value - 1])
const area = computed(() => (opts.paper === 'letter' ? [7.44, 9.94] : [7.2, 10.62]))
const src = computed(() => (now.value ? `/api/sheet/${result.value!.version}/${page.value}/preview.png` : ''))
const all = (n: number) => props.pictures.forEach((p) => (copies[p.id] = n))
const set = (id: string, n: number) => (copies[id] = Math.min(Math.max(Math.round(n) || 0, 0), 100))
const shown = computed(() => +(opts.size_in * (unit.value === 'in' ? 1 : 2.54)).toFixed(2))
function typed(text: string) {
  const v = parseFloat(text.replace(',', '.')) / (unit.value === 'in' ? 1 : 2.54)
  if (v >= 1 && v <= 23) opts.size_in = +v.toFixed(3)
}
const total = computed(() => result.value?.pages.reduce((n, p) => n + p.count, 0) ?? 0)

const keys = (e: KeyboardEvent) => {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => {
  document.body.classList.add('locked')
  addEventListener('keydown', keys)
  arrange()
})
onBeforeUnmount(() => {
  document.body.classList.remove('locked')
  removeEventListener('keydown', keys)
  clearTimeout(timer)
})
</script>

<template>
  <section class="detail sheet" role="dialog" aria-modal="true" aria-label="Sticker sheet">
    <header>
      <button type="button" class="btn" @click="$emit('close')">← All stickers</button>
      <h2>Sticker sheet</h2>
      <span class="grow" />
      <a v-if="now && !busy" class="btn main" :href="`/api/sheet/${result!.version}/all.zip?svg=${svgToo}`" download>
        Download {{ result!.pages.length === 1 ? 'page' : `${result!.pages.length} pages` }}
      </a>
    </header>

    <div class="stage mat">
      <div class="paper" :class="{ busy }" :style="{ aspectRatio: `${area[0]} / ${area[1]}` }">
        <img v-if="now" :src="src" :alt="`Page ${page}`" :style="{ width: `${(now.width_in / area[0]!) * 100}%` }" />
        <template v-if="opts.corners"><i v-for="n in 4" :key="n" class="corner" :style="{ width: `${(0.7 / area[0]!) * 100}%` }" /></template>
      </div>
      <p v-if="busy" class="arranging" role="status">Arranging…</p>
      <p v-else-if="!now" class="arranging">Nothing on the page yet.</p>
      <div v-if="(result?.pages.length ?? 0) > 1" class="zoom">
        <button type="button" aria-label="Previous page" :disabled="page === 1" @click="page--">‹</button>
        <span>Page {{ page }} of {{ result!.pages.length }}</span>
        <button type="button" aria-label="Next page" :disabled="page === result!.pages.length" @click="page++">›</button>
      </div>
    </div>

    <div class="side">
      <div v-if="now" class="result">
        <strong>{{ length(now.width_in) }} × {{ length(now.height_in) }} {{ unit }}</strong>
        <span class="hint">Page {{ page }} with {{ now.count }} {{ now.count === 1 ? 'sticker' : 'stickers' }}. Type this size in Design Space.</span>
      </div>
      <p v-if="result?.too_big.length" class="tag warn wrap">Too big for the page: {{ result.too_big.join(', ') }}</p>

      <div class="settings">
        <fieldset>
          <legend>Sticker size</legend>
          <div class="seg">
            <button type="button" :aria-pressed="opts.mode === 'size'" @click="opts.mode = 'size'">Same size</button>
            <button type="button" :aria-pressed="opts.mode === 'fit'" @click="opts.mode = 'fit'">Fill one page</button>
            <button type="button" :aria-pressed="opts.mode === 'own'" @click="opts.mode = 'own'">Their own</button>
          </div>
          <div v-if="opts.mode === 'size'" class="row">
            <label class="grow">Longest side <input type="text" inputmode="decimal" :value="shown" @change="typed(($event.target as HTMLInputElement).value)" /></label>
            <UnitSwitch />
          </div>
          <p v-else-if="opts.mode === 'fit'" class="hint">
            As large as possible with all of them on one page<template v-if="result?.size_in && !busy">: {{ length(result.size_in) }} {{ unit }} on the longest side</template>.
          </p>
          <p v-else class="hint">Every sticker keeps the size you gave it. "Fit the page" means a page of its own.</p>
          <label class="slider">
            <span>Space between</span><output>{{ opts.gap_mm }} mm</output>
            <input v-model.number="opts.gap_mm" type="range" min="0" max="15" step="0.5" />
          </label>
          <div class="row">
            <span class="grow">Paper</span>
            <div class="seg small">
              <button v-for="(label, id) in PAPER" :key="id" type="button" :aria-pressed="opts.paper === id" @click="opts.paper = id">{{ label }}</button>
            </div>
          </div>
          <label class="switch"><input v-model="opts.corners" type="checkbox" /><span>Keep corners free for the sensor marks</span></label>
          <label class="switch"><input v-model="svgToo" type="checkbox" /><span>Add the cut line as SVG</span></label>
        </fieldset>

        <fieldset>
          <legend>Copies ({{ total }} in all)</legend>
          <div class="row">
            <button v-for="n in [0, 1, 2, 5]" :key="n" type="button" class="btn grow" @click="all(n)">{{ n ? `All ${n}×` : 'None' }}</button>
          </div>
          <ul class="copies">
            <li v-for="p in pictures" :key="p.id" :class="{ off: !copies[p.id] }">
              <img :src="image(p, 'preview')" alt="" loading="lazy" />
              <span class="grow">{{ p.name }}</span>
              <div class="stepper">
                <button type="button" :aria-label="`One less ${p.name}`" :disabled="!copies[p.id]" @click="set(p.id, copies[p.id]! - 1)">−</button>
                <input type="text" inputmode="numeric" :aria-label="`Copies of ${p.name}`" :value="copies[p.id]" @change="set(p.id, +($event.target as HTMLInputElement).value)" />
                <button type="button" :aria-label="`One more ${p.name}`" @click="set(p.id, copies[p.id]! + 1)">+</button>
              </div>
            </li>
          </ul>
        </fieldset>
      </div>
    </div>
  </section>
</template>
