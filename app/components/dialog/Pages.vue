<script setup lang="ts">
const { answerPages, picking } = useDialogs()

const SHARPNESS: Choice<number>[] = [{ value: 150, label: 'Normal' }, { value: 300, label: 'High' }, { value: 600, label: 'Very high' }]
const BACKGROUND = { transparent: 'Transparent', white: 'White' } as const
const STICKER = 3000 // the long side of a sticker, `master` in core/studio.ts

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
  if (!now) return
  await until(() => !!list.value) // the dialog comes a moment later
  // small pictures only of the pages that come into sight
  eye = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      if (!isIntersecting) continue
      eye!.unobserve(target)
      const n = Number((target as HTMLElement).dataset.page)
      now.pdf.preview(n).then((url) => { if (url && picking.value === now) shown.value[n] = url }, () => {}) // the page can still be chosen by its number
    }
  }, { root: list.value, rootMargin: '200px' })
  for (const li of list.value?.children ?? []) eye.observe(li)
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
  <UModal :open="!!picking" :title="!pdf ? '' : pdf.count === 1 ? `Add ${pdf.name}` : `Which pages of ${pdf.name}?`" :close="false" :content="startAtMarked" :ui="{ content: 'max-w-[720px]' }" @update:open="answerPages()">
    <template #body>
      <form v-if="pdf" id="which-pages" class="grid gap-4" @submit.prevent="add">
        <div v-if="pdf.count > 1" class="flex flex-wrap items-center gap-1">
          <p class="flex-1 text-soft tabular-nums">{{ ticked.size }} of {{ pdf.count }}</p>
          <UButton variant="ghost" label="Select all" :disabled="ticked.size === pdf.count" @click="everything" />
          <UButton variant="ghost" label="Select none" :disabled="!ticked.size" @click="ticked.clear()" />
        </div>
        <ul ref="list" class="thin-scroll -m-1 grid max-h-[50dvh] gap-3 overflow-auto p-1" :class="pdf.count === 1 ? 'grid-cols-[minmax(0,270px)] justify-center' : 'grid-cols-[repeat(auto-fill,minmax(min(118px,28%),1fr))]'">
          <li v-for="n in pdf.count" :key="n" :data-page="n">
            <component
              :is="pdf.count === 1 ? 'span' : 'button'" class="relative grid w-full justify-items-center gap-1.5 rounded-[10px] bg-mat p-2.5 text-[13px] text-white tabular-nums select-none" :class="{ 'outline-3 outline-accent': pdf.count > 1 && ticked.has(n) }"
              v-bind="pdf.count === 1 ? {} : { type: 'button', role: 'checkbox', 'aria-checked': ticked.has(n), 'aria-label': `Page ${n}`, onClick: (e: MouseEvent) => tick(n, e) }"
            >
              <span class="grid aspect-3/4 w-full place-items-center">
                <img
                  :src="shown[n]" class="max-h-full min-h-0 max-w-full min-w-0" :alt="pdf.count === 1 ? 'The page' : ''"
                  :class="[look.background === 'white' ? 'bg-white' : 'bg-[repeating-conic-gradient(#7d9c96_0_25%,#a5c3bd_0_50%)] bg-size-[16px_16px]', { coming: !shown[n], 'opacity-40': pdf.count > 1 && !ticked.has(n) }]"
                />
              </span>
              <template v-if="pdf.count > 1"><ProjectTick class="absolute top-2 left-2" :on="ticked.has(n)" />{{ n }}</template>
            </component>
          </li>
        </ul>
        <div class="grid gap-4 sm:grid-cols-2">
          <BaseGroup label="Sharpness"><BaseChoice v-model="look.dpi" label="Sharpness" :options="SHARPNESS" /></BaseGroup>
          <BaseGroup label="Background"><BaseChoice v-model="look.background" label="Background" :options="choices(BACKGROUND)" /></BaseGroup>
        </div>
        <p class="min-h-5 text-[13px] text-soft" role="status">{{ becomes }}</p>
      </form>
    </template>
    <template #footer>
      <UButton class="flex-1" label="Cancel" @click="answerPages()" />
      <UButton class="flex-1" type="submit" form="which-pages" color="primary" variant="solid" :disabled="!ticked.size" autofocus :label="ticked.size === 1 ? 'Add 1 page' : `Add ${ticked.size} pages`" />
    </template>
  </UModal>
</template>
