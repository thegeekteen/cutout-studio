import { onBeforeUnmount, onMounted, type Ref } from 'vue'

/** A view that covers the page: takes the focus and the keys, and gives the focus back. */
export function useCover(el: Readonly<Ref<HTMLElement | null>>, keys: (e: KeyboardEvent) => void) {
  let before: Element | null = null
  onMounted(() => {
    before = document.activeElement
    el.value?.focus()
    document.body.classList.add('locked')
    addEventListener('keydown', keys)
  })
  onBeforeUnmount(() => {
    document.body.classList.remove('locked')
    removeEventListener('keydown', keys)
    if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  })
}

/** Is the user typing or dragging something that needs these keys itself? */
export const busyField = (e: KeyboardEvent) => (e.target as HTMLElement).matches('textarea, input:not([type=range],[type=checkbox])')
