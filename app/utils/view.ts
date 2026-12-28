import type { Box } from '../types'

// Moving and zooming a picture on its stage, for the brush and for before and after.

const SCROLL = 1 // how far two fingers on a trackpad move the picture
const PINCH = 0.01 // how fast pinching zooms
const NOTCH = 30 // a mouse wheel turns in steps of about 100, a pinch in steps of about 5
const EDGE = 24 // room around the whole picture

export interface View { x: number; y: number; z: number } // where the picture's corner is on the stage, and its scale
export interface Room { w: number; h: number; foot?: number } // `foot`: how much the zoom bar covers at the bottom
export type StageSize = readonly [number, number]
export interface Point { x: number; y: number }

export const fitting = (room: Room, [w, h]: StageSize) => Math.max(Math.min((room.w - 2 * EDGE) / w, (room.h - 2 * EDGE - (room.foot ?? 0)) / h), 0.001)

/** The picture never leaves the stage. `slack`: how far its edge may come in, as a part of the stage. */
export function held(v: View, room: Room, [w, h]: StageSize, slack: number): View {
  const along = (at: number, long: number, space: number, foot = 0) => {
    const over = long - space
    // the whole picture stands above the bar; zoomed in it goes behind it, bit by bit, so that it does not jump
    if (over <= 0) return (-over - Math.min(Math.max(-over - 2 * EDGE, 0), foot)) / 2
    const most = Math.min(slack * space, over / 2) // from nothing, so that it does not jump
    return Math.min(most, Math.max(at, -over - most))
  }
  return { x: along(v.x, w * v.z, room.w), y: along(v.y, h * v.z, room.h, room.foot), z: v.z }
}

/** Another scale, with the same spot of the picture under (cx, cy). */
export const zoomed = (v: View, z: number, cx: number, cy: number): View => ({ x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z, z })

export const centred = (x: number, y: number, z: number, room: Room): View => ({ x: room.w / 2 - x * z, y: room.h / 2 - y * z, z })

/** A part of the picture in the middle, with some room around it. */
export function onto([x0, y0, x1, y1]: Box, room: Room, size: StageSize, slack: number): View {
  const z = Math.min(room.w / (x1 - x0) / 1.6, room.h / (y1 - y0) / 1.6, 3)
  return held(centred((x0 + x1) / 2, (y0 + y1) / 2, Math.max(z, fitting(room, size)), room), room, size, slack)
}

/** What a turn of the wheel means. Browsers report a pinch on a trackpad as a wheel with Ctrl. */
export function turned(e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'>, room: Room) {
  const unit = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? room.h : 1
  const [dx, dy] = [e.deltaX * unit, e.deltaY * unit]
  if (e.ctrlKey || e.metaKey) return { by: Math.exp(-Math.min(Math.max(dy, -NOTCH), NOTCH) * PINCH), dx: 0, dy: 0 }
  return { by: 1, dx: -dx * SCROLL, dy: -dy * SCROLL }
}
