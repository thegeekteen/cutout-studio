import { expect, test } from 'vitest'
import { checked, follow, framed, isWhole, lay, mapped, shrunk, sizeOf, planned, towards, WHOLE, widest } from '../../app/utils/core/frame'
import { blank, type Box, type Pixels, type Size } from '../../app/utils/core/pixels'
import type { Frame } from '../../app/types'

/** Every pixel says where it was. */
function map(w: number, h: number): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.data.set([x, y, 0, 255], (y * w + x) * 4)
  return p
}
const at = (p: Pixels, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 2)]
const f = (over: Partial<Frame>): Frame => ({ ...WHOLE, ...over })

test('quarter turns and flips move every pixel, and change none', () => {
  const p = map(5, 3)
  // where the top left and the top right of the result come from
  for (const [turn, flip, l, r] of [
    [0, false, [0, 0], [4, 0]], [1, false, [0, 2], [0, 0]], [2, false, [4, 2], [0, 2]], [3, false, [4, 0], [4, 2]],
    [0, true, [4, 0], [0, 0]], [1, true, [4, 2], [4, 0]], [2, true, [0, 2], [4, 2]], [3, true, [0, 0], [0, 2]],
  ] as const) {
    const out = framed(p, f({ turn, flip }))
    expect([out.width, out.height]).toEqual(turn % 2 ? [3, 5] : [5, 3])
    expect([at(out, 0, 0), at(out, out.width - 1, 0)], `${turn} ${flip}`).toEqual([l, r])
    expect(new Set(new Uint32Array(out.data.buffer)).size).toBe(15)
  }
})

test('only the box is kept', () => {
  const out = framed(map(10, 20), f({ box: [0.2, 0.5, 0.7, 1] }))
  expect([out.width, out.height, at(out, 0, 0), at(out, 4, 9)]).toEqual([5, 10, [2, 10], [6, 19]])
})

test('straightening turns clockwise around the middle, without empty corners', () => {
  const size: Size = [200, 120]
  for (const tilt of [-20, -3, 0.5, 20]) {
    const box = widest(size, tilt, 1.5)
    const out = framed(map(...size), f({ tilt, box: box.map((v, i) => v / size[i % 2]!) as Box }))
    expect(out.data.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true)
    const [x, y] = at(out, out.width >> 1, out.height >> 1)
    expect(Math.abs(x! - 100) + Math.abs(y! - 60)).toBeLessThan(3)
    // clockwise: what is on the right now was higher up
    expect(Math.sign(at(out, out.width >> 1, out.height >> 1)[1]! - at(out, out.width - 1, out.height >> 1)[1]!)).toBe(Math.sign(tilt))
  }
})

test('the frame stays inside and keeps its shape', () => {
  const size: Size = [300, 200]
  const all: Box = [0, 0, 300, 200]
  expect(shrunk(all, size, 0)).toBe(all)
  const s = shrunk([100, 0, 300, 100], size, 10)
  expect((s[2] - s[0]) / (s[3] - s[1])).toBeCloseTo(2)
  expect(shrunk(s, size, 10).map((v) => Math.round(v))).toEqual(s.map((v) => Math.round(v)))
  expect(widest(size, 0, 1)).toEqual([50, 0, 250, 200])
  expect(towards([0, 0, 100, 100], [250, 0, 350, 100], size, 0).map((v) => Math.round(v))).toEqual([200, 0, 300, 100])
})

test('a square stays a square', () => {
  for (const size of [[301, 203], [1003, 777]] as Size[]) {
    const box = widest(size, 0, 1).map((v, i) => v / size[i % 2]!) as Box
    const [w, h] = sizeOf(f({ box }), size.map((v) => v * 4) as Size)
    expect(w).toBe(h)
  }
})

test('the brush work and the picture on the page go to the same place as the pixels', () => {
  const size: Size = [200, 100]
  for (const frame of [f({ turn: 1, box: [0.1, 0.2, 0.9, 0.7] }), f({ turn: 3, flip: true, tilt: 8, box: [0.2, 0.2, 0.8, 0.8] })]) {
    const out = framed(map(...size), frame)
    const [x, y] = [30, 40]
    const [u, v] = at(out, x, y) as Size
    const most = Math.max(out.width, out.height) // so that nothing is scaled at the end
    const k = most / 200
    const s = follow([{ mode: 'erase', smart: false, radius: 5 * k, points: [[(u + 0.5) * k, (v + 0.5) * k]] }], frame, size, most)[0]!
    expect(Math.abs(s.points[0]![0] - x - 0.5) + Math.abs(s.points[0]![1] - y - 0.5)).toBeLessThan(1.5)
    expect(s.radius).toBeCloseTo(5, 0)
    const W = frame.turn % 2 ? 100 : 200, H = frame.turn % 2 ? 200 : 100
    const m = lay(frame, size, 1, [frame.box[0] * W, frame.box[1] * H]).transform.match(/-?[\d.]+/g)!.map(Number)
    expect(Math.abs(m[0]! * (u + 0.5) + m[2]! * (v + 0.5) + m[4]! - x - 0.5)).toBeLessThan(1.5)
    expect(Math.abs(m[1]! * (u + 0.5) + m[3]! * (v + 0.5) + m[5]! - y - 0.5)).toBeLessThan(1.5)
  }
})

test('there and back', () => {
  for (const frame of [WHOLE, f({ turn: 1, flip: true, tilt: -7, box: [0.2, 0.3, 0.6, 0.9] })]) {
    const { to, from } = mapped(frame, [300, 200], 2.5)
    from(to([40, 70])).forEach((v, i) => expect(v).toBeCloseTo([40, 70][i]!))
  }
})

test('sizes with a border and a limit', () => {
  expect(planned([300, 400], 0)).toEqual({ inner: [300, 400], edge: 0, total: [300, 400] })
  expect(planned([300, 400], 10)).toEqual({ inner: [300, 400], edge: 30, total: [360, 460] })
  expect(planned([300, 400], 10, 230)).toEqual({ inner: [150, 200], edge: 15, total: [180, 230] })
  for (const most of [16, 99, 333, 1080]) expect(Math.max(...planned([1237, 911], 7.5, most).total)).toBe(most)
  expect(planned([300, 400], 0, 5000).total).toEqual([300, 400])
})

test('nothing cropped is no crop', () => {
  expect(isWhole(WHOLE)).toBe(true)
  expect(checked(f({ box: [0, 0, 1, 1.0001] }))).toBe(null)
  expect(() => checked(f({ tilt: 90 }))).toThrow(/not valid/)
  expect(() => checked(f({ box: [0, 0, NaN, 1] }))).toThrow(/not valid/)
})
