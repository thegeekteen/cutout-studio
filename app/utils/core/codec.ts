import { bytes, Refused } from './files'
import type { Pixels } from './pixels'
import { decode, encode } from './png'

// Pictures in and out of files. JPG and WebP are done by the browser.

const canvas = (p: Pixels) => {
  const c = new OffscreenCanvas(p.width, p.height)
  const g = c.getContext('2d')
  if (!g) throw new Refused('This picture is too large for this device.')
  g.putImageData(new ImageData(new Uint8ClampedArray(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.length), p.width, p.height), 0, 0)
  return c
}

export async function read(b: Blob): Promise<Pixels> {
  const own = await decode(await bytes(b))
  if (own) return own
  const i = await createImageBitmap(b) // turns photos the right way up
  const g = new OffscreenCanvas(i.width, i.height).getContext('2d', { willReadFrequently: true })
  if (!g) throw new Refused('This picture is too large for this device.')
  g.drawImage(i, 0, 0)
  i.close()
  const { width, height, data } = g.getImageData(0, 0, g.canvas.width, g.canvas.height)
  return { width, height, data }
}

const lossy = async (p: Pixels, type: string, quality: number) => {
  if (typeof OffscreenCanvas === 'undefined') return encode(p) // in the tests
  return canvas(p).convertToBlob({ type, quality })
}
export const jpeg = (p: Pixels) => lossy(p, 'image/jpeg', 0.95)
export const webp = (p: Pixels) => lossy(p, 'image/webp', 0.95)
/** Quick and small, only for looking at. */
export const view = (p: Pixels) => lossy(p, 'image/webp', 0.9)
