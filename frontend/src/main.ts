import '@fontsource-variable/figtree'
import { createApp, defineAsyncComponent } from 'vue'
import { start, stop } from './api'
import Elsewhere from './components/Elsewhere.vue'
import './style.css'

const show = (what: Parameters<typeof createApp>[0]) => {
  // a fresh element: Vue wants one of its own for each app
  const el = document.createElement('div')
  document.getElementById('app')!.replaceChildren(el)
  createApp(what).mount(el)
}

const LOCK = 'cutout-studio'
const tabs = new BroadcastChannel(LOCK)

/** One tab at a time works on the projects; another one can take over. */
function work() {
  void navigator.locks.request(LOCK, async () => {
    start()
    show(defineAsyncComponent(() => import('./App.vue')))
    await new Promise<void>((over) => {
      tabs.onmessage = () => over()
    })
    stop()
    tabs.onmessage = null
    show(Elsewhere)
  })
}

const missing = !('locks' in navigator) || !navigator.storage?.getDirectory || typeof CompressionStream === 'undefined' || typeof OffscreenCanvas === 'undefined'
if (missing) {
  document.getElementById('app')!.innerHTML = `<main class="empty"><p class="drop"><strong>This browser cannot run Cutout Studio</strong><span>${
    isSecureContext ? 'Use a current version of Chrome, Edge, Firefox or Safari.' : 'The address must start with https://, or be localhost.'
  }</span></p></main>`
} else {
  void navigator.locks.query().then((l) => (l.held?.some((h) => h.name === LOCK) ? show(Elsewhere) : work()))
  addEventListener('take-over', () => {
    tabs.postMessage('mine')
    work()
  })
}
