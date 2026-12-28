/** The colour schemes, by the names they have in assets/css/schemes.css. */
export const SCHEMES = { mat: 'Cutting mat', graphite: 'Graphite', midnight: 'Midnight', plum: 'Plum', clay: 'Clay', berry: 'Berry' }
export type Scheme = keyof typeof SCHEMES

const saved = localStorage.getItem('scheme') ?? ''
const scheme = ref<Scheme>(saved in SCHEMES ? (saved as Scheme) : 'mat')

/** Light or dark, and the colours. */
export function useAppearance() {
  const mode = useColorMode()
  const bar = () => {
    document.documentElement.dataset.scheme = scheme.value
    // the browser's own bar around the page, on phones
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--panel').trim())
  }
  watch([scheme, () => mode.value], () => {
    localStorage.setItem('scheme', scheme.value)
    void nextTick(bar)
  }, { immediate: true })
  return { mode, scheme }
}
