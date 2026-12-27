import { BrowserFiles, FULL, Refused } from './files'
import { jobs } from './jobs'
import type { Reply } from './pool'

const files = new BrowserFiles()

self.onmessage = async ({ data: { name, args } }: MessageEvent<{ name: keyof typeof jobs; args: unknown[] }>) => {
  try {
    const done = await (jobs[name] as (...a: unknown[]) => Promise<unknown>)(files, ...args)
    // large arrays are handed over instead of copied
    const large = (done as { data?: unknown } | undefined)?.data
    self.postMessage({ done } satisfies Reply, { transfer: large instanceof Uint8Array || large instanceof Uint8ClampedArray ? [large.buffer] : [] })
  } catch (e) {
    const full = (e as Error)?.name === 'QuotaExceededError'
    self.postMessage({ error: full ? FULL : String((e as Error)?.message ?? e).slice(0, 300), refused: full || e instanceof Refused } satisfies Reply)
  }
}
