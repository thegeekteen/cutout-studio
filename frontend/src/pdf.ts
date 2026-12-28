import type { PDFDocumentProxy } from 'pdfjs-dist'

// The pages of a PDF as pictures. PDF.js does the work, in a worker of its own. It is fetched when the first PDF comes.

const DPI = 300
const MOST = 16_000_000 // pixels of one page: phones draw no more
const LONGEST = 16_000 // browsers draw no longer side
const PREVIEW = 360

export const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

/** How much larger to draw a page of this size, in points of 1/72 inch. */
export const scaleOf = (w: number, h: number) => Math.min(DPI / 72, Math.sqrt(MOST / (w * h)), LONGEST / Math.max(w, h))

/** "Report page 03": sorts well, and the number stays when the name is cut to 80 characters later. */
export function pageName(file: string, n: number, count: number): string {
  const name = file.replace(/\.pdf$/i, '').trim().slice(0, 64).trim() || 'PDF'
  return count === 1 ? name : `${name} page ${String(n).padStart(Math.max(2, String(count).length), '0')}`
}

export interface Pdf {
  name: string
  count: number
  /** An address of a small picture of this page, until `close`. */
  preview: (n: number) => Promise<string>
  page: (n: number) => Promise<File>
  close: () => Promise<void>
}

async function draw(doc: PDFDocumentProxy, n: number, scale: (w: number, h: number) => number, type: string): Promise<Blob> {
  const page = await doc.getPage(n)
  const { width, height } = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: scale(width, height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  try {
    // as it would be printed. For the screen it would also stop while another tab is in front.
    await page.render({ canvas, viewport, intent: 'print' }).promise
    return await new Promise<Blob>((yes, no) => canvas.toBlob((b) => (b ? yes(b) : no(new Error('This page is too large for this device.'))), type, 0.8))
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

  // fonts and decoders that some PDFs need; vite.config.ts puts them there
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
    preview: (n) => inTurn(async () => {
      if (!choosing) return '' // the dialog is closed
      const url = URL.createObjectURL(await draw(doc, n, (w, h) => PREVIEW / Math.max(w, h), 'image/jpeg'))
      previews.push(url)
      return url
    }),
    page(n) {
      choosing = false
      return inTurn(async () => {
        const as = pageName(name, n, doc.numPages)
        const png = await draw(doc, n, scaleOf, 'image/png').catch((e) => { throw new Error(`${as}: this page could not be drawn.`, { cause: e }) })
        return new File([png], `${as}.png`, { type: 'image/png' })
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
