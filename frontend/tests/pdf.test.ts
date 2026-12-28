import { expect, test } from 'vitest'
import { cleanName } from '../src/core/studio'
import { isPdf, pageName, scaleOf } from '../src/pdf'

test('a PDF is known by its type or its name', () => {
  expect(isPdf({ name: 'a.PDF', type: '' })).toBe(true)
  expect(isPdf({ name: 'scan', type: 'application/pdf' })).toBe(true)
  expect(isPdf({ name: 'pdf.png', type: 'image/png' })).toBe(false)
})

test('pages are drawn at 300 dpi, and large ones at what a phone can draw', () => {
  expect(612 * scaleOf(612, 792)).toBeCloseTo(2550)
  expect(792 * scaleOf(612, 792)).toBeCloseTo(3300)
  for (const [w, h] of [[2384, 3370], [100, 14_400], [14_400, 14_400]] as const) {
    const s = scaleOf(w, h)
    expect(w * h * s * s).toBeLessThan(16_000_001)
    expect(Math.max(w, h) * s).toBeLessThan(16_001)
  }
})

test('names of pages sort in order and keep their number', () => {
  expect(pageName('Report.pdf', 1, 1)).toBe('Report')
  expect(pageName('Report.pdf', 3, 5)).toBe('Report page 03')
  expect(pageName('.pdf', 3, 5)).toBe('PDF page 03')
  const names = Array.from({ length: 120 }, (_, i) => cleanName(pageName(`${'long '.repeat(40)}.pdf`, i + 1, 120)))
  expect(new Set(names).size).toBe(120)
  expect([...names].sort()).toEqual(names)
  expect(names[119]).toMatch(/ page 120$/)
})
