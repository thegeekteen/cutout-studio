const open = ref(false) // on small screens, where it slides in
const folded = ref(localStorage.getItem('menu') === 'folded')
watch(folded, (f) => localStorage.setItem('menu', f ? 'folded' : ''))
matchMedia('(min-width: 64rem)').addEventListener('change', (e) => { if (e.matches) open.value = false }) // it is always there then

/** The menu at the side. */
export const useMenu = () => ({ open, folded })
