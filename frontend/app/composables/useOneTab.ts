
const LOCK = 'cutout-studio'

/** One tab at a time works on the projects; another one can take over. */
export function useOneTab() {
  const here = ref<'' | 'working' | 'elsewhere' | 'missing'>('')
  const missing = !('locks' in navigator) || !navigator.storage?.getDirectory || typeof CompressionStream === 'undefined' || typeof OffscreenCanvas === 'undefined'
  if (missing) {
    here.value = 'missing'
    return { here, take: () => {} }
  }

  const tabs = new BroadcastChannel(LOCK)
  function work() {
    void navigator.locks.request(LOCK, async () => {
      startWork()
      here.value = 'working'
      await new Promise<void>((over) => {
        tabs.onmessage = () => over()
      })
      stopWork()
      tabs.onmessage = null
      here.value = 'elsewhere'
    })
  }
  void navigator.locks.query().then((l) => {
    if (l.held?.some((h) => h.name === LOCK)) here.value = 'elsewhere'
    else work()
  })
  return {
    here,
    take() {
      tabs.postMessage('mine')
      work()
    },
  }
}
