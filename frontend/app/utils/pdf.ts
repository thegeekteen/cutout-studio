import type { PDFDocumentProxy } from 'pdfjs-dist'
import { small } from './core/device'

// The pages of a PDF as pictures. PDF.js does the work, in a worker of its own. It is fetched when the first PDF comes.

/** How the pages are drawn. */
export interface Look {
  dpi: number
  background: 'transparent' | 'white'
}

const MOST = 36_000_000 // pixels of one page: A4 and Letter at 600 dpi
const MOST_SMALL = 16_000_000 // phones and iPads draw no more
const LONGEST = 16_000 // browsers draw no longer side
const HEAVIEST = 60 * 1024 * 1024 // the app takes no larger file
const PREVIEW = 360

const most = () => (small() || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? MOST_SMALL : MOST) // an iPad says it is a Mac

export const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

/** How much larger to draw a page of this size, in points of 1/72 inch. */
export const scaleOf = (w: number, h: number, dpi: number, limit = most()) => Math.min(dpi / 72, Math.sqrt(limit / (w * h)), LONGEST / Math.max(w, h))

/** "Report page 03": sorts well, and the number stays when the name is cut to 80 characters later. */
export function pageName(file: string, n: number, count: number): string {
  const name = file.replace(/\.pdf$/i, '').trim().slice(0, 64).trim() || 'PDF'
  return count === 1 ? name : `${name} page ${String(n).padStart(Math.max(2, String(count).length), '0')}`
}

export interface Pdf {
  name: string
  count: number
  /** Of this page, in points of 1/72 inch. */
  size: (n: number) => Promise<[number, number]>
  /** An address of a small picture of this page, see-through where nothing is drawn, until `close`. */
  preview: (n: number) => Promise<string>
  page: (n: number, look: Look) => Promise<File>
  close: () => Promise<void>
}

/** Lets the page breathe between two parts of the work. A timer would wait too long while another tab is in front. */
function soon(go: () => void) {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.close(); go() }
  port2.postMessage(0)
}

async function draw(doc: PDFDocumentProxy, n: number, scale: (w: number, h: number) => number, background: Look['background']): Promise<Blob> {
  const page = await doc.getPage(n)
  const { width, height } = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: scale(width, height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  try {
    // as it would be printed. For the screen it would also stop while another tab is in front.
    const how = { viewport, intent: 'print' }
    // on a canvas of its own choice PDF.js always paints a solid page
    const task = page.render(background === 'white' ? { ...how, canvas } : { ...how, canvas: null, canvasContext: canvas.getContext('2d')!, background: '#0000' })
    task.onContinue = soon
    await task.promise
    const as = (type: string) => new Promise<Blob>((yes, no) => canvas.toBlob((b) => (b ? yes(b) : no(new Error('This page is too large for this device.'))), type, 0.95))
    const png = await as('image/png')
    return png.size > HEAVIEST ? await as(background === 'white' ? 'image/jpeg' : 'image/webp') : png
  } finally {
    canvas.width = canvas.height = 0 // Safari keeps the memory otherwise
    page.cleanup()
  }
}

export async function openPdf(file: File): Promise<Pdf> {
  const name = file.name || 'PDF'
  const [pdfjs, { default: worker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]).catch((e) => { throw new Error(`${name}: what is needed to read a PDF could not be fetched. Check the connection and try again.`, { cause: e }) })
  pdfjs.GlobalWorkerOptions.workerSrc = worker

  // fonts and decoders that some PDFs need; nuxt.config.ts puts them there
  const from = (folder: string) => new URL(`pdf/${folder}/`, document.baseURI).href
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(), cMapUrl: from('cmaps'), standardFontDataUrl: from('standard_fonts'), iccUrl: from('iccs'), wasmUrl: from('wasm'),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  })
  let doc: PDFDocumentProxy
  try {
    doc = await task.promise
    if (!doc.numPages) throw new Error('no pages')
  } catch (e) {
    void task.destroy()
    const locked = (e as Error).name === 'PasswordException'
    throw new Error(`${name}: ${locked ? 'this PDF has a password. Save a copy without one, and add that.' : 'this PDF cannot be read. It may be damaged.'}`, { cause: e })
  }

  // one page at a time: less memory, and they come in order
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const mine = last.then(job)
    last = mine.catch(() => {})
    return mine
  }
  const previews: string[] = []
  let choosing = true
  return {
    name, count: doc.numPages,
    async size(n) {
      const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 })
      return [width, height]
    },
    preview: (n) => inTurn(async () => {
      if (!choosing) return '' // the dialog is closed
      const url = URL.createObjectURL(await draw(doc, n, (w, h) => (doc.numPages === 1 ? 2 : 1) * PREVIEW / Math.max(w, h), 'transparent'))
      previews.push(url)
      return url
    }),
    page(n, { dpi, background }) {
      choosing = false
      return inTurn(async () => {
        const as = pageName(name, n, doc.numPages)
        const picture = await draw(doc, n, (w, h) => scaleOf(w, h, dpi), background).catch((e) => { throw new Error(`${as}: this page could not be drawn.`, { cause: e }) })
        return new File([picture], `${as}.${picture.type.slice(6)}`, { type: picture.type })
      })
    },
    async close() {
      choosing = false
      await last
      previews.forEach((u) => URL.revokeObjectURL(u))
      await task.destroy()
    },
  }
}
