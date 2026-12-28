<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { scaleOf, type Look } from '../pdf'
import { answerPages, picking } from '../store'

const SHARPNESS = { 150: 'Normal', 300: 'High', 600: 'Very high' }
const BACKGROUND = { transparent: 'Transparent', white: 'White' } as const
const STICKER = 3000 // the long side of a sticker, `master` in core/studio.ts

const box = useTemplateRef('box')
const list = useTemplateRef('list')
const pdf = computed(() => picking.value?.pdf)
const ticked = ref(new Set<number>())
const shown = ref<Record<number, string>>({})
const look = ref<Look>({ dpi: 300, background: 'white' })
let last = 0
let eye: IntersectionObserver | undefined

const everything = () => (ticked.value = new Set(Array.from({ length: pdf.value?.count ?? 0 }, (_, i) => i + 1)))

watch(picking, async (now) => {
  eye?.disconnect()
  shown.value = {}
  last = 0
  everything()
  look.value = { dpi: 300, background: now?.kind === 'sticker' ? 'transparent' : 'white' }
  await nextTick()
  if (!now) return box.value?.close()
  box.value?.showModal()
  // small pictures only of the pages that come into sight
  eye = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      if (!isIntersecting) continue
      eye!.unobserve(target)
      const n = Number((target as HTMLElement).dataset.page)
      now.pdf.preview(n).then((url) => { if (url && picking.value === now) shown.value[n] = url }, () => {}) // the page can still be chosen by its number
    }
  }, { root: list.value, rootMargin: '200px' })
  for (const li of list.value!.children) eye.observe(li)
})

// Pages can differ in size, so it is said of the first one that is ticked.
const first = computed(() => (ticked.value.size ? Math.min(...ticked.value) : 0))
const points = ref<[number, number] | null>(null)
watch([pdf, first], async ([from, n]) => {
  const size = from && n ? await from.size(n).catch(() => null) : null
  if (pdf.value === from && first.value === n) points.value = size
})
const becomes = computed(() => {
  if (!points.value) return ''
  const [w, h] = points.value
  const { dpi } = look.value
  const k = scaleOf(w, h, dpi)
  const [x, y] = [Math.round(w * k), Math.round(h * k)]
  const size = `${pdf.value?.count === 1 ? 'Becomes' : `Page ${first.value} becomes`} ${x} × ${y} pixels`
  if (picking.value?.kind === 'sticker' && dpi === 600 && Math.max(x, y) / 2 >= STICKER) return `${size}. A sticker keeps ${STICKER} on its long side, so High is enough.`
  return k < (dpi / 72) * 0.999 ? `${size}, the most this device can draw.` : `${size}.`
})

function tick(n: number, e: MouseEvent) {
  const on = !ticked.value.has(n)
  const [from, to] = e.shiftKey && last ? [Math.min(last, n), Math.max(last, n)] : [n, n]
  for (let i = from; i <= to; i++) on ? ticked.value.add(i) : ticked.value.delete(i)
  last = n
}
const add = () => { if (ticked.value.size) answerPages({ pages: [...ticked.value].sort((a, b) => a - b), look: { ...look.value } }) }
</script>

<template>
  <dialog ref="box" class="ask leaves" aria-labelledby="which-pages" @cancel.prevent="answerPages()" @keydown.stop>
    <form v-if="pdf" method="dialog" :class="look.background" @submit.prevent="add">
      <h2 id="which-pages">{{ pdf.count === 1 ? `Add ${pdf.name}` : `Which pages of ${pdf.name}?` }}</h2>
      <div v-if="pdf.count > 1" class="row">
        <p>{{ ticked.size }} of {{ pdf.count }}</p>
        <button type="button" class="btn quiet" :disabled="ticked.size === pdf.count" @click="everything">Select all</button>
        <button type="button" class="btn quiet" :disabled="!ticked.size" @click="ticked.clear()">Select none</button>
      </div>
      <ul ref="list" :class="{ one: pdf.count === 1 }">
        <li v-for="n in pdf.count" :key="n" :data-page="n">
          <span v-if="pdf.count === 1" class="leaf"><img :src="shown[n]" :class="{ coming: !shown[n] }" alt="The page" /></span>
          <button v-else type="button" role="checkbox" :aria-checked="ticked.has(n)" :aria-label="`Page ${n}`" @click="tick(n, $event)">
            <span class="leaf"><img :src="shown[n]" :class="{ coming: !shown[n] }" alt="" /></span>
            <span class="check"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.500l3.200 3.200L13 4.800" /></svg></span>
            {{ n }}
          </button>
        </li>
      </ul>
      <div class="page-look">
        <div class="field">
          Sharpness
          <div class="seg" role="group" aria-label="Sharpness">
            <button v-for="(label, dpi) in SHARPNESS" :key="dpi" type="button" :aria-pressed="look.dpi === +dpi" @click="look.dpi = +dpi">{{ label }}</button>
          </div>
        </div>
        <div class="field">
          Background
          <div class="seg" role="group" aria-label="Background">
            <button v-for="(label, b) in BACKGROUND" :key="b" type="button" :aria-pressed="look.background === b" @click="look.background = b">{{ label }}</button>
          </div>
        </div>
      </div>
      <p class="hint" role="status">{{ becomes || ' ' }}</p>
      <div class="row">
        <button type="button" class="btn grow" @click="answerPages()">Cancel</button>
        <button type="submit" class="btn main grow" :disabled="!ticked.size" autofocus>{{ ticked.size === 1 ? 'Add 1 page' : `Add ${ticked.size} pages` }}</button>
      </div>
    </form>
  </dialog>
</template>
