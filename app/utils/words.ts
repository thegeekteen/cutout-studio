/** The two tabs of a project. */
export const VIEWS = { sticker: 'Stickers', photo: 'Photos' }

const some = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : [])
export const contents = (q: Project) => [...some(q.stickers, 'sticker'), ...some(q.sheets, 'sheet'), ...some(q.photos, 'photo')].join(', ')

export const steps = { enlarging: 'Enlarging', removing_background: 'Removing background', cleaning_edges: 'Cleaning edges' }
export const PAPER = { letter: 'Letter', a4: 'A4' }

export const pixels = ([w, h]: [number, number]) => `${w} × ${h} px`
/** How many times larger a photo really gets: large ones stop at a limit. */
export const growth = (p: Photo) => Math.round((p.whole[0] / p.input[0]) * 10) / 10

/** What is done to a photo, in a few words. */
export function doneTo(p: Photo): string {
  const times = growth(p)
  const more = times === 1 ? 'Original quality' : times < p.settings.quality ? 'Better quality' : `${p.settings.quality}× quality`
  return more + { keep: '', remove: ', no background', color: ', plain background', blur: ', blurred background', picture: ', new background' }[p.settings.background]
}

export function warnings(p: Picture): string[] {
  if (p.status !== 'ready' || p.kind === 'photo') return []
  const w: string[] = []
  if (p.width_in === null) w.push('Everything is erased')
  if (p.fits_page === false) w.push(`Too big for ${PAPER[p.settings.paper]}`)
  if ((p.pieces ?? 0) > 1) w.push(`Cuts as ${p.pieces} pieces`)
  return w
}
