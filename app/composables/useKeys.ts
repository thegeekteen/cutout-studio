const OVER = ['dialog', 'alertdialog', 'menu', 'listbox'].map((r) => `[role=${r}][data-state=open]`).join()
const TEXT = 'textarea, input:not([type=checkbox], [type=file], [type=color]), [contenteditable]'

const hearing: ((e: KeyboardEvent) => void)[] = []
/** What was opened last hears a key first, and keeps it for itself with stopPropagation: an open tool before the editor around it. */
function hear(e: KeyboardEvent) {
  for (const f of [...hearing].reverse()) if (!e.cancelBubble) f(e)
}

/**
 * Keys that work anywhere on the page. Not while text is being typed, and not while a dialog or a menu is open: then
 * they belong to that. It listens before anything on the page does, so that Escape still finds the dialog open that it closes.
 */
export function useKeys(down: (e: KeyboardEvent) => void, up?: (e: KeyboardEvent) => void) {
  const mine = (e: KeyboardEvent) => {
    if (e.isComposing || (e.target instanceof Element && e.target.closest(TEXT)) || document.querySelector(OVER)) return
    down(e)
  }
  onMounted(() => {
    hearing.push(mine)
    addEventListener('keydown', hear, true) // the same one each time, so it is there once
    if (up) addEventListener('keyup', up, true)
  })
  onBeforeUnmount(() => {
    hearing.splice(hearing.indexOf(mine), 1)
    if (!hearing.length) removeEventListener('keydown', hear, true)
    if (up) removeEventListener('keyup', up, true)
  })
}

/** On a slider the arrow keys belong to the slider. */
export const onSlider = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('[role=slider]')
/** Space presses a button or a switch that has the focus. */
export const onButton = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('button, a, [role=switch], [role=checkbox]')
