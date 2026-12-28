const open = ref(false) // on small screens, where it slides in
const folded = ref(localStorage.getItem('menu') === 'folded')
watch(folded, (f) => localStorage.setItem('menu', f ? 'folded' : ''))

/** The menu at the side. */
export const useMenu = () => ({ open, folded })
