import type { Health, Options } from '../../types'
import type { Pixels, Size } from '../pixels'
import type { Models } from '../studio'
import { Cancelled, Engine } from './engine'
import type { Name } from './runner'

/** A phone or a small tablet: little memory, and the page is closed when it takes too much. */
export function small(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile: boolean } }
  return n.userAgentData?.mobile || /Android|iPhone|iPad|iPod/.test(n.userAgent) || (n.deviceMemory ?? 8) <= 4
}

/** The models as chosen, and what the page should know about them. */
export class Chosen implements Models {
  private engine = new Engine(new URLSearchParams(self.location.search).has('processor') ? 'cpu' : 'gpu')
  private ready = false
  private message: string | null = null
  private asked = ''

  constructor(private options: Options, private changed: (ready: boolean) => void) {}

  health = (): Health => ({ device: this.engine.found?.device ?? 'gpu', card: this.engine.found?.card ?? '', ready: this.ready, message: this.message })

  private names = (): Name[] => [this.options.enlarger, this.options.background === 'light' ? 'lite' : 'mask']

  choose(o: Options) {
    this.options = { ...o }
    void this.prepare()
  }

  /** Fetches what is needed and not there yet. */
  async prepare(): Promise<void> {
    const key = this.names().join()
    if (this.asked === key) return
    this.asked = key
    this.ready = false
    this.changed(false)
    try {
      await this.engine.prepare(this.names(), (f) => {
        if (this.asked === key) this.message = f < 1 ? `Fetching the models, only once: ${Math.floor(f * 100)} %` : null
      })
      if (this.asked !== key) return // chosen differently meanwhile
      this.message = null
      this.ready = true
      this.changed(true)
    } catch (e) {
      if (this.asked !== key) return
      this.asked = ''
      this.message = (e as Error).message
      setTimeout(() => void this.prepare(), 15_000)
    }
  }

  enlarge(p: Pixels, to: Size, step: (f: number) => void, stop: AbortSignal) {
    return this.engine.enlarge(this.options.enlarger, p, to, step, stop)
  }

  async mask(p: Pixels, stop: AbortSignal) {
    if (this.options.background === 'light') return this.engine.mask('lite', p, stop)
    try {
      return await this.engine.mask('mask', p, stop)
    } catch (e) {
      if (e instanceof Cancelled) throw e
      // too large for this device, most likely
      const m = await this.engine.mask('lite', p, stop)
      this.message = 'The precise background model did not work on this device, so the light one was used.'
      return m
    }
  }
}
