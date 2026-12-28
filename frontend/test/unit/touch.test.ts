import { describe, expect, test } from 'vitest'
import { Refused } from '../../app/utils/core/files'
import { boxOf, groups, heal, healMarks, holeOf, markOf, moved } from '../../app/utils/core/heal'
import { blank, crop, type Pixels } from '../../app/utils/core/pixels'
import { around, marksIn, marksLike, STEP } from '../../app/utils/core/spots'
import type { Mark } from '../../app/types'

// Touching up: filling small holes, and finding small marks.

type Rgb = [number, number, number]
const W = 160, H = 120
const make = (colour: (x: number, y: number) => Rgb, w = W, h = H): Pixels => {
  const p = blank(w, h)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) p.data.set([...colour(x, y), 255], i)
  return p
}
let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const grainy = (by: number, w = W, h = H) => make(() => {
  const v = 110 + (random() - 0.5) * 2 * by
  return [v, v + 10, v + 25]
}, w, h)
const dab = (x: number, y: number, r: number, to = [x, y], w = W, h = H): Mark =>
  markOf({ mode: 'erase', smart: false, radius: r, points: [[x, y], to as [number, number]] }, w, h)!
const paint = (p: Pixels, m: Mark, c: Rgb, much = 1) => {
  const hole = holeOf([m], [0, 0, p.width, p.height])
  hole.d.forEach((v, i) => { if (v > 127) for (let e = 0; e < 3; e++) p.data[i * 4 + e] = p.data[i * 4 + e]! * (1 - much) + c[e]! * much })
}
const off = (a: Pixels, b: Pixels, m: Mark) => {
  const hole = holeOf([m], [0, 0, a.width, a.height])
  let [sum, n] = [0, 0]
  hole.d.forEach((v, i) => { if (v) for (let e = 0; e < 3; e++) sum += Math.abs(a.data[i * 4 + e]! - b.data[i * 4 + e]!), n++ })
  return sum / n
}
/** A picture, the same with a flaw, and what is left of the flaw after filling. */
const mended = (clean: Pixels, m: Mark) => {
  const p = { ...clean, data: clean.data.slice() }
  paint(p, m, [255, 0, 0])
  return { p, out: healMarks(p, [m]) }
}

describe('filling', () => {
  test('flat colour, a gradient, stripes', () => {
    const flat = make(() => [40, 90, 160])
    expect(off(mended(flat, dab(80, 60, 8)).out, flat, dab(80, 60, 8))).toBeLessThan(1)
    const slope = make((x, y) => [40 + x, 60 + y, 160])
    expect(off(mended(slope, dab(80, 60, 8)).out, slope, dab(80, 60, 8))).toBeLessThan(5)
    const stripes = make((x) => (x % 16 < 8 ? [220, 220, 220] : [30, 30, 30]))
    expect(off(mended(stripes, dab(80, 60, 7)).out, stripes, dab(80, 60, 7))).toBeLessThan(6)
  })

  test('grain stays, and nothing else changes', () => {
    const m = dab(60, 60, 6, [100, 60])
    const { p, out } = mended(grainy(20), m)
    const hole = holeOf([m], [0, 0, W, H])
    let [sum, squares, n] = [0, 0, 0]
    hole.d.forEach((v, i) => {
      if (!v) return void expect(out.data.subarray(i * 4, i * 4 + 4)).toEqual(p.data.subarray(i * 4, i * 4 + 4))
      if (v < 255) return
      sum += out.data[i * 4]!, squares += out.data[i * 4]! ** 2, n++
    })
    const spread = Math.sqrt(squares / n - (sum / n) ** 2)
    expect(sum / n).toBeGreaterThan(100)
    expect(sum / n).toBeLessThan(120)
    expect(spread).toBeGreaterThan(8) // about 11.5 in the picture
    expect(healMarks(p, [m])).toEqual(out) // no luck involved
  })

  test('at the edge, and in a very small picture', () => {
    const flat = make(() => [40, 90, 160])
    expect(off(mended(flat, dab(0, 0, 9)).out, flat, dab(0, 0, 9))).toBeLessThan(1)
    const tiny = make(() => [40, 90, 160], 7, 5)
    const m = dab(3, 2, 1, [3, 2], 7, 5)
    expect(off(mended(tiny, m).out, tiny, m)).toBeLessThan(1)
  })

  test('see-through surroundings are not used', () => {
    const p = make((x) => (x < 90 ? [200, 30, 30] : [255, 255, 255]))
    for (let i = 0; i < W * H; i++) if (i % W >= 90) p.data[i * 4 + 3] = 0
    const m = dab(84, 60, 5)
    paint(p, m, [0, 0, 255])
    const out = healMarks(p, [m])
    expect([...out.data.subarray((60 * W + 84) * 4, (60 * W + 84) * 4 + 4)].map((v, i) => Math.abs(v - [200, 30, 30, 255][i]!) < 6)).toEqual([true, true, true, true])
    expect(out.data[(60 * W + 100) * 4 + 3]).toBe(0)
    expect(() => heal(p, { w: W, h: H, d: new Uint8Array(W * H).fill(255) })).toThrow(Refused)
  })

  test('marks close together are one group, and none is used to fill another', () => {
    const marks = [dab(40, 60, 4), dab(56, 60, 4), dab(72, 60, 4)]
    expect(groups(marks, W, H).length).toBe(1)
    expect(boxOf(marks)[0]).toBe(marks[0]!.box[0])
    expect(markOf({ mode: 'erase', smart: false, radius: 5, points: [[-50, 10]] }, W, H)).toBe(null)
    const far = [dab(20, 20, 3, [20, 20], 900, 100), dab(880, 80, 3, [880, 80], 900, 100)]
    expect(groups(far, 900, 100).length).toBe(2)
    const clean = make(() => [40, 90, 160])
    const p = { ...clean, data: clean.data.slice() }
    for (const m of marks) paint(p, m, [255, 0, 0])
    const out = healMarks(p, marks)
    for (const m of marks) expect(off(out, clean, m)).toBeLessThan(1)
  })
})

describe('finding', () => {
  // two "letters" of thin strokes, with the picture in between
  const letters = () => [dab(50, 48, 2, [50, 72]), dab(62, 48, 2, [62, 72]), dab(84, 48, 2, [84, 72])]
  const area = () => dab(40, 60, 20, [95, 60])
  const covered = (marks: Mark[], of: Mark[]) => {
    const [a, b] = [holeOf(marks, [0, 0, W, H]), holeOf(of, [0, 0, W, H])]
    let [hit, all, extra] = [0, 0, 0]
    b.d.forEach((v, i) => { if (v > 127) all++, hit += +(a.d[i]! > 127); else extra += +(a.d[i]! > 127) })
    return { hit: hit / all, extra: extra / all }
  }

  test.each([['light', [225, 225, 225]], ['dark', [15, 15, 15]]] as [string, Rgb][])('%s letters, without what is between them', (_, c) => {
    const p = grainy(8)
    for (const l of letters()) paint(p, l, c, 0.7)
    const marks = marksIn(p, area())
    const { hit, extra } = covered(marks, letters())
    expect(hit).toBeGreaterThan(0.97)
    expect(extra).toBeLessThan(1.6) // only their soft edges
    const between = holeOf(marks, [0, 0, W, H])
    for (const x of [56, 73]) expect(between.d[60 * W + x]).toBe(0)
  })

  test('the slider finds more, never fewer', () => {
    const p = grainy(14)
    letters().forEach((l, i) => paint(p, l, [235, 235, 235], [0.25, 0.4, 0.8][i]))
    let last: Uint8Array = new Uint8Array(W * H)
    let first = -1
    for (let more = 0; more <= 100; more += STEP) {
      const now = holeOf(marksIn(p, area(), more), [0, 0, W, H]).d
      expect(last.every((v, i) => !v || now[i]! > 0), `at ${more}`).toBe(true)
      last = now
      if (first < 0) first = now.filter(Boolean).length
    }
    expect(last.filter(Boolean).length).toBeGreaterThan(first)
  })

  test('a part of the picture is enough', () => {
    const p = grainy(8)
    for (const l of letters()) paint(p, l, [225, 225, 225])
    const a = area()
    const box = around(a.box, W, H)
    const part = marksIn(crop(p, box), moved(a, -box[0], -box[1])).map((m) => moved(m, box[0], box[1]))
    expect(part).toEqual(marksIn(p, a))
  })

  test('nothing there is not an error', () => {
    expect(marksIn(make(() => [40, 90, 160]), area())).toEqual([])
    expect(marksLike(make(() => [40, 90, 160]), dab(80, 60, 6))).toEqual({ marks: [], all: 0 })
  })

  test('dots like this one, not larger ones or other colours', () => {
    const [w, h] = [600, 400]
    const at = (x: number, y: number, r: number) => dab(x, y, r, [x, y], w, h)
    const p = grainy(6, w, h)
    const grey: [number, number][] = [[50, 50], [200, 90], [350, 60], [520, 300], [80, 330], [300, 220]]
    for (const [x, y] of grey) paint(p, at(x, y, 4), [215, 215, 215])
    paint(p, at(430, 180, 22), [215, 215, 215])
    paint(p, at(150, 220, 4), [200, 20, 20])
    const found = marksLike(p, at(50, 50, 7))
    expect(marksLike(p, at(54, 46, 24)).marks.length).toBe(6) // a brush much larger than the dot
    const has = (x: number, y: number) => found.marks.some(({ box: b }) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3])
    expect(grey.map(([x, y]) => has(x, y))).toEqual(grey.map(() => true))
    expect([has(430, 180), has(150, 220), found.marks.length, found.all]).toEqual([false, false, 6, 6])
    expect(marksLike(p, at(50, 50, 7), 0).marks.length).toBeLessThanOrEqual(6)
    expect(marksLike(p, at(50, 50, 7), 100).marks.length).toBeGreaterThanOrEqual(6)
  })
})
