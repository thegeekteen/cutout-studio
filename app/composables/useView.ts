import type { Ref } from 'vue'

/** Moving and zooming the picture on a stage. */
export function useView(stage: Readonly<Ref<HTMLElement | null>>, size: () => StageSize, { most, slack }: { most: (fit: number) => number; slack: number }) {
  const room = reactive<Room>({ w: 0, h: 0, foot: 46 })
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
