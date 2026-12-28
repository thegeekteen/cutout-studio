import figtree from '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?url'
import anton from '@fontsource/anton/files/anton-latin-400-normal.woff2?url'
import serif from '@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2?url'
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url'
import type { Font } from '../../types'

// The fonts for text on photos. They come with the app, so that a photo looks the same on every device.
// Letters they do not have, and emoji, come from the device.

const FILES: Record<Font, string> = { plain: figtree, script: pacifico, poster: anton, serif }
const WEIGHT: Record<Font, number> = { plain: 750, script: 400, poster: 400, serif: 400 }
export const css = (f: Font, size: number) => `${WEIGHT[f]} ${size}px "Cutout ${f}", ${f === 'serif' ? 'serif' : f === 'script' ? 'cursive' : 'sans-serif'}`

let loading: Promise<unknown> | null = null
/** Works on the page and in a worker. Without a font, the text is still there in another one. */
export function fonts(): Promise<unknown> {
  const all = (globalThis as { document?: Document }).document?.fonts ?? (globalThis as unknown as { fonts: FontFaceSet }).fonts
  return (loading ??= Promise.allSettled((Object.keys(FILES) as Font[]).map(async (f) => {
    const face = new FontFace(`Cutout ${f}`, `url(${FILES[f]})`, { weight: f === 'plain' ? '300 900' : '400' })
    all.add(face)
    await face.load()
  })))
}
