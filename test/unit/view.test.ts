import { expect, test } from 'vitest'
import type { Box } from '../../app/types'
import { fitting, held, onto, turned, type View, zoomed } from '../../app/utils/view'

const room = { w: 900, h: 600 }
const size = [1200, 1500] as const
const SLACK = 0.35

test('the spot under the pointer stays there when zooming', () => {
  const v = { x: -120, y: 40, z: 0.8 }
  const spot = (u: View) => [(300 - u.x) / u.z, (200 - u.y) / u.z]
  const u = zoomed(v, 2.4, 300, 200)
  expect(u.z).toBe(2.4)
  spot(u).forEach((s, i) => expect(s).toBeCloseTo(spot(v)[i]!))
})

test('the picture cannot leave the stage', () => {
  const whole = fitting(room, size)
  for (const z of [whole, 0.5, 0.76, 1, 8])
    for (const far of [-1e5, 1e5]) {
      const v = held({ x: far, y: far, z }, room, size, SLACK)
      for (const [at, long, space] of [[v.x, size[0] * z, room.w], [v.y, size[1] * z, room.h]] as const) {
        expect(Math.max(at, 0)).toBeLessThanOrEqual(Math.max(space * SLACK, (space - long) / 2) + 1e-9)
        expect(Math.min(at + long, space)).toBeGreaterThanOrEqual(Math.min(space * (1 - SLACK), (space + long) / 2) - 1e-9)
      }
    }
  const v = held({ x: 0, y: 0, z: whole }, room, size, SLACK)
  expect(v.x + (size[0] * whole) / 2).toBeCloseTo(450)
  expect(v.y).toBeCloseTo(24)
})

test('the whole picture stands above the zoom bar, and zooming in does not make it jump', () => {
  const stage = { ...room, foot: 46 }
  const at = (z: number) => held({ x: 0, y: 0, z }, stage, size, SLACK).y
  const whole = fitting(stage, size)
  expect(at(whole)).toBeCloseTo(24)
  expect(at(whole) + size[1] * whole).toBeCloseTo(600 - 24 - 46)
  for (let z = whole; z < 0.6; z += 0.0005) expect(Math.abs(at(z + 0.0005) - at(z))).toBeLessThan(1)
})

test('going to a part shows all of it', () => {
  const boxes: Box[] = [[0, 0, 60, 60], [1150, 1440, 1200, 1500], [0, 700, 1200, 800], [500, 0, 560, 1500], [0, 0, 1200, 1500], [0, 0, 700, 300], [600, 1200, 1200, 1500]]
  for (const stage of [room, { w: 375, h: 380 }])
    for (const b of boxes) {
      const v = onto(b, stage, size, SLACK)
      expect(v.z).toBeGreaterThanOrEqual(fitting(stage, size))
      expect(v.z).toBeLessThanOrEqual(3)
      expect(v.x + b[0] * v.z, `${b}`).toBeGreaterThanOrEqual(0)
      expect(v.y + b[1] * v.z, `${b}`).toBeGreaterThanOrEqual(0)
      expect(v.x + b[2] * v.z, `${b}`).toBeLessThanOrEqual(stage.w)
      expect(v.y + b[3] * v.z, `${b}`).toBeLessThanOrEqual(stage.h)
    }
})

test('two fingers move, a pinch zooms', () => {
  const e = { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false }
  expect(turned({ ...e, deltaX: 12, deltaY: -30 }, room)).toEqual({ by: 1, dx: -12, dy: 30 })
  expect(turned({ ...e, deltaY: 3, deltaMode: 1 }, room).dy).toBe(-60)
  expect(turned({ ...e, deltaY: -5, ctrlKey: true }, room).by).toBeCloseTo(1.051, 2)
  expect(turned({ ...e, deltaY: -120, ctrlKey: true }, room).by).toBeCloseTo(1.35, 2) // a wheel does not jump
})
