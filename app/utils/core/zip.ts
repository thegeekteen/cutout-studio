import { downloadZip } from 'client-zip'
import { bytes, Refused } from './files'

export type Entry = [name: string, data: Blob | string]

/** One zip of everything that comes, made while it comes. The browser moves large ones to the disk by itself. */
export async function zip(entries: AsyncIterable<Entry> | Iterable<Entry>): Promise<Blob> {
  async function* files() {
    const lastModified = new Date()
    for await (const [name, input] of entries) yield { name, input, lastModified }
  }
  const b = await downloadZip(files()).blob()
  return b.type === 'application/zip' ? b : b.slice(0, b.size, 'application/zip')
}

/** What is in a zip, without unpacking it. */
export async function unzip(z: Blob): Promise<Map<string, () => Promise<Blob>>> {
  const wrong = () => new Refused('This file is not a backup I can read.')
  const tail = await bytes(z.slice(Math.max(z.size - 66000, 0)))
  let v = new DataView(tail.buffer)
  let end = tail.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw wrong()
  let [size, at] = [v.getUint32(end + 12, true), v.getUint32(end + 16, true)]
  const large = end - 20 // more than 4 GB, or many files: the real numbers are in another place
  if ((size === 0xffffffff || at === 0xffffffff || v.getUint16(end + 10, true) === 0xffff) && large >= 0 && v.getUint32(large, true) === 0x07064b50) {
    const more = new DataView((await bytes(z.slice(Number(v.getBigUint64(large + 8, true)), Number(v.getBigUint64(large + 8, true)) + 56))).buffer)
    if (more.getUint32(0, true) !== 0x06064b50) throw wrong()
    size = Number(more.getBigUint64(40, true))
    at = Number(more.getBigUint64(48, true))
  }
  const list = await bytes(z.slice(at, at + size))
  v = new DataView(list.buffer)
  const out = new Map<string, () => Promise<Blob>>()
  for (let i = 0; i + 46 <= list.length && v.getUint32(i, true) === 0x02014b50; ) {
    const [how, name, extra, comment] = [v.getUint16(i + 10, true), v.getUint16(i + 28, true), v.getUint16(i + 30, true), v.getUint16(i + 32, true)]
    let [packed, start] = [v.getUint32(i + 20, true), v.getUint32(i + 42, true)]
    const full = v.getUint32(i + 24, true)
    for (let e = i + 46 + name; e + 4 <= i + 46 + name + extra; e += 4 + v.getUint16(e + 2, true)) {
      if (v.getUint16(e, true) !== 1) continue
      let o = e + 4
      if (full === 0xffffffff) o += 8
      if (packed === 0xffffffff) (packed = Number(v.getBigUint64(o, true))), (o += 8)
      if (start === 0xffffffff) start = Number(v.getBigUint64(o, true))
    }
    const path = new TextDecoder().decode(list.subarray(i + 46, i + 46 + name))
    if (!path.endsWith('/'))
      out.set(path, async () => {
        const head = new DataView((await bytes(z.slice(start, start + 30))).buffer)
        const from = start + 30 + head.getUint16(26, true) + head.getUint16(28, true)
        const data = z.slice(from, from + packed)
        if (how === 0) return data
        if (how !== 8) throw wrong()
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
      })
    i += 46 + name + extra + comment
  }
  if (!out.size) throw wrong()
  return out
}
