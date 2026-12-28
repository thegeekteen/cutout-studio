const LOCK = 'cutout-studio'

/** One tab at a time works on the projects; another one can take over. */
export function useOneTab() {
  const here = ref<'' | 'working' | 'elsewhere' | 'missing'>('')
  const missing = !('locks' in navigator) || !navigator.storage?.getDirectory || typeof CompressionStream === 'undefined' || typeof OffscreenCanvas === 'undefined'
  if (missing) {
    here.value = 'missing'
    return { here, take: () => {} }
  }

  const { state } = useStudio()
  const tabs = new BroadcastChannel(LOCK)
  let asked = false // in line for the lock, or holding it
  async function work(wait: boolean) {
    if (asked) return
    asked = true
    await navigator.locks.request(LOCK, { ifAvailable: !wait }, async (free) => {
      if (!free) return
      const over = new Promise<void>((done) => { tabs.onmessage = () => done() })
      state.notes = [] // from before it was elsewhere
      startWork()
      here.value = 'working'
      await over
      // first the open editor goes, which sends what it has not saved yet; only then the other tab may start
      here.value = 'elsewhere'
      await nextTick()
      await workDone()
      stopWork()
      tabs.onmessage = null
    })
    asked = false
    here.value = 'elsewhere'
  }
  void work(false)
  return {
    here,
    take() {
      tabs.postMessage('mine')
      void work(true)
    },
  }
}
