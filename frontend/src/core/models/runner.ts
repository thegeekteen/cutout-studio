import * as ort from 'onnxruntime-web/webgpu'
import glue from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import type { Pixels, Size } from '../pixels'
import { resize, RowResizer } from '../resize'
import { Library, type Report } from './library'
import { cuts } from './tiles'

export type Device = 'gpu' | 'cpu'
export type Enlarger = 'small' | 'heavy'
export type Cutter = 'mask' | 'lite' // precise, or with half the memory
export type Name = Enlarger | Cutter

const PROGRAM = 'ort-wasm-simd-threaded.asyncify.wasm'
const PAD = { small: 36, heavy: 48 } // how far a tile looks past its own part; the small model sees 34 pixels far
const MASK = 1024
const MEAN = [0.485, 0.456, 0.406]
const SPREAD = [0.229, 0.224, 0.225]

export interface Found {
  device: Device
  half: boolean
  card: string
}

/** The two models on one device. Lives in a worker. */
export class Runner {
  private sessions = new Map<Name, ort.InferenceSession>()
  private started = false

  private constructor(private library: Library, readonly found: Found, private room: number) {}

  static async on(wanted: Device, library: Library): Promise<Runner> {
    if (wanted === 'gpu' && navigator.gpu) {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
      // a "fallback" adapter is the processor pretending to be a graphics card, slower than using it directly
      if (a && !a.info.isFallbackAdapter) {
        const card = [a.info.vendor, a.info.architecture, a.info.description].filter(Boolean).join(' ')
        return new Runner(library, { device: 'gpu', half: a.features.has('shader-f16'), card }, a.limits.maxStorageBufferBindingSize)
      }
    }
    return new Runner(library, { device: 'cpu', half: false, card: '' }, 0)
  }

  private files = (name: Name) => [`${name}.${this.found.half ? 'half' : 'full'}.onnx`, `${name}.bin`]

  /** Only downloads: so that the first picture does not have to wait for it. */
  prepare(names: Name[], report?: Report) {
    return this.library.get([PROGRAM, ...names.flatMap(this.files)], report)
  }

  private async session(name: Name): Promise<ort.InferenceSession> {
    const there = this.sessions.get(name)
    if (there) return there
    const files = await this.prepare([name])
    if (!this.started) {
      ort.env.logLevel = 'error'
      ort.env.wasm.wasmPaths = { mjs: new URL(glue, self.location.href).href }
      ort.env.wasm.wasmBinary = await files.get(PROGRAM)!.arrayBuffer()
      // more than one needs a page that is "cross-origin isolated"
      ort.env.wasm.numThreads = self.crossOriginIsolated && this.found.device === 'cpu' ? Math.min(navigator.hardwareConcurrency, 8) : 1
      this.started = true
    }
    const [graph, weights] = this.files(name) as [string, string]
    const made = await ort.InferenceSession.create(await files.get(graph)!.arrayBuffer(), {
      executionProviders: [this.found.device === 'gpu' ? 'webgpu' : 'wasm'],
      externalData: [{ path: weights, data: files.get(weights)! }],
      enableCpuMemArena: false, // less memory at the peak
      // The background model on the processor just fits in the 4 GB a page can have: its weights must be
      // widened one by one while it runs, not all of them while it loads.
      ...((name === 'mask' || name === 'lite') && this.found.device === 'cpu' && { graphOptimizationLevel: 'disabled', enableMemPattern: false }),
      logSeverityLevel: 3,
    })
    this.sessions.set(name, made)
    return made
  }

  private tile(name: Enlarger) {
    if (this.found.device === 'cpu') return 512
    if (name === 'small') return 1024
    // its last layers work on 64 values for each of the 16 new pixels, in one buffer
    const most = Math.floor(Math.sqrt(this.room / (64 * 16 * (this.found.half ? 2 : 4))))
    return Math.max(Math.min(most, 768) & ~15, 160)
  }

  /** Four times larger, and then to exactly this size. Never holds the whole enlarged picture. */
  async enlarge(name: Enlarger, p: Pixels, to: Size, progress: (f: number) => void, stopped: () => boolean): Promise<Pixels> {
    const s = await this.session(name)
    const { width: w, height: h, data } = p
    const most = this.tile(name)
    const rows = cuts(h, most, PAD[name])
    const cols = cuts(w, most, PAD[name])
    const out = new RowResizer([w * 4, h * 4], to, 3)
    const [th, tw] = [rows.size, cols.size]
    let done = 0
    for (const r of rows.tiles) {
      const band = new Uint8Array((r.to - r.from) * 4 * w * 4 * 3)
      for (const c of cols.tiles) {
        if (stopped()) throw new Error('cancelled')
        const x = new Float32Array(3 * th * tw)
        for (let j = 0, i = 0; j < th; j++)
          for (let k = 0, at = ((r.start + j) * w + c.start) * 4; k < tw; k++, i++, at += 4)
            for (let n = 0; n < 3; n++) x[n * th * tw + i] = data[at + n]! / 255
        const y = await one(s, new ort.Tensor('float32', x, [1, 3, th, tw]))
        const line = tw * 4
        const plane = line * th * 4
        for (let j = (r.from - r.start) * 4, o = c.from * 12; j < (r.to - r.start) * 4; j++, o += w * 12)
          for (let i = j * line + (c.from - c.start) * 4, end = j * line + (c.to - c.start) * 4, q = o; i < end; i++, q += 3)
            for (let n = 0; n < 3; n++) {
              const v = y[i + n * plane]!
              band[q + n] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5
            }
        progress(++done / (rows.tiles.length * cols.tiles.length))
      }
      out.push(band)
    }
    const rgba = new Uint8Array(to[0] * to[1] * 4)
    for (let i = 0, q = 0; i < rgba.length; i += 4, q += 3) {
      rgba[i] = out.out[q]!
      rgba[i + 1] = out.out[q + 1]!
      rgba[i + 2] = out.out[q + 2]!
      rgba[i + 3] = 255
    }
    return { width: to[0], height: to[1], data: rgba }
  }

  /** How surely each place belongs to the subject, 0 to 1, always 1024 x 1024. */
  async mask(name: Cutter, p: Pixels): Promise<Float32Array> {
    // on the processor, the precise one needs all the memory a page can have
    if (this.found.device === 'cpu') await this.close()
    const s = await this.session(name)
    const { data } = resize(p, [MASK, MASK], 'lanczos', true)
    const n = MASK * MASK
    const x = new Float32Array(3 * n)
    for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) x[c * n + i] = (data[i * 4 + c]! / 255 - MEAN[c]!) / SPREAD[c]!
    const y = await one(s, new ort.Tensor('float32', x, [1, 3, MASK, MASK]))
    return y.map((v) => 1 / (1 + Math.exp(-v)))
  }

  async close() {
    for (const s of this.sessions.values()) await s.release().catch(() => {})
    this.sessions.clear()
  }
}

async function one(s: ort.InferenceSession, x: ort.Tensor): Promise<Float32Array> {
  const { y } = await s.run({ x })
  const out = (await y!.getData()) as Float32Array
  y!.dispose()
  let sum = 0
  for (let i = 0; i < out.length; i++) sum += out[i]!
  if (!Number.isFinite(sum)) throw new Error('the model returned broken numbers')
  return out
}
