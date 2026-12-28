const PAUSE = 600 // changes closer together than this, such as while a slider is dragged, are one step

/** Undo and redo for something small, such as settings. It sees by itself when `now` has changed. */
export function useUndo<T>(now: () => T, put: (was: T) => void) {
  const past = ref<string[]>([]), future = ref<string[]>([])
  let last = JSON.stringify(now())
  let timer = 0
  watch(() => JSON.stringify(now()), (is) => {
    if (is === last) return
    if (!timer) {
      past.value = [...past.value.slice(-99), last]
      future.value = []
    }
    clearTimeout(timer)
    timer = window.setTimeout(() => (timer = 0), PAUSE)
    last = is
  })
  function go(from: typeof past, to: typeof past) {
    const was = from.value.at(-1)
    if (was === undefined) return
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, last]
    clearTimeout(timer)
    timer = 0
    last = was // so that it is not seen as a change of its own
    put(JSON.parse(was))
  }
  onBeforeUnmount(() => clearTimeout(timer))
  return {
    undo: () => go(past, future), redo: () => go(future, past),
    canUndo: computed(() => past.value.length > 0), canRedo: computed(() => future.value.length > 0),
  }
}
