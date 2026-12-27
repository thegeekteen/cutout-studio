import type { Pixels, Size } from '../pixels'
import type { Answer, Ask, Job } from './models.worker'
import type { Cutter, Device, Enlarger, Found, Name } from './runner'

const IDLE = { gpu: 20 * 60_000, cpu: 5 * 60_000 } // give the memory back after this long without work
const SILENCE = { gpu: 120_000, cpu: 600_000 } // no sign of life for this long means it hangs

export class Cancelled extends Error {}
type Step = (progress: number) => void

/** One worker with the models in it. */
class Connection {
  private worker = new Worker(new URL('./models.worker.ts', import.meta.url), { type: 'module' })
  private waiting = new Map<number, { yes: (v: never) => void; no: (e: Error) => void; step: Step; timer: number }>()
  private next = 1
  dead = false
  found!: Found

  constructor(private device: Device) {
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const w = this.waiting.get(data.id)
      if (!w) return
      clearTimeout(w.timer)
      if ('progress' in data) {
        w.step(data.progress)
        w.timer = this.alarm()
        return
      }
      this.waiting.delete(data.id)
      if ('error' in data) w.no(new Error(data.error))
      else w.yes(data.done as never)
    }
    this.worker.onerror = (e) => this.end(e.message || 'the models stopped, maybe out of memory')
  }

  async start() {
    this.found = await this.ask<Found>({ op: 'start', device: this.device, base: new URL('models/', new URL(import.meta.env.BASE_URL, self.location.origin)).href })
    this.device = this.found.device
    return this
  }

  private alarm = () => self.setTimeout(() => this.end('the models stopped responding'), SILENCE[this.device])

  ask<T>(job: Job, step: Step = () => {}, stop?: AbortSignal): Promise<T> {
    if (this.dead) return Promise.reject(new Error('the models are not running'))
    const id = this.next++
    return new Promise<T>((yes, no) => {
      this.waiting.set(id, { yes, no, step, timer: this.alarm() })
      stop?.addEventListener('abort', () => this.worker.postMessage({ stop: id } satisfies Ask), { once: true })
      this.worker.postMessage({ id, job } satisfies Ask)
    })
  }

  end(why = 'stopped') {
    this.dead = true
    this.worker.terminate()
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer)
      w.no(new Error(why))
    }
    this.waiting.clear()
  }
}

/** Keeps the models running, starts them again when they break, and turns to the processor when the card keeps failing. */
export class Engine {
  found: Found | null = null
  private now: Promise<Connection> | null = null
  private failures = new Map<string, number>() // in a row, for each of the two steps
  private queue: Promise<unknown> = Promise.resolve()
  private idle = 0

  constructor(private device: Device = 'gpu') {}

  private connect(device: Device = this.device): Promise<Connection> {
    this.now ??= new Connection(device).start().then((c) => {
      this.found = c.found
      return c
    })
    return this.now
  }

  private async drop() {
    const c = await this.now?.catch(() => null)
    this.now = null
    c?.end()
  }

  /** Downloads what is missing. */
  async prepare(names: Name[], step: Step) {
    try {
      const c = await this.connect()
      await c.ask({ op: 'prepare', names }, step)
    } catch (e) {
      await this.drop()
      throw e
    }
  }

  enlarge(name: Enlarger, picture: Pixels, to: Size, step?: Step, stop?: AbortSignal) {
    return this.step<Pixels>('enlarge', (device) => ({ op: 'enlarge', with: device === 'cpu' ? 'small' : name, picture, to }), step, stop)
  }

  mask(name: Cutter, picture: Pixels, stop?: AbortSignal) {
    return this.step<Float32Array>(name, () => ({ op: 'mask', with: name, picture }), undefined, stop)
  }

  private step<T>(kind: string, job: (d: Device) => Job, step?: Step, stop?: AbortSignal): Promise<T> {
    const mine = this.queue.then(() => this.attempt<T>(kind, job, step, stop))
    this.queue = mine.catch(() => {})
    return mine
  }

  private async attempt<T>(kind: string, job: (d: Device) => Job, step?: Step, stop?: AbortSignal): Promise<T> {
    clearTimeout(this.idle)
    const once = async (device: Device) => {
      if (stop?.aborted) throw new Cancelled()
      const c = await this.connect(device)
      return c.ask<T>(job(c.found.device), step, stop)
    }
    try {
      for (const last of [false, true]) {
        try {
          const done = await once(this.device)
          if (this.found?.device === 'gpu') this.failures.set(kind, 0)
          return done
        } catch (e) {
          if (stop?.aborted) throw new Cancelled()
          console.warn(`${kind} failed on the ${this.found?.device ?? this.device}`, e)
          const processor = this.found?.device === 'cpu'
          await this.drop()
          if (last && processor) throw e
        }
      }
      // the card failed twice on this step: the processor does it; the next time that happens it keeps the job
      const done = await once('cpu')
      const failures = (this.failures.get(kind) ?? 0) + 1
      this.failures.set(kind, failures)
      if (failures < 2) await this.drop()
      else this.device = 'cpu'
      return done
    } finally {
      this.idle = self.setTimeout(() => void this.drop(), IDLE[this.found?.device ?? 'cpu'])
    }
  }
}
