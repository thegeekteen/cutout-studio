/** Tiles along one side, all of one size and none larger than needed.
 *
 * `from`..`to` is the part of a tile that is used; together these cover the side exactly once. `pad` is
 * how far a tile looks past that part: with less than 32 the borders come out measurably different from
 * a picture done in one piece. */
export function cuts(length: number, most: number, pad: number) {
  const n = Math.max(Math.ceil((length - 2 * pad) / (most - 2 * pad)), 1)
  const size = Math.min(Math.ceil((length + 2 * pad * (n - 1)) / n), length)
  const starts = Array.from({ length: n }, (_, i) => Math.min(i * (size - 2 * pad), length - size))
  const edges = [0, ...starts.slice(1).map((s) => s + pad), length]
  return { size, tiles: starts.map((start, i) => ({ start, from: edges[i]!, to: edges[i + 1]! })) }
}
