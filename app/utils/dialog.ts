/** For a dialog: it starts at what is marked with `autofocus`, not at its first button. */
export const startAtMarked = {
  onOpenAutoFocus(e: Event) {
    const marked = e.target instanceof HTMLElement && e.target.querySelector<HTMLElement>('[autofocus]')
    if (!marked) return
    e.preventDefault()
    marked.focus()
  },
}
