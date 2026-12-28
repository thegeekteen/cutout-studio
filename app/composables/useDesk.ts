import type { Ref } from 'vue'

/** What an open tool tells the top of the editor: undo and redo, and whether its changes are kept. */
export interface Desk {
  undo?: () => void
  redo?: () => void
  canUndo?: Readonly<Ref<boolean>>
  canRedo?: Readonly<Ref<boolean>>
  /** '' = everything is kept. */
  saving?: Readonly<Ref<'' | 'waiting' | 'busy' | 'failed'>>
  /** Tries again after `failed`. */
  save?: () => unknown
}
const desk = shallowRef<Desk | null>(null)

/** For a tool: these belong to it as long as it is on the screen. */
export function useDesk(mine: Desk) {
  onMounted(() => { desk.value = mine })
  onBeforeUnmount(() => { if (desk.value === mine) desk.value = null })
}
/** For the top of the editor. */
export const useOpenDesk = () => desk
