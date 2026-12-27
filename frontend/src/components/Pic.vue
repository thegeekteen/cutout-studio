<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { hold, letGo } from '../api'

/** A picture from the app's own storage. `src` is a name from api.ts; until a new one is there, the old one stays. */
const props = defineProps<{ src: string; lazy?: boolean }>()

const el = useTemplateRef('el')
const url = ref<string>()
let mine: string[] = [] // shown now, and on its way
let near = !props.lazy

async function show() {
  const name = props.src
  if (!near || mine.at(-1) === name) return
  mine.push(name)
  const u = await hold(name).catch(() => undefined)
  if (props.src !== name || !mine.includes(name)) return // a newer one took over
  if (u) url.value = u
  for (const old of mine.splice(0, mine.indexOf(name))) letGo(old)
}
watch(() => props.src, show)

let eye: IntersectionObserver | undefined
onMounted(() => {
  if (near) return void show()
  eye = new IntersectionObserver(([e]) => {
    if (!e!.isIntersecting) return
    near = true
    eye!.disconnect()
    show()
  }, { rootMargin: '300px' })
  eye.observe(el.value!)
})
onBeforeUnmount(() => {
  eye?.disconnect()
  mine.forEach(letGo)
  mine = []
})
</script>

<template>
  <img ref="el" :src="url" :class="{ coming: !url }" />
</template>
