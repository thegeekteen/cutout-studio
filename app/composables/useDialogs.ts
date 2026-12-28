// What the app asks the user. Each is a dialog in components/dialog; only one is open at a time.

interface Question { title: string; text: string; yes: string; no: string; images?: string[]; calm?: boolean }
const question = ref<Question | null>(null)
let settle: (yes: boolean) => void = () => {}
function ask(q: Question) {
  settle(false)
  question.value = q
  return new Promise<boolean>((done) => (settle = done))
}

function answer(yes: boolean) {
  question.value = null
  settle(yes)
}

/** The dialog for a new project is open, perhaps with files that go in there. */
const naming = ref<{ files: File[] } | null>(null)

/** The dialog that asks where these pictures go. */
const moving = ref<Picture[] | null>(null)

/** The dialog that asks which pages of a PDF to add, and how to draw them. */
const picking = shallowRef<{ pdf: Pdf; kind: Kind } | null>(null)

export interface PageChoice { pages: number[]; look: Look }
let settlePages: (answer?: PageChoice) => void = () => {}
/** Without an answer: none of them. */
function answerPages(answer?: PageChoice) {
  picking.value = null
  settlePages(answer)
}

function askPages(pdf: Pdf, kind: Kind) {
  picking.value = { pdf, kind }
  return new Promise<PageChoice | undefined>((done) => (settlePages = done))
}

/** The settings of the app are open at this part of them. */
export type AppPart = 'look' | 'speed' | 'files' | 'backup'
const settings = ref<AppPart | null>(null)

const all = {
  settings, question, ask, answer, naming, moving, picking, answerPages, askPages,
}
export const useDialogs = () => all
