import type { Component } from 'vue'

export interface Settings {
  outline: boolean
  outline_mm: number
  color: string
  smooth: number // 0 = follows every bump, 100 = very round
  fill_holes: boolean
  size_in: number | null // null = as large as the page allows
  paper: 'letter' | 'a4'
}

export type LookName = 'none' | 'vivid' | 'sunny' | 'cool' | 'faded' | 'mono' | 'old' | 'drama'
/** All from -100 to 100, and 0 changes nothing. */
export interface Light {
  light: number
  contrast: number
  shadows: number
  highlights: number
  vivid: number // -100 = black and white
  warm: number
  edges: number // from 0: darker corners
  look: LookName
}

export interface PhotoSettings extends Light {
  quality: 1 | 2 | 4 // how many times larger; 1 = as it came
  background: 'keep' | 'remove' | 'color' | 'blur' | 'picture'
  color: string
  blur: number // how much, 1 to 100
  border: number // in percent of the short side
  border_color: string
  round: number // the corners, 0 to 100
  format: 'auto' | 'jpg' | 'png' | 'webp'
  size_px: number | null // the long side is at most this; null = as large as it is
}

/** What is kept of a photo. It is flipped first, then turned, then made straight around its middle. */
export interface Frame {
  flip: boolean // left and right
  turn: 0 | 1 | 2 | 3 // quarter turns clockwise
  tilt: number // degrees clockwise
  box: Box // in parts of the turned photo, 0 to 1
}

export type Font = 'plain' | 'script' | 'poster' | 'serif'
/** Text on a photo. Places and sizes are in pixels of the photo as it came. */
export interface TextItem {
  kind: 'text'
  text: string
  at: [number, number] // its middle
  size: number
  angle: number // clockwise, on the finished photo
  color: string
  font: Font
  style: 'plain' | 'outline' | 'box'
}
/** Something drawn. All but the pen and the marker go from the first point to the last. */
export interface DrawnItem {
  kind: 'pen' | 'marker' | 'line' | 'arrow' | 'box' | 'oval' | 'hide'
  points: [number, number][]
  width: number
  color: string
}
export type Extra = TextItem | DrawnItem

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
  added: number // when: the order of the list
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
  touched: boolean // differs from how it came
}
export interface Sticker extends Any {
  kind: 'sticker'
  settings: Settings
}
export interface Photo extends Any {
  kind: 'photo'
  settings: PhotoSettings
  frame: Frame | null // null = all of it
  extras_count: number // text and drawings
  back: boolean // has a picture to put behind it
  whole: [number, number] // pixels at this quality, before cropping
  output: [number, number] // of the finished file
  edge: number // pixels of border in that
  ends: 'jpg' | 'png' | 'webp'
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

/** A small spot in a picture: which pixels in its box belong to it. */
export interface Mark {
  box: Box // whole pixels of the picture as it came
  d: Uint8Array // 0 for those that do not
}

/** A spot that was filled: a mark, and red green blue alpha for its box. Alpha is not used. */
export interface Patch extends Mark {
  data: Uint8Array | Uint8ClampedArray
}

/** One of several subjects in a picture. Its number is its place in the list, from 1. */
export interface Section {
  box: Box // in pixels of the editor
  area: number
  on: boolean // large enough to be a sticker, or drawn
}
export interface Sections {
  revision: number // of the picture they were found in
  parts: Section[]
  map: { w: number; h: number; d: Uint8Array } // the number of the part at each pixel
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
  card: string // its name
  ready: boolean
  message: string | null
}

/** Which models do the work. */
export interface Options {
  enlarger: 'small' | 'heavy'
  background: 'precise' | 'light'
}

export interface Listing {
  pictures: Picture[]
  defaults: { sticker: Settings; photo: PhotoSettings }
}

/** One of several things to choose from. */
export interface Choice<T = string> {
  value: T
  label: string
  icon?: Component
  title?: string
  disabled?: boolean
}
/** A tool of an editor, such as a brush. */
export interface Tool<T extends string = string> {
  id: T
  name: string
  icon: Component
  about?: string
}
/** A tab of an editor. */
export interface EditorTab {
  id: string
  label: string
  icon: Component
  disabled?: boolean
  dot?: string // something needs a look there: says what
  title?: string
}
