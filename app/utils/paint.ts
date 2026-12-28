import type { Stroke } from '../types'
import { hold, letGo } from './api'
import type { Pixels } from './core/pixels'

export interface Layers {
  source: HTMLImageElement
  base: HTMLImageElement
  smart: HTMLImageElement
}

export function newCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** The same brush as in core/imaging.ts, drawn in the browser so that it feels instant. */
export class Painter {
  readonly out: HTMLCanvasElement // cutout with all strokes
  private done: HTMLCanvasElement // the same without the stroke being painted
  private mask: HTMLCanvasElement

  constructor(private layers: Layers) {
    const { naturalWidth: w, naturalHeight: h } = layers.base
    this.out = newCanvas(w, h)
    this.done = newCanvas(w, h)
    this.mask = newCanvas(w, h)
  }

  replay(strokes: Stroke[]) {
    const d = this.done.getContext('2d')!
    d.clearRect(0, 0, this.done.width, this.done.height)
    d.drawImage(this.layers.base, 0, 0)
    for (const s of strokes) {
      this.show(s)
      this.commit()
    }
    copy(this.done, this.out)
  }

  /** Draw an unfinished stroke over what is already there. */
  show(s: Stroke) {
    const m = this.mask.getContext('2d')!
    m.globalCompositeOperation = 'source-over'
    m.clearRect(0, 0, this.mask.width, this.mask.height)
    if (s.box) {
      const [x0, y0, x1, y1] = s.box
      m.fillRect(x0, y0, x1 - x0, y1 - y0)
    } else if (s.area) {
      m.beginPath()
      s.points.forEach(([x, y], i) => (i ? m.lineTo(x, y) : m.moveTo(x, y)))
      m.fill('evenodd')
    } else {
      m.lineCap = m.lineJoin = 'round'
      m.lineWidth = s.radius * 2
      m.beginPath()
      s.points.forEach(([x, y], i) => (i ? m.lineTo(x, y) : m.moveTo(x, y)))
      if (s.points.length === 1) m.lineTo(s.points[0]![0] + 0.01, s.points[0]![1])
      m.stroke()
    }
    if (s.mode === 'restore') {
      m.globalCompositeOperation = 'source-in'
      m.drawImage(s.smart ? this.layers.smart : this.layers.source, 0, 0)
    }
    copy(this.done, this.out)
    const o = this.out.getContext('2d')!
    o.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over'
    o.drawImage(this.mask, 0, 0)
    o.globalCompositeOperation = 'source-over'
  }

  commit() {
    copy(this.out, this.done)
  }
}

function copy(from: HTMLCanvasElement, to: HTMLCanvasElement) {
  const c = to.getContext('2d')!
  c.globalCompositeOperation = 'copy'
  c.drawImage(from, 0, 0)
  c.globalCompositeOperation = 'source-over'
}

/** A picture by its name in api.ts. */
export async function loadPicture(name: string): Promise<HTMLImageElement> {
  try {
    const i = new Image()
    i.src = await hold(name)
    await i.decode()
    return i
  } catch (e) {
    throw new Error('Could not load the picture for editing.', { cause: e })
  } finally {
    letGo(name)
  }
}

/** The pixels of a picture from the app's storage, at another size if asked. */
export async function pixelsOf(name: string, w?: number, h?: number): Promise<Pixels> {
  const i = await loadPicture(name)
  const c = newCanvas(w ?? i.naturalWidth, h ?? i.naturalHeight)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(i, 0, 0, c.width, c.height)
  const { width, height, data } = g.getImageData(0, 0, c.width, c.height)
  return { width, height, data } // a plain object: copies of an ImageData lose its size
}
