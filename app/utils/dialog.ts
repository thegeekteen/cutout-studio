// How every dialog behaves: for the `content` of UModal and USlideover.

// what had the focus on the page itself; a menu item that opened a dialog is gone when the dialog closes
let back: Element | null = null
const OVER = '[role=dialog][data-state], [role=alertdialog], [role=menu]'
addEventListener('focusin', ({ target }) => { if (target instanceof Element && !target.closest(OVER)) back = target })

type Outside = CustomEvent<{ originalEvent: Event }>
const inMessages = (e: Outside) => e.detail.originalEvent.target instanceof Element && !!e.detail.originalEvent.target.closest('[data-messages]')

export const dialog = {
  /** Messages lie over it and can be used: that is not a click next to it. */
  onPointerDownOutside(e: Outside) { if (inMessages(e)) e.preventDefault() },
  onCloseAutoFocus() {
    // after it has tried to give the focus back by itself
    setTimeout(() => { if (document.activeElement === document.body && back instanceof HTMLElement) back.focus({ preventScroll: true }) }, 30)
  },
}

/** It starts at what is marked with `autofocus`, not at its first button. */
export const startAtMarked = {
  ...dialog,
  onOpenAutoFocus(e: Event) {
    const marked = e.target instanceof HTMLElement && e.target.querySelector<HTMLElement>('[autofocus]')
    if (!marked) return
    e.preventDefault()
    marked.focus()
  },
}
/** The same, but only its buttons and Escape close it: a slip of the mouse would lose what was chosen in it. */
export const staysOpen = { ...startAtMarked, onPointerDownOutside: (e: Outside) => e.preventDefault() }
