export interface Settings {
  outline: boolean
  outline_mm: number
  color: string
  smooth: number // 0 = follows every bump, 100 = very round
  fill_holes: boolean
  size_in: number | null // null = as large as the page allows
  paper: 'letter' | 'a4'
}

export interface PhotoSettings {
  quality: 1 | 2 | 4 // how many times larger; 1 = as it came
  background: 'keep' | 'remove' | 'color'
  color: string
}

export type Kind = 'sticker' | 'photo'
export type Change = Partial<Settings> | Partial<PhotoSettings>

export interface Project {
  id: string
  name: string
  stickers: number
  photos: number
  sheets: number
  ready: number
  busy: number // still being worked on
  faces: Pick<Picture, 'id' | 'kind' | 'status' | 'revision'>[] // the first few pictures
}

interface Any {
  id: string
  project: string
  name: string
  status: 'queued' | 'processing' | 'ready' | 'failed'
  step: 'enlarging' | 'removing_background' | 'cleaning_edges' | null
  progress: number
  error: string | null
  revision: number
  fresh: boolean // never been ready yet
  input: [number, number] // pixels, as it came
  width_in: number | null
  height_in: number | null
  pieces: number | null
  fits_page: boolean | null
  editor_width: number | null
  editor_height: number | null
  missing: Box[]
  plain_background: boolean
  strokes_count: number
}
export interface Sticker extends Any {
  kind: 'sticker'
  settings: Settings
}
export interface Photo extends Any {
  kind: 'photo'
  settings: PhotoSettings
  output: [number, number]
  see_through: boolean
}
export type Picture = Sticker | Photo

export type Box = [number, number, number, number]

export interface Stroke {
  mode: 'restore' | 'erase'
  smart: boolean
  radius: number
  points: [number, number][]
  box?: Box | null
  area?: boolean // the points go around the area
}

export interface SheetItem {
  id: string
  picture: string
  page: number
  x: number // middle of the sticker, inches from the top left of the printable area
  y: number
  size_in: number
  angle: number // clockwise
  w: number // from here on worked out by the server
  h: number
  touches: boolean
  outside: boolean
  corner: boolean
}

export interface SheetBrief {
  id: string
  project: string
  name: string
  pages: number
  count: number
  revision: number
  pictures: string[]
}

export interface Sheet extends SheetBrief {
  paper: 'letter' | 'a4'
  gap_mm: number
  corners: boolean
  items: SheetItem[]
  page_sizes: { width_in: number; height_in: number }[]
}

export type SheetChange = Partial<Pick<Sheet, 'name' | 'paper' | 'gap_mm' | 'corners' | 'pages' | 'items'>>

export interface Health {
  device: 'gpu' | 'cpu'
  ready: boolean
  message: string | null
}

export interface Listing {
  pictures: Picture[]
  defaults: { sticker: Settings; photo: PhotoSettings }
}

async function call<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> {
  const form = body instanceof FormData
  let r: Response
  try {
    r = await fetch(`/api${path}`, {
      method,
      keepalive, // lets the last change arrive when the tab is being closed
      headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
      body: form ? body : body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('The app is not answering. Is it still running?')
  }
  if (!r.ok) {
    const detail = await r.json().then((d) => d.detail, () => null)
    throw new Error(typeof detail === 'string' ? detail : `Something went wrong (${r.status}).`)
  }
  return r.status === 204 ? (undefined as T) : r.json()
}

export const api = {
  health: () => call<Health>('GET', '/health'),
  projects: () => call<{ projects: Project[] }>('GET', '/projects'),
  newProject: (name: string) => call<Project>('POST', '/projects', { name }),
  renameProject: (id: string, name: string) => call<Project>('PATCH', `/projects/${id}`, { name }),
  removeProject: (id: string) => call<void>('DELETE', `/projects/${id}`),
  duplicate: (id: string) => call<Project>('POST', `/projects/${id}/duplicate`),
  move: (ids: string[], to: string) => call<Project>('POST', `/projects/${to}/move`, { ids }),
  list: (project: string) => call<Listing>('GET', `/pictures?project=${project}`),
  add(file: File, kind: Kind, project: string) {
    const form = new FormData()
    form.append('files', file)
    return call<{ pictures: Picture[]; rejected: { name: string; reason: string }[] }>('POST', `/pictures?project=${project}&kind=${kind}`, form)
  },
  change: (id: string, body: { settings?: Change; name?: string; nothing_missing?: true }) => call<Picture>('PATCH', `/pictures/${id}`, body),
  changeSome: (project: string, kind: Kind, ids: string[], settings: Change) => call<Listing>('PATCH', '/settings', { project, kind, ids, settings }),
  makeSticker: (id: string) => call<Picture>('POST', `/pictures/${id}/sticker`),
  remove: (ids: string[]) => call<void>('POST', '/pictures/remove', { ids }),
  sheets: (project: string) => call<{ sheets: SheetBrief[] }>('GET', `/sheets?project=${project}`),
  sheet: (id: string) => call<Sheet>('GET', `/sheets/${id}`),
  newSheet: (project: string, ids: string[], paper: string) => call<Sheet>('POST', '/sheets', { project, ids, paper }),
  changeSheet: (id: string, body: SheetChange, keepalive = false) => call<Sheet>('PATCH', `/sheets/${id}`, body, keepalive),
  addToSheet: (id: string, ids: string[], size_in: number) => call<Sheet>('POST', `/sheets/${id}/add`, { ids, size_in }),
  arrange: (id: string, mode: 'keep' | 'size' | 'fit', size_in: number) => call<Sheet>('POST', `/sheets/${id}/arrange`, { mode, size_in }),
  removeSheet: (id: string) => call<void>('DELETE', `/sheets/${id}`),
  retry: (id: string) => call<Picture>('POST', `/pictures/${id}/retry`),
  strokes: (id: string) => call<{ strokes: Stroke[] }>('GET', `/pictures/${id}/strokes`),
  paint: (id: string, strokes: Stroke[]) => call<Picture>('PUT', `/pictures/${id}/strokes`, { strokes }),
}

type Shown = Pick<Picture, 'id' | 'revision'>
export const image = (p: Shown, kind: 'thumb' | 'preview' | 'source' | 'base' | 'smart') =>
  `/api/pictures/${p.id}/${kind}.png?v=${p.revision}`
/** A finished photo, at most this many pixels long. */
export const look = (p: Shown, most: number) => `/api/pictures/${p.id}/look.webp?most=${most}&v=${p.revision}`
