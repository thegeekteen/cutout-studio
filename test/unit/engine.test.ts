import { beforeEach, expect, test, vi } from 'vitest'
import type { Answer, Ask } from '../../app/utils/core/models/models.worker'

// A stand-in for the worker with the models: what it does with a step is decided by `behave`.

let made: string[] = [] // the devices the workers were started for
let behave: (device: string, op: string) => 'works' | 'fails' | 'dies'

class FakeWorker {
  onmessage: (e: { data: Answer }) => void = () => {}
  onerror: (e: { message: string }) => void = () => {}
  private device = ''
  terminate() {}
  postMessage(m: Ask) {
    if ('stop' in m) return
    const { id, job } = m
    queueMicrotask(() => {
      if (job.op === 'start') {
        this.device = job.device
        made.push(job.device)
        return this.onmessage({ data: { id, done: { device: job.device, half: true, card: 'test' } } })
      }
      const how = behave(this.device, job.op)
      if (how === 'dies') this.onerror({ message: 'device lost' })
      else if (how === 'fails') this.onmessage({ data: { id, error: 'broken numbers' } })
      else this.onmessage({ data: { id, done: `${this.device}${'with' in job ? ` ${job.with}` : ''}` as never } })
    })
  }
}
vi.stubGlobal('Worker', FakeWorker)
vi.stubGlobal('self', Object.assign(globalThis, { location: { origin: 'http://localhost' } }))
vi.spyOn(console, 'warn').mockImplementation(() => {})
const { Cancelled, Engine } = await import('../../app/utils/core/models/engine')

const picture = { width: 1, height: 1, data: new Uint8Array(4) }
beforeEach(() => void (made = []))

test('a card that fails once gets another try', async () => {
  let n = 0
  behave = () => (n++ ? 'works' : 'dies')
  expect(await new Engine().enlarge('heavy', picture, [4, 4])).toBe('gpu heavy')
  expect(made).toEqual(['gpu', 'gpu'])
})

test('after two failures the processor does that step, with the small model; then the card is tried again', async () => {
  let bad = true
  behave = (device) => (device === 'gpu' && bad ? 'fails' : 'works')
  const e = new Engine()
  expect(await e.enlarge('heavy', picture, [4, 4])).toBe('cpu small')
  bad = false
  expect(await e.enlarge('heavy', picture, [4, 4])).toBe('gpu heavy')
  expect(made).toEqual(['gpu', 'gpu', 'cpu', 'gpu'])
})

test('a card that keeps failing is left alone', async () => {
  behave = (device) => (device === 'gpu' ? 'dies' : 'works')
  const e = new Engine()
  for (let i = 0; i < 3; i++) expect(await e.mask('mask', picture)).toBe('cpu mask')
  expect(made).toEqual(['gpu', 'gpu', 'cpu', 'gpu', 'gpu', 'cpu']) // the third one is still the same worker
})

test('when the processor cannot do it either, it is an error', async () => {
  behave = () => 'fails'
  await expect(new Engine('cpu').mask('mask', picture)).rejects.toThrow('broken numbers')
  expect(made).toEqual(['cpu', 'cpu'])
})

test('cancelling is not a failure of the card', async () => {
  const stop = new AbortController()
  behave = () => (stop.abort(), 'fails')
  await expect(new Engine().enlarge('small', picture, [4, 4], undefined, stop.signal)).rejects.toThrow(Cancelled)
  expect(made).toEqual(['gpu'])
})
