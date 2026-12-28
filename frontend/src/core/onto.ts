import type { Pixels } from './pixels'

/** Puts something behind a see-through picture: a colour, or another picture of the same size. */
export function onto(p: Pixels, ground: Pixels | [number, number, number]): Pixels {
  const flat = Array.isArray(ground)
  const [data, under] = [p.data, flat ? ground : ground.data]
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!
    if (a === 255) continue
    const o = flat ? 0 : i
    data[i] = (data[i]! * a + under[o]! * (255 - a)) / 255 + 0.5
    data[i + 1] = (data[i + 1]! * a + under[o + 1]! * (255 - a)) / 255 + 0.5
    data[i + 2] = (data[i + 2]! * a + under[o + 2]! * (255 - a)) / 255 + 0.5
    data[i + 3] = 255
  }
  return p
}
