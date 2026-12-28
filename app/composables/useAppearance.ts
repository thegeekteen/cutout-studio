/** The colour schemes, by the names they have in assets/css/schemes.css. */
export const SCHEMES = { mat: 'Cutting mat', graphite: 'Graphite', midnight: 'Midnight', plum: 'Plum', clay: 'Clay', berry: 'Berry' }
export type Scheme = keyof typeof SCHEMES

const saved = localStorage.getItem('scheme') ?? ''
const scheme = ref<Scheme>(saved in SCHEMES ? (saved as Scheme) : 'mat')
watch(scheme, (s) => {
  localStorage.setItem('scheme', s)
  document.documentElement.dataset.scheme = s
}, { immediate: true })

/** Light or dark, and the colours. */
export function useAppearance() {
  const mode = useColorMode()
  return { mode, scheme }
}

/** The browser's own bar around the page, on phones, gets the colour of the page. */
export function useBarColour() {
  const { mode } = useAppearance()
  const colour = ref('')
  watch([scheme, () => mode.value], async () => {
    await nextTick() // the page has the new colours then
    colour.value = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim()
  }, { immediate: true, flush: 'post' })
  useHead({ meta: [{ name: 'theme-color', content: colour }] })
}
