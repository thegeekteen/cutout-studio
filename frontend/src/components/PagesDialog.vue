<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import { answerPages, picking } from '../store'

const box = useTemplateRef('box')
const list = useTemplateRef('list')
const ticked = ref(new Set<number>())
const shown = ref<Record<number, string>>({})
let last = 0
let eye: IntersectionObserver | undefined

const everything = () => (ticked.value = new Set(Array.from({ length: picking.value?.count ?? 0 }, (_, i) => i + 1)))

watch(picking, async (pdf) => {
  eye?.disconnect()
  shown.value = {}
  last = 0
  everything()
  await nextTick()
  if (!pdf) return box.value?.close()
  box.value?.showModal()
  // small pictures only of the pages that come into sight
  eye = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      if (!isIntersecting) continue
      eye!.unobserve(target)
      const n = Number((target as HTMLElement).dataset.page)
      pdf.preview(n).then((url) => { if (url && picking.value === pdf) shown.value[n] = url }, () => {}) // the page can still be chosen by its number
    }
  }, { root: list.value, rootMargin: '200px' })
  for (const li of list.value!.children) eye.observe(li)
})

function tick(n: number, e: MouseEvent) {
  const on = !ticked.value.has(n)
  const [from, to] = e.shiftKey && last ? [Math.min(last, n), Math.max(last, n)] : [n, n]
  for (let i = from; i <= to; i++) on ? ticked.value.add(i) : ticked.value.delete(i)
  last = n
}
const add = () => { if (ticked.value.size) answerPages([...ticked.value].sort((a, b) => a - b)) }
</script>

<template>
  <dialog ref="box" class="ask leaves" aria-labelledby="which-pages" @cancel.prevent="answerPages([])" @keydown.stop>
    <form v-if="picking" method="dialog" @submit.prevent="add">
      <h2 id="which-pages">Which pages of {{ picking.name }}?</h2>
      <div class="row">
        <p>{{ ticked.size }} of {{ picking.count }}</p>
        <button type="button" class="btn quiet" :disabled="ticked.size === picking.count" @click="everything">Select all</button>
        <button type="button" class="btn quiet" :disabled="!ticked.size" @click="ticked.clear()">Select none</button>
      </div>
      <ul ref="list">
        <li v-for="n in picking.count" :key="n" :data-page="n">
          <button type="button" role="checkbox" :aria-checked="ticked.has(n)" :aria-label="`Page ${n}`" @click="tick(n, $event)">
            <img :src="shown[n]" :class="{ coming: !shown[n] }" alt="" />
            <span class="check"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.500l3.200 3.200L13 4.800" /></svg></span>
            {{ n }}
          </button>
        </li>
      </ul>
      <div class="row">
        <button type="button" class="btn grow" @click="answerPages([])">Cancel</button>
        <button type="submit" class="btn main grow" :disabled="!ticked.size" autofocus>{{ ticked.size === 1 ? 'Add 1 page' : `Add ${ticked.size} pages` }}</button>
      </div>
    </form>
  </dialog>
</template>
