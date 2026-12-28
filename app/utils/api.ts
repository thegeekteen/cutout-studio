import type { Answer, Call, Cancel } from './core/core.worker'
import type { Pixels, Plane } from './core/pixels'
import type { Box, Change, Extra, Frame, Health, Kind, Listing, Mark, Options, Patch, Picture, Project, Sections, Sheet, SheetBrief, SheetChange, Stroke } from '../types'

// Everything is done in a worker, so the page stays quick. This is the page's side of it.

let worker: Worker | null = null
let next = 1
const waiting = new Map<number, { yes: (v: never) => void; no: (e: Error) => void; over: Promise<unknown>; step?: (f: number) => void }>()
const ELSEWHERE = 'Cutout Studio is open in another tab.'

/** Only one tab at a time may do this: two would overwrite each other's work. */
export function startWork() {
  worker ??= new Worker(new URL(`./core/core.worker.ts`, import.meta.url), { type: 'module', name: 'core' })
  worker.postMessage(new URLSearchParams(location.search).has('processor') ? 'processor' : 'begin')
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    const w = waiting.get(data.id)
    if (!w) return
    if ('step' in data) return w.step?.(data.step)
    waiting.delete(data.id)
    if ('error' in data) w.no(new Error(data.error))
    else w.yes(data.done as never)
  }
  worker.onerror = (e) => noAnswer(`Something went wrong. Reload the page to go on. (${e.message || 'the app stopped'})`)
}
function noAnswer(why: string) {
  for (const w of waiting.values()) w.no(new Error(why))
  waiting.clear()
}
export function stopWork() {
  worker?.terminate()
  worker = null
  noAnswer(ELSEWHERE) // whoever still waits would wait for ever
}

/** Comes back when every change is saved, also the ones that follow from these. Not for ever, and not for files that are being made. */
export async function workDone(most = 8000) {
  const late = new Promise<true>((r) => setTimeout(r, most, true))
  for (;;) {
    const open = [...waiting.values()].filter((w) => !w.step).map((w) => w.over)
    if (!open.length || (await Promise.race([Promise.all(open), late])) === true) return
    // what comes next is asked for right after an answer; a timer would take a second in a tab that is not looked at
    await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })
  }
}

/** Vue's reactive objects cannot be sent to a worker. Files and arrays of numbers can. */
const plain = (v: unknown): unknown =>
  v instanceof Blob || ArrayBuffer.isView(v) || v === null || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(plain) : Object.fromEntries(Object.entries(v).map(([k, w]) => [k, plain(w)]))

/** How far something is, 0 to 1. */
export type Step = (f: number) => void

/** For something that takes long: hears how far it is, and can stop it. */
export interface Progress { step?: Step; stop?: AbortSignal }

/** With `step`, the method in the worker gets one too, after its other arguments. */
function call<T>(method: string, args: unknown[] = [], { step, stop }: Progress = {}): Promise<T> {
  return new Promise<T>((yes, no) => {
    if (!worker) return no(new Error(ELSEWHERE))
    const id = next++
    let end = () => {}
    const over = new Promise<void>((r) => { end = r })
    waiting.set(id, { yes: (v) => { yes(v); end() }, no: (e) => { no(e); end() }, over, step })
    worker.postMessage({ id, method, args: args.map(plain), steps: !!step } satisfies Call)
    stop?.addEventListener('abort', () => {
      if (!waiting.delete(id)) return
      worker?.postMessage({ cancel: id } satisfies Cancel)
      no(new Error('Cancelled.'))
    }, { once: true })
  })
}

/** A finished file goes to the user's downloads. A desktop or phone app would do this its own way. */
async function save(made: Promise<{ name: string; data: Blob }>) {
  const { name, data } = await made
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export const api = {
  health: () => call<Health>('health'),
  options: () => call<Options>('options'),
  choose: (o: Options) => call<Options>('choose', [o]),
  room: () => call<{ used: number; free: number; kept: boolean }>('room'),
  projects: () => call<Project[]>('listProjects'),
  newProject: (name: string) => call<Project>('newProject', [name]),
  renameProject: (id: string, name: string) => call<Project>('renameProject', [id, name]),
  removeProject: (id: string) => call<void>('removeProject', [id]),
  duplicate: (id: string) => call<Project>('duplicate', [id]),
  move: (ids: string[], to: string) => call<Project>('move', [ids, to]),
  list: (project: string) => call<Listing>('list', [project]),
  add: (file: File, kind: Kind, project: string, start: Change) => call<{ pictures: Picture[]; rejected: { name: string; reason: string }[] }>('add', [file, file.name || 'picture', kind, project, start]),
  change: (id: string, body: { settings?: Change; frame?: Frame | null; name?: string; nothing_missing?: true; not_missing?: Box }) => call<Picture>('change', [id, body]),
  changeSome: (project: string, kind: Kind, ids: string[], settings: Change) => call<Listing>('changeSome', [project, kind, ids, settings]),
  autoLight: (ids: string[]) => call<Picture[]>('autoLight', [ids]),
  setBack: (ids: string[], from: Blob | string) => call<Picture[]>('setBack', [ids, from]),
  makeSticker: (id: string) => call<Picture>('makeSticker', [id]),
  remove: (ids: string[]) => call<void>('remove', [ids]),
  retry: (id: string) => call<Picture>('retry', [id]),
  again: (ids: string[]) => call<void>('again', [ids]),
  strokes: (id: string) => call<{ strokes: Stroke[] }>('strokes', [id]),
  paint: (id: string, strokes: Stroke[]) => call<Picture>('paint', [id, strokes]),
  extras: (id: string) => call<Extra[]>('extras', [id]),
  setExtras: (id: string, extras: Extra[]) => call<Picture>('setExtras', [id, extras]),
  heal: (p: Pixels, hole: Plane) => call<Pixels>('heal', [p, hole]),
  marksIn: (p: Pixels, area: Mark, more: number) => call<Mark[]>('marksIn', [p, area, more]),
  marksLike: (p: Pixels, sample: Mark, more: number) => call<{ marks: Mark[]; all: number }>('marksLike', [p, sample, more]),
  touch: (id: string, patches: Patch[] | null) => call<Picture>('touch', [id, patches]),
  sections: (id: string, lines: [number, number][][]) => call<Sections>('sections', [id, lines]),
  split: (id: string, revision: number, lines: [number, number][][], groups: number[][]) =>
    call<{ pictures: Picture[]; rejected: { name: string; reason: string }[] }>('split', [id, revision, lines, groups]),
  sheets: (project: string) => call<SheetBrief[]>('listSheets', [project]),
  sheet: (id: string) => call<Sheet>('sheet', [id]),
  newSheet: (project: string, ids: string[], paper: string) => call<Sheet>('newSheet', [project, ids, paper]),
  changeSheet: (id: string, body: SheetChange) => call<Sheet>('changeSheet', [id, body]),
  addToSheet: (id: string, ids: string[], size_in: number) => call<Sheet>('addToSheet', [id, ids, size_in]),
  arrange: (id: string, mode: 'keep' | 'size' | 'fit', size_in: number) => call<Sheet>('arrange', [id, mode, size_in]),
  removeSheet: (id: string) => call<void>('removeSheet', [id]),

  download: (id: string, w: Progress) => save(call('download', [id], w)),
  cutLine: (id: string, w: Progress) => save(call('cutLine', [id], w)),
  downloadSome: (project: string, kind: Kind, svg: boolean, ids: string[] | null, w: Progress) => save(call('downloadSome', [project, kind, svg, ids], w)),
  downloadSheet: (id: string, svg: boolean, w: Progress) => save(call('downloadSheet', [id, svg], w)),
  downloadProject: (id: string, svg: boolean, w: Progress) => save(call('downloadProject', [id, svg], w)),
  saveBackup: (w: Progress) => save(call('saveBackup', [], w)),
  openBackup: (zip: Blob, step: Step) => call<number>('openBackup', [zip], { step }),
}

// ---------- pictures to look at ----------

type Shown = Pick<Picture, 'id' | 'revision'>
/** The names of pictures, for Pic.vue. A new revision is a new name. */
export const image = (p: Shown, kind: 'thumb' | 'before' | 'input' | 'preview' | 'source' | 'base' | 'smart') => `${kind}/${p.id}/${kind === 'before' ? 0 : p.revision}`
/** A finished photo, at most this many pixels long. */
export const look = (p: Shown, most: number) => `look/${p.id}/${p.revision}/${most}`
/** The same without its crop. */
export const uncropped = (p: Shown, most: number) => `whole/${p.id}/${p.revision}/${most}`
/** The same without its light and what is behind it. */
export const bare = (p: Shown, most: number) => `bare/${p.id}/${p.revision}/${most}`
export const ground = (p: Shown, most: number) => `ground/${p.id}/${p.revision}/${most}`
/** The finished one without text and drawings. */
export const clean = (p: Shown, most: number) => `clean/${p.id}/${p.revision}/${most}`
/** A finished sticker at one size, for a sheet. */
export const stickerAt = (p: Shown, size: number) => `sticker/${p.id}/${p.revision}/${size}`
export const sheetImage = (s: Pick<SheetBrief, 'id' | 'revision'>) => `sheet/${s.id}/${s.revision}`

const kept = new Map<string, { url: Promise<string>; users: number; timer: number }>()
/** Something the browser can show. Say `letGo` when it is off the screen. */
export function hold(name: string): Promise<string> {
  let k = kept.get(name)
  if (!k) {
    const [what, id, , size] = name.split('/')
    const url = call<Blob>('view', [what, id, Number(size ?? 0)]).then((b) => URL.createObjectURL(b))
    k = { url, users: 0, timer: 0 }
    kept.set(name, k)
    url.catch(() => kept.delete(name))
  }
  clearTimeout(k.timer)
  k.users++
  return k.url
}
export function letGo(name: string) {
  const k = kept.get(name)
  if (!k || --k.users > 0) return
  k.timer = window.setTimeout(() => {
    kept.delete(name)
    k.url.then((u) => URL.revokeObjectURL(u), () => {})
  }, 20_000)
}
