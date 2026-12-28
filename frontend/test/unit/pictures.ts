import { readFile } from 'node:fs/promises'
import type { Pixels, Plane } from '../../app/utils/core/pixels'
import { decode } from '../../app/utils/core/png'

export const golden = async (name: string): Promise<Pixels> =>
  (await decode(new Uint8Array(await readFile(new URL(`./golden/${name}.png`, import.meta.url)))))!
export const grey = (p: Pixels): Plane => ({ w: p.width, h: p.height, d: Uint8Array.from({ length: p.width * p.height }, (_, i) => p.data[i * 4]!) })

/** How two pictures differ: share of pixels on the other side of the edge, and the average difference in colour where both are visible. */
export function differ(a: Pixels, b: Pixels) {
  if (a.width !== b.width || a.height !== b.height) return { edge: 1, colour: 255, size: `${a.width}x${a.height}, ${b.width}x${b.height}` }
  let [edge, sum, n] = [0, 0, 0]
  for (let i = 0; i < a.data.length; i += 4) {
    edge += +(a.data[i + 3]! > 127 !== b.data[i + 3]! > 127)
    if (a.data[i + 3]! < 26 || b.data[i + 3]! < 26) continue
    n++
    for (let c = 0; c < 3; c++) sum += Math.abs(a.data[i + c]! - b.data[i + c]!) / 3
  }
  return { edge: edge / (a.width * a.height), colour: sum / Math.max(n, 1) }
}
