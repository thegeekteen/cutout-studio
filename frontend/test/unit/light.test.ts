import { expect, test } from 'vitest'
import { auto, LOOKS, NO_LIGHT, plain, shade, tone } from '../../app/utils/core/light'
import { blank, type Pixels } from '../../app/utils/core/pixels'
import type { Light, LookName } from '../../app/types'

const ramp = (colour: (v: number) => [number, number, number]): Pixels => {
  const p = blank(256, 8)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 256; x++) p.data.set([...colour(x), 255], (y * 256 + x) * 4)
  return p
}
const grey = () => ramp((v) => [v, v, v])
const at = (p: Pixels, x: number) => [...p.data.subarray(x * 4, x * 4 + 3)] as [number, number, number]
const l = (over: Partial<Light>): Light => ({ ...NO_LIGHT, ...over })

test('nothing chosen changes nothing', () => {
  expect(tone(grey(), NO_LIGHT)).toEqual(grey())
  expect(shade(grey(), NO_LIGHT)).toEqual(grey())
  expect([plain(NO_LIGHT), plain(l({ look: 'mono' }))]).toEqual([true, false])
})

test('darker never becomes lighter than what was lighter', () => {
  const ways: Partial<Light>[] = (['light', 'contrast', 'shadows', 'highlights', 'warm', 'vivid'] as const).flatMap((k) => [{ [k]: -100 }, { [k]: 100 }])
  for (const way of [...ways, { shadows: 100, highlights: -100, contrast: 100 }, ...(Object.keys(LOOKS) as LookName[]).map((look) => ({ look }))]) {
    const p = tone(grey(), l(way))
    for (let x = 1; x < 256; x++) for (let c = 0; c < 3; c++) expect(at(p, x)[c]!, JSON.stringify(way)).toBeGreaterThanOrEqual(at(p, x - 1)[c]!)
  }
})

test('every slider does what it says', () => {
  const now = (way: Partial<Light>, x = 128) => at(tone(grey(), l(way)), x)[1]
  expect(now({ light: 50 })).toBeGreaterThan(145)
  expect(now({ light: -50 })).toBeLessThan(110)
  expect([now({ contrast: 60 }, 60), now({ contrast: 60 }, 200)].map((v, i) => Math.sign(v! - [60, 200][i]!))).toEqual([-1, 1])
  expect(now({ shadows: 80 }, 50)! - 50).toBeGreaterThan(20)
  expect(Math.abs(now({ shadows: 80 }, 220)! - 220)).toBeLessThan(4)
  expect(now({ highlights: -80 }, 200)).toBeLessThan(185)
  expect(now({ highlights: 80 }, 200)).toBeGreaterThan(203)
  expect(Math.abs(now({ highlights: -80 }, 40)! - 40)).toBeLessThan(4)
  const [r, , b] = at(tone(grey(), l({ warm: 60 })), 128)
  expect(r - b).toBeGreaterThan(20)
  const red = at(tone(ramp((v) => [v, 0, 0]), l({ vivid: -100 })), 200)
  expect(new Set(red).size).toBe(1)
})

test('see-through stays so, and dark corners leave the middle alone', () => {
  const p = grey()
  p.data[3] = 0
  tone(p, l({ light: 100 }))
  expect(p.data[3]).toBe(0)
  const q = blank(101, 51)
  q.data.fill(200)
  shade(q, l({ edges: 100 }))
  expect(q.data[(25 * 101 + 50) * 4]).toBe(200)
  expect(q.data[0]).toBeLessThan(80)
})

test('auto helps a dull photo and leaves a good one nearly alone', () => {
  const dull = ramp((v) => [40 + v / 5, 40 + v / 5, 30 + v / 5])
  const a = auto(dull)
  expect(a.light).toBeGreaterThan(15)
  expect(a.contrast).toBeGreaterThan(20)
  expect(a.warm).toBeLessThan(0)
  expect(at(tone(dull, a), 255)[1] - at(tone(dull, a), 0)[1]).toBeGreaterThan(51)
  const good = auto(grey())
  expect(Math.abs(good.light) + good.contrast + Math.abs(good.warm) + good.vivid).toBeLessThan(8)
  const drawing = ramp((v) => (v < 128 ? [255, 255, 255] : [250, v, 60])) // on white
  expect(auto(drawing).warm).toBe(0)
  expect(Math.abs(auto(drawing).light)).toBeLessThan(16)
  expect(auto(blank(50, 50))).toEqual(NO_LIGHT)
})
