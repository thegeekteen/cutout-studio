/** A picture in memory: 8 bits, 4 channels, colours not premultiplied. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

export type Size = [width: number, height: number]
