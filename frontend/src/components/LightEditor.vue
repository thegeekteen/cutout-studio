<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { bare, ground, type Light, type Photo, type PhotoSettings } from '../api'
import { hex } from '../core/colour'
import { NO_LIGHT, shade, tone } from '../core/light'
import { onto } from '../core/onto'
import type { Pixels } from '../core/pixels'
import { AddIcon, DoneIcon, LessIcon } from '../icons'
import { pixelsOf } from '../paint'
import { attempt } from '../store'
import { useView } from '../view'
import LightPanel from './LightPanel.vue'

/** Light and colour of one photo, shown while you drag. */
const props = defineProps<{ picture: Photo }>()
const emit = defineEmits<{ change: [Partial<PhotoSettings>, string[]]; done: [] }>()
const panel = useTemplateRef('panel')
defineExpose({ keep: () => panel.value?.flush() })

const stage = useTemplateRef('stage'), screen = useTemplateRef('screen')
const { s, base } = { s: props.picture.settings, base: shallowRef<Pixels>() }
const size = ref<[number, number]>([...props.picture.output])
const { room, view, fit, zoom, halt, at, wheel, fingers, drag } = useView(stage, () => size.value, { most: (whole) => Math.max(4, whole * 8), slack: 0.04 })
const sample = shallowRef<Pixels>()
let behind: Pixels | null = null
const copy = (p: Pixels): Pixels => ({ ...p, data: new Uint8ClampedArray(p.data) })

let light: Light = { ...NO_LIGHT }
const before = ref(false) // while the button is held
let frame = 0
const draw = () => { frame ||= requestAnimationFrame(paint) }
function paint() {
  frame = 0
  const p = base.value, c = screen.value
  if (!p || !c) return
  const now = before.value ? NO_LIGHT : light
  const out = tone(copy(p), now)
  if (s.background === 'color') onto(out, hex(s.color))
  if (behind) onto(out, s.background === 'blur' ? tone(copy(behind), now) : behind) // the blur is of the photo itself
  shade(out, now)
  c.getContext('2d')!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
}
function live(l: Light) {
  light = l
  draw()
}
function hold(yes: boolean) {
  before.value = yes
  draw()
}

function down(e: PointerEvent) {
  if (e.button) return
  halt()
  stage.value!.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, at(e))
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId)) return
  drag(e.pointerId, at(e))
  fingers.set(e.pointerId, at(e))
}

onMounted(() => attempt(async () => {
  const [name, under] = [bare(props.picture, 1400), ground(props.picture, 1400)] // of now: a change here gives new names
  const p = await pixelsOf(name)
  const k = 96 / Math.max(p.width, p.height)
  const [small, back] = await Promise.all([
    pixelsOf(name, Math.max(Math.round(p.width * k), 1), Math.max(Math.round(p.height * k), 1)),
    s.background === 'blur' || s.background === 'picture' ? pixelsOf(under, p.width, p.height) : null,
  ])
  if (!screen.value) return // closed already
  size.value = [p.width, p.height]
  fit()
  Object.assign(screen.value, { width: p.width, height: p.height })
  sample.value = small
  behind = back
  base.value = p
  draw()
}))
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <div ref="stage" class="stage mat lighting" @pointerdown.prevent="down" @pointermove="move" @pointerup="fingers.delete($event.pointerId)" @pointercancel="fingers.delete($event.pointerId)" @wheel.prevent="wheel">
    <canvas ref="screen" v-show="base && room.w" class="lit" role="img" aria-label="The photo with this light" :style="{ left: `${view.x}px`, top: `${view.y}px`, width: `${size[0] * view.z}px`, height: `${size[1] * view.z}px` }" />
    <span v-if="!base" class="loading">Opening…</span>
    <button
      type="button" class="btn peek" @pointerdown.stop.prevent="hold(true)" @pointerup="hold(false)" @pointerleave="hold(false)" @pointercancel="hold(false)"
      @keydown.space.prevent="hold(true)" @keyup.space="hold(false)" @blur="hold(false)" @contextmenu.prevent
    >
      Hold to see before
    </button>
    <div class="zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.5)"><LessIcon /></button>
      <button type="button" @click="fit">Fit</button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.5)"><AddIcon /></button>
    </div>
  </div>
  <div class="side">
    <LightPanel ref="panel" :settings="[picture.settings]" :ids="[picture.id]" :sample="sample" @live="live" @change="(c, ids) => emit('change', c, ids)" />
    <div class="foot"><button type="button" class="btn main" @click="$emit('done')"><DoneIcon />Done</button></div>
  </div>
</template>
