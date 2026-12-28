import type { Pixels, Plane } from './pixels'

// Our own, because a canvas keeps colours premultiplied: see-through pixels lose theirs a little each time, and
// it cannot say how large a picture is in inches, which is what Print Then Cut goes by.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function crc32(data: Uint8Array, crc = 0): number {
  crc = ~crc
  for (let i = 0; i < data.length; i++) crc = TABLE[(crc ^ data[i]!) & 255]! ^ (crc >>> 8)
  return ~crc >>> 0
}

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)

function chunk(kind: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12)
  const v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i)
  out.set(data, 8)
  v.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)))
  return out
}

async function squeeze(rows: (y: number) => Uint8Array<ArrayBuffer>, h: number): Promise<Uint8Array> {
  const c = new CompressionStream('deflate')
  const done = new Response(c.readable).arrayBuffer()
  const w = c.writable.getWriter()
  for (let y = 0; y < h; y++) await w.write(rows(y))
  await w.close()
  return new Uint8Array(await done)
}

/** 4 channels, 3 when nothing is see-through, or 1 for a plane. */
export async function encode(p: Pixels | Plane, dpi?: number): Promise<Blob> {
  const flat = 'd' in p
  const [w, h, data] = flat ? [p.w, p.h, p.d] : [p.width, p.height, p.data]
  const from = flat ? 1 : 4
  let to = from
  if (!flat) {
    to = 3
    for (let i = 3; i < data.length; i += 4)
      if (data[i] !== 255) {
        to = 4
        break
      }
  }
  const line = w * to
  let before = new Uint8Array(line)
  let now = new Uint8Array(line)
  const GROUP = 64 // rows at a time: fewer steps through the stream
  const idat = await squeeze((g) => {
    const first = g * GROUP
    const n = Math.min(GROUP, h - first)
    const out = new Uint8Array(n * (line + 1))
    for (let r = 0; r < n; r++) {
      const at = (first + r) * w * from
      if (to === from) now.set(data.subarray(at, at + line))
      else for (let x = 0, i = at, o = 0; x < w; x++, i += 4, o += 3) (now[o] = data[i]!), (now[o + 1] = data[i + 1]!), (now[o + 2] = data[i + 2]!)
      let o = r * (line + 1)
      out[o++] = 2 // the difference to the row above: good for drawings and quick
      for (let i = 0; i < line; i++) out[o + i] = now[i]! - before[i]!
      ;[before, now] = [now, before]
    }
    return out
  }, Math.ceil(h / GROUP))
  const head = new Uint8Array(13)
  const v = new DataView(head.buffer)
  v.setUint32(0, w)
  v.setUint32(4, h)
  head.set([8, to === 4 ? 6 : to === 3 ? 2 : 0, 0, 0, 0], 8)
  const all: BlobPart[] = [SIGNATURE, chunk('IHDR', head)]
  if (dpi) {
    const size = new Uint8Array(9)
    const s = new DataView(size.buffer)
    s.setUint32(0, Math.round(dpi / 0.0254))
    s.setUint32(4, Math.round(dpi / 0.0254))
    size[8] = 1
    all.push(chunk('pHYs', size))
  }
  all.push(chunk('IDAT', idat), chunk('IEND', new Uint8Array(0)))
  return new Blob(all, { type: 'image/png' })
}

export const isPng = (d: Uint8Array) => SIGNATURE.every((v, i) => d[i] === v)

/** Reads what `encode` writes and most other PNGs. null for the unusual ones, which the browser can read. */
export async function decode(d: Uint8Array<ArrayBuffer>): Promise<Pixels | null> {
  if (!isPng(d)) return null
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let [w, h, channels] = [0, 0, 0]
  const idat: Uint8Array<ArrayBuffer>[] = []
  for (let at = 8; at + 12 <= d.length; ) {
    const size = v.getUint32(at)
    const kind = String.fromCharCode(...d.subarray(at + 4, at + 8))
    const body = d.subarray(at + 8, at + 8 + size)
    if (kind === 'IHDR') {
      w = v.getUint32(at + 8)
      h = v.getUint32(at + 12)
      channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[body[9]!] ?? 0
      if (body[8] !== 8 || !channels || body[12]) return null
    } else if (kind === 'tRNS' || kind === 'iCCP') return null
    else if (kind === 'IDAT') idat.push(body)
    else if (kind === 'IEND') break
    at += size + 12
  }
  if (!w || !h || !idat.length) return null
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
  const line = w * channels
  if (raw.length < h * (line + 1)) throw new Error('this picture is damaged')
  const data = new Uint8Array(w * h * 4)
  let up: Uint8Array = new Uint8Array(line)
  for (let y = 0, o = 0; y < h; y++) {
    const start = y * (line + 1)
    const row = raw.subarray(start + 1, start + 1 + line)
    unfilter(raw[start]!, row, up, channels)
    up = row
    if (channels === 4) data.set(row, o), (o += line)
    else
      for (let i = 0; i < line; i += channels, o += 4) {
        const grey = channels < 3
        data[o] = row[i]!
        data[o + 1] = row[grey ? i : i + 1]!
        data[o + 2] = row[grey ? i : i + 2]!
        data[o + 3] = channels === 2 ? row[i + 1]! : 255
      }
  }
  return { width: w, height: h, data }
}

function unfilter(kind: number, row: Uint8Array, up: Uint8Array, n: number) {
  const { length } = row
  if (kind === 1) for (let i = n; i < length; i++) row[i]! += row[i - n]!
  else if (kind === 2) for (let i = 0; i < length; i++) row[i]! += up[i]!
  else if (kind === 3) for (let i = 0; i < length; i++) row[i]! += ((i < n ? 0 : row[i - n]!) + up[i]!) >> 1
  else if (kind === 4)
    for (let i = 0; i < length; i++) {
      const [a, b, c] = i < n ? [0, up[i]!, 0] : [row[i - n]!, up[i]!, up[i - n]!]
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      row[i]! += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
    }
}
