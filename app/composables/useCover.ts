import type { Ref } from 'vue'

/** A view that covers the page: takes the focus, and gives it back. */
export function useCover(el: Readonly<Ref<HTMLElement | null>>) {
  let before: Element | null = null
  onMounted(() => {
    before = document.activeElement
    el.value?.focus()
  })
  onBeforeUnmount(() => {
    if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  })
}
