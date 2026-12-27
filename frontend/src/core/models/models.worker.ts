import type { Pixels, Size } from '../pixels'
import { Library } from './library'
import { type Device, type Enlarger, type Found, Runner } from './runner'

export type Job =
  | { op: 'start'; device: Device; base: string }
  | { op: 'prepare'; heavy: boolean }
  | { op: 'enlarge'; with: Enlarger; picture: Pixels; to: Size }
  | { op: 'mask'; picture: Pixels }
export type Ask = { id: number; job: Job } | { stop: number }
export type Answer =
  | { id: number; progress: number }
  | { id: number; done: Pixels | Float32Array | Found | null }
  | { id: number; error: string }

let runner: Runner
const stopped = new Set<number>()
const say = (a: Answer, move: Transferable[] = []) => self.postMessage(a, { transfer: move })

async function run(id: number, job: Job) {
  const progress = (f: number) => say({ id, progress: f })
  switch (job.op) {
    case 'start':
      runner = await Runner.on(job.device, new Library(job.base))
      return say({ id, done: runner.found })
    case 'prepare':
      await runner.prepare([job.heavy ? 'heavy' : 'small', 'mask'], (got, all) => progress(got / all))
      return say({ id, done: null })
    case 'enlarge': {
      const done = await runner.enlarge(job.with, job.picture, job.to, progress, () => stopped.has(id))
      return say({ id, done }, [done.data.buffer])
    }
    case 'mask': {
      const done = await runner.mask(job.picture)
      return say({ id, done }, [done.buffer])
    }
  }
}

let last: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  if ('stop' in data) return void stopped.add(data.stop)
  const { id, job } = data
  // one after the other: two at once would need the memory twice
  last = last.then(() => run(id, job)).catch((e: unknown) => say({ id, error: String((e as Error)?.message ?? e).slice(0, 400) })).then(() => stopped.delete(id))
}
