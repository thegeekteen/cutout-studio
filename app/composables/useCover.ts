import type { Ref } from 'vue'

let below: Element | null = null // stays while one picture is changed for the next

/** A view that covers the page: takes the focus, and gives it back. */
export function useCover(el: Readonly<Ref<HTMLElement | null>>) {
  let before: Element | null = null
  onMounted(() => {
    if (document.activeElement !== document.body) below = document.activeElement
    before = below
    el.value?.focus()
  })
  onBeforeUnmount(() => {
    if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  })
}
