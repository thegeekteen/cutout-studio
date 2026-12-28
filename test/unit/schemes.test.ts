import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync(new URL('../../app/assets/css/schemes.css', import.meta.url), 'utf8')
const schemes = [...css.matchAll(/\.(dark|light)\[data-scheme='(\w+)'\] \{([^}]*)\}/g)].map(([, mode, name, body]) => ({
  name: `${name}, ${mode}`, is: Object.fromEntries([...body!.matchAll(/--([\w-]+): (#\w{6});/g)].map(([, k, v]) => [k, v!])) as Record<string, string>,
}))

const shine = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)
/** How well one is seen on the other, from 1 to 21. 4.5 is what small text needs. */
function contrast(a: string, b: string) {
  const [dark, light] = [shine(a), shine(b)].sort((x, y) => x - y)
  return (light! + 0.05) / (dark! + 0.05)
}

test('there are six schemes, each in dark and light', () => expect(schemes).toHaveLength(12))

test.each(schemes)('$name can be read', ({ is }) => {
  const pairs = [['ink', 'ground'], ['ink', 'panel'], ['ink', 'raised'], ['ink', 'on'], ['soft', 'ground'], ['soft', 'panel'], ['soft', 'raised'], ['on-accent', 'accent'], ['accent', 'panel'], ['on-warn', 'warn'], ['warn', 'panel']]
  for (const [a, b] of pairs) expect(contrast(is[a!]!, is[b!]!), `${a} on ${b}`).toBeGreaterThanOrEqual(4.5)
})

test.each(schemes)('white edges show on the mat of $name', ({ is }) => expect(contrast('#ffffff', is.mat!)).toBeGreaterThan(8))
