import { describe, expect, test } from 'vitest'
import * as im from '../../app/utils/core/imaging'
import { withCleanColours } from '../../app/utils/core/foreground'
import { alphaOf, crop, type Size } from '../../app/utils/core/pixels'
import { resize } from '../../app/utils/core/resize'
import type { Settings, Stroke } from '../../app/types'
import facts from './golden/facts.json'
import { differ, golden, grey } from './pictures'

// Against pictures the first version of this app made, in Python. It is in git, before the commit that removed `backend/`.

const close = (got: ReturnType<typeof differ>, edge = 0.001, colour = 1) => {
  expect(got).toEqual({ edge: expect.any(Number), colour: expect.any(Number) })
  expect(got.edge).toBeLessThan(edge)
  expect(got.colour).toBeLessThan(colour)
}

test('resizing is the same to the last bit', async () => {
  const base = await golden('plain.base')
  for (const [name, size, filter] of [['lanczos-up', [1300, 1111], 'lanczos'], ['lanczos-down', [331, 217], 'lanczos'], ['bicubic', [500, 700], 'bicubic']] as const) {
    const [got, was] = [resize(base, size as unknown as Size, filter), await golden(name)]
    let most = 0
    for (let i = 0; i < got.data.length; i++) most = Math.max(most, Math.abs(got.data[i]! - was.data[i]!))
    expect([name, most]).toEqual([name, 0])
  }
})

describe.each(['plain', 'checker', 'busy'] as const)('%s', (kind) => {
  const was = facts.pictures[kind]
  test('cutout, missing parts and brush', async () => {
    const rgb = await golden(`${kind}.rgb`)
    const a = im.dropSpecks(im.crisp(grey(await golden(`${kind}.mask`))))
    const c = im.byColour(rgb, a)
    expect(c.plain).toBe(was.plain)
    expect(im.missingParts(a, c)).toEqual(was.missing)
    const base = withCleanColours(rgb, a)
    const smart = withCleanColours(rgb, c.smart)
    close(differ(base, await golden(`${kind}.base`)))
    close(differ(smart, await golden(`${kind}.smart`)), c.plain ? 0.001 : 0.003) // not plain: a guess in both
    expect(im.contentBox(base)).toEqual(was.content)
    close(differ(im.applyStrokes(rgb, base, alphaOf(smart), facts.strokes as Stroke[], 2), await golden(`${kind}.painted`)), c.plain ? 0.001 : 0.003)
  })
  test.each(Object.keys(was.styles))('finished: %s', async (style) => {
    const s = { ...facts.base, ...facts.styles[style as keyof typeof facts.styles] } as Settings
    const w = (was.styles as Record<string, { size: number[]; zoom: number; pieces: number; lines: number; points: number }>)[style]!
    const [x0, y0, x1, y1] = was.content as [number, number, number, number]
    const art = crop(await golden(`${kind}.base`), [x0, y0, x1, y1])
    const f = im.finish(art, [x1 - x0, y1 - y0], s)
    expect(f.size[0]).toBeCloseTo(w.size[0]!, 1.7)
    expect(f.size[1]).toBeCloseTo(w.size[1]!, 1.7)
    const { out, pieces } = im.render(art, f.drawn, s, 120 * f.zoom)
    expect(pieces).toBe(w.pieces)
    // a tenth of a pixel in the blur can tip the size by a whole one
    const old = await golden(`${kind}.${style}`)
    const [ow, oh] = [Math.min(out.width, old.width), Math.min(out.height, old.height)]
    expect(out.width - ow + old.width - ow + out.height - oh + old.height - oh).toBeLessThan(2)
    close(differ(crop(out, [0, 0, ow, oh]), crop(old, [0, 0, ow, oh])), old.width === out.width && old.height === out.height ? 0.001 : 0.01, old.width === out.width && old.height === out.height ? 1 : 2)
    const line = im.cutLine(alphaOf(out), 120)
    expect(line.split('M').length - 1).toBe(w.lines)
    expect(Math.abs(line.split('L').length - 1 - w.points)).toBeLessThan(w.points * 0.15 + 5)
  })
})
