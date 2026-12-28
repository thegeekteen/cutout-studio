import type { Options } from '../../types'
import { Core } from './core'
import { small } from './device'
import { BrowserFiles, FULL } from './files'
import { LIMITS } from './jobs'
import { Chosen } from './models/use'
import { Workers } from './pool'
import { SIZES } from './studio'

// Everything that lives as long as the page is open: projects, the queue, the models.

export type Call = { id: number; method: string; args: unknown[]; steps?: boolean }
/** The page does not want the answer to this call any more. */
export type Cancel = { cancel: number }
export type Answer = { id: number; done: unknown } | { id: number; error: string } | { id: number; step: number }

const files = new BrowserFiles()
const read = async (): Promise<Options> => {
  const start: Options = { enlarger: 'small', background: small() ? 'light' : 'precise' }
  try {
    return { ...start, ...JSON.parse(await (await files.read('options.json'))!.text()) }
  } catch {
    return start
  }
}
if (small()) Object.assign(SIZES, { photoMost: 16_000_000, photoLarge: 12_000_000 }) // what a phone can show and keep in memory

/** The first message only says whether to leave the graphics card alone. */
const begun = new Promise<boolean>((yes) => self.addEventListener('message', ({ data }) => yes(data === 'processor'), { once: true }))

const starting = (async () => {
  const processor = await begun
  let options = await read()
  const models = new Chosen(options, (ready) => core.allow(ready), processor)
  const core: Core = new Core(files, new Workers(), models, small() ? { ...LIMITS, pixels: 50_000_000 } : LIMITS)
  core.health = models.health
  core.allow(false)
  await core.start()
  // not before there is something to do with them: they are large
  if (core.inUse()) void models.prepare()
  return {
    core,
    own: {
      options: async () => options,
      async choose(o: Options) {
        options = o
        await files.write('options.json', JSON.stringify(o))
        if (core.inUse()) models.choose(o)
        return o
      },
      async newProject(name: string) {
        const q = await core.newProject(name)
        models.choose(options)
        return q
      },
      async room() {
        const { usage = 0, quota = 0 } = await navigator.storage.estimate()
        return { used: usage, free: quota - usage, kept: await navigator.storage.persisted() }
      },
    } as Record<string, (...a: never[]) => Promise<unknown>>,
  }
})()

const running = new Set<number>()

self.onmessage = async ({ data }: MessageEvent<Call | Cancel | string>) => {
  if (typeof data === 'string') return
  if ('cancel' in data) return void running.delete(data.cancel)
  const { id, method, args, steps } = data
  const say = (a: Answer) => self.postMessage(a)
  running.add(id)
  try {
    const { core, own } = await starting
    // each step is also where a cancelled job stops
    if (steps) args.push((step: number) => {
      if (!running.has(id)) throw new Error('cancelled')
      say({ id, step })
    })
    const job = own[method] ?? (core as unknown as Record<string, (...a: never[]) => unknown>)[method]!.bind(core)
    say({ id, done: await job(...(args as never[])) })
    if (method === 'openBackup') void own.choose!((await own.options!()) as never)
  } catch (e) {
    if (!running.has(id)) return
    const full = (e as Error)?.name === 'QuotaExceededError'
    if (!full) console.warn(method, e)
    say({ id, error: full ? FULL : String((e as Error)?.message ?? e) })
  } finally {
    running.delete(id)
  }
}
