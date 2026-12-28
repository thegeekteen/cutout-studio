import { computed, onBeforeUnmount, onMounted, reactive, type Ref } from 'vue'
import type { Box } from './types'

// Moving and zooming a picture on its stage, for the brush and for before and after.

const SCROLL = 1 // how far two fingers on a trackpad move the picture
const PINCH = 0.01 // how fast pinching zooms
const NOTCH = 30 // a mouse wheel turns in steps of about 100, a pinch in steps of about 5
const EDGE = 24 // room around the whole picture

export interface View { x: number; y: number; z: number } // where the picture's corner is on the stage, and its scale
export interface Room { w: number; h: number }
type Size = readonly [number, number]
type Point = { x: number; y: number }

export const fitting = (room: Room, [w, h]: Size) => Math.max(Math.min((room.w - 2 * EDGE) / w, (room.h - 2 * EDGE) / h), 0.001)

/** The picture never leaves the stage. `slack`: how far its edge may come in, as a part of the stage. */
export function held(v: View, room: Room, [w, h]: Size, slack: number): View {
  const along = (at: number, long: number, space: number) => {
    const over = long - space
    if (over <= 0) return -over / 2
    const most = Math.min(slack * space, over / 2) // from nothing, so that it does not jump
    return Math.min(most, Math.max(at, -over - most))
  }
  return { x: along(v.x, w * v.z, room.w), y: along(v.y, h * v.z, room.h), z: v.z }
}

/** Another scale, with the same spot of the picture under (cx, cy). */
export const zoomed = (v: View, z: number, cx: number, cy: number): View => ({ x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z, z })

export const centred = (x: number, y: number, z: number, room: Room): View => ({ x: room.w / 2 - x * z, y: room.h / 2 - y * z, z })

/** A part of the picture in the middle, with some room around it. */
export function onto([x0, y0, x1, y1]: Box, room: Room, size: Size, slack: number): View {
  const z = Math.min(room.w / (x1 - x0) / 1.6, room.h / (y1 - y0) / 1.6, 3)
  return held(centred((x0 + x1) / 2, (y0 + y1) / 2, Math.max(z, fitting(room, size)), room), room, size, slack)
}

/** What a turn of the wheel means. Browsers report a pinch on a trackpad as a wheel with Ctrl. */
export function turned(e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'>, room: Room) {
  const unit = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? room.h : 1
  const [dx, dy] = [e.deltaX * unit, e.deltaY * unit]
  if (e.ctrlKey || e.metaKey) return { by: Math.exp(-Math.min(Math.max(dy, -NOTCH), NOTCH) * PINCH), dx: 0, dy: 0 }
  return { by: 1, dx: -dx * SCROLL, dy: -dy * SCROLL }
}

export function useView(stage: Readonly<Ref<HTMLElement | null>>, size: () => Size, { most, slack }: { most: (fit: number) => number; slack: number }) {
  const room = reactive<Room>({ w: 0, h: 0 })
  const view = reactive<View>({ x: 0, y: 0, z: 1 })
  const fitZ = computed(() => fitting(room, size()))
  const near = computed(() => view.z > fitZ.value * 1.01)
  const set = (v: View) => Object.assign(view, held(v, room, size(), slack))

  const middle = () => ({ x: (room.w / 2 - view.x) / view.z, y: (room.h / 2 - view.y) / view.z })
  const hold = () => set(view)
  const fit = () => { halt(); set({ x: 0, y: 0, z: fitZ.value }) }
  const centre = (x: number, y: number) => { halt(); set(centred(x, y, view.z, room)) }
  function zoom(by: number, cx = room.w / 2, cy = room.h / 2) {
    halt()
    set(zoomed(view, Math.min(Math.max(view.z * by, fitZ.value), Math.max(most(fitZ.value), fitZ.value)), cx, cy))
  }

  let frame = 0
  function halt() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  /** Goes to a part of the picture, or back to all of it. */
  function show(box: Box | null) {
    halt()
    const to = box ? onto(box, room, size(), slack) : held({ x: 0, y: 0, z: fitZ.value }, room, size(), slack)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void Object.assign(view, to)
    const from = { ...middle(), z: view.z }
    const end = { x: (room.w / 2 - to.x) / to.z, y: (room.h / 2 - to.y) / to.z }
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(Math.max((now - start) / 250, 0), 1)
      if (t === 1) {
        frame = 0
        return void Object.assign(view, to)
      }
      const s = t * t * (3 - 2 * t)
      Object.assign(view, centred(from.x + (end.x - from.x) * s, from.y + (end.y - from.y) * s, from.z * (to.z / from.z) ** s, room))
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  /** Where on the stage. */
  function at(e: MouseEvent): Point {
    const r = stage.value!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function wheel(e: WheelEvent) {
    halt()
    const { by, dx, dy } = turned(e, room)
    if (by !== 1) {
      const q = at(e)
      zoom(by, q.x, q.y)
    } else set({ x: view.x + dx, y: view.y + dy, z: view.z })
  }

  const fingers = new Map<number, Point>() // on the stage now; the mouse counts as one
  /** The picture follows one finger or the mouse. Two fingers also zoom. */
  function drag(id: number, q: Point) {
    const was = fingers.get(id)
    if (!was) return
    const other = [...fingers].find(([i]) => i !== id)?.[1]
    if (other) {
      const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(q.x - other.x, q.y - other.y)
      if (d0 > 5) zoom(d1 / d0, (q.x + other.x) / 2, (q.y + other.y) / 2)
    }
    const share = other ? 0.5 : 1
    set({ x: view.x + (q.x - was.x) * share, y: view.y + (q.y - was.y) * share, z: view.z })
  }

  const watcher = new ResizeObserver(([e]) => {
    const whole = !near.value || !room.w
    Object.assign(room, { w: e!.contentRect.width, h: e!.contentRect.height })
    if (whole) fit()
    else hold()
  })
  onMounted(() => watcher.observe(stage.value!))
  onBeforeUnmount(() => { watcher.disconnect(); halt() })

  return { room, view, fitZ, near, fit, hold, centre, zoom, show, halt, at, wheel, fingers, drag }
}
