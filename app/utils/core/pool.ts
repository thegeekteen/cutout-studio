import { Refused } from './files'
import type { Jobs, Made, Pool } from './jobs'

interface Todo {
  name: string
  args: unknown[]
  yes: (v: never) => void
  no: (e: Error) => void
}
export type Reply = { done: unknown } | { error: string; refused: boolean }

/** A few workers that do the jobs in the order they come. */
export class Workers implements Pool {
  private free: Worker[] = []
  private all = 0
  private queue: Todo[] = []
  // each one may hold several pictures of 36 MB at a time
  private most = Math.max(Math.min(Math.floor((navigator.hardwareConcurrency || 2) / 2), (navigator as { deviceMemory?: number }).deviceMemory ?? 8, 5), 1)

  run<K extends keyof Jobs>(name: K, ...args: unknown[]): Promise<Made<K>> {
    return new Promise((yes, no) => {
      this.queue.push({ name, args, yes, no })
      this.next()
    })
  }

  private next() {
    if (!this.queue.length) return
    let w = this.free.pop()
    if (!w) {
      if (this.all >= this.most) return
      this.all++
      w = new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' })
    }
    const mine = w
    const { name, args, yes, no } = this.queue.shift()!
    mine.onmessage = ({ data }: MessageEvent<Reply>) => {
      this.free.push(mine)
      if ('done' in data) yes(data.done as never)
      else no(data.refused ? new Refused(data.error) : new Error(data.error))
      this.next()
    }
    mine.onerror = (e) => {
      e.preventDefault()
      mine.terminate() // out of memory, most likely
      this.all--
      no(new Error(e.message || 'there was not enough memory for this picture'))
      this.next()
    }
    mine.postMessage({ name, args })
  }
}
