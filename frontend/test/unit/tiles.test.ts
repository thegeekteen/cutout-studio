import { expect, test } from 'vitest'
import { cuts } from '../../app/utils/core/models/tiles'

test.each([[768, 48], [512, 36], [288, 32]])('tiles of %d cover every side exactly once', (most, pad) => {
  for (let length = 32; length <= 2000; length++) {
    const { size, tiles } = cuts(length, most, pad)
    if (size > Math.min(most, length)) throw new Error(`${length}: too large`)
    let at = 0
    for (const { start, from, to } of tiles) {
      const ok = from === at && to > from && start >= 0 && start <= length - size && (from === 0 || from - start >= pad) && (to === length || start + size - to >= pad)
      if (!ok) throw new Error(`${length}: ${JSON.stringify(tiles)}`)
      at = to
    }
    if (at !== length) throw new Error(`${length}: ends at ${at}`)
  }
  expect(cuts(736, 512, 48)).toEqual({ size: 416, tiles: [{ start: 0, from: 0, to: 368 }, { start: 320, from: 368, to: 736 }] })
})
