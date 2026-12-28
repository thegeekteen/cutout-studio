
/** The settings of one or several pictures as one. `undefined` = they differ. */
function common<S extends object>(all: S[]): Partial<S> {
  const out = { ...all[0] } as S
  for (const s of all) for (const k of Object.keys(out) as (keyof S)[]) if (s[k] !== out[k]) out[k] = undefined as S[keyof S]
  return out
}

let panels = 0

/** What a settings panel does: shows changes at once, and sends them on after a short wait. */
export function usePanel<S extends object>(
  props: { settings: S[]; ids: string[] }, send: (change: Partial<S>, ids: string[]) => void, shown: () => void = () => {},
) {
  const mine = reactive({ ...common(props.settings) }) as Partial<S>
  let unsent: Partial<S> = {}
  let whose = props.ids
  let timer = 0
  const { unsaved } = useStudio()
  const name = `panel ${++panels}`

  function flush() {
    clearTimeout(timer)
    if (Object.keys(unsent).length) send(unsent, whose)
    unsent = {}
    unsaved.delete(name)
  }
  function set(change: Partial<S>, wait = 0) {
    whose = props.ids // a change belongs to what was ticked when it was made
    Object.assign(mine, change)
    Object.assign(unsent, change)
    unsaved.add(name)
    clearTimeout(timer)
    timer = window.setTimeout(flush, wait)
  }
  // What the server says wins, except for what is still being changed here. Compared by content: a mere
  // redraw must not bring back the old value while a change is on its way.
  watch([() => JSON.stringify(common(props.settings)), () => props.ids.join()], ([, ids], [, before]) => {
    if (ids !== before) flush()
    Object.assign(mine, common(props.settings), unsent)
    shown()
  })
  onBeforeUnmount(flush)
  return { mine, set, flush }
}
