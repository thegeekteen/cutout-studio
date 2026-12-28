import { Engine } from '../app/utils/core/models/engine'
import type { Pixels } from '../app/utils/core/pixels'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const q = new URLSearchParams(location.search)
const say = (s: string) => ($('now').textContent = s)
const results: { picture: string; step: string; on: string; seconds: number }[] = []

async function read(b: Blob): Promise<Pixels> {
  const i = await createImageBitmap(b)
  const c = new OffscreenCanvas(i.width, i.height).getContext('2d')!
  c.drawImage(i, 0, 0)
  return c.getImageData(0, 0, i.width, i.height)
}

function show(p: Pixels, name: string) {
  const f = document.createElement('figure')
  const c = document.createElement('canvas')
  const text = document.createElement('figcaption')
  ;[c.width, c.height, text.textContent] = [p.width, p.height, name]
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0)
  f.append(c, text)
  $('pictures').append(f)
}

function row(picture: string, step: string, on: string, seconds: number) {
  results.push({ picture, step, on, seconds: +seconds.toFixed(2) })
  const tr = $<HTMLTableSectionElement>('rows').insertRow()
  for (const v of [picture, step, on, seconds.toFixed(2)]) tr.insertCell().textContent = v
}

async function timed<T>(what: () => Promise<T>): Promise<[T, number]> {
  const t = performance.now()
  return [await what(), (performance.now() - t) / 1000]
}

async function test(files: File[]) {
  for (const device of ['gpu', 'cpu'] as const) {
    if (!$<HTMLInputElement>(device).checked) continue
    const e = new Engine(device)
    const heavy = $<HTMLInputElement>('heavy').checked && device === 'gpu'
    const [, wait] = await timed(async () => {
      await e.prepare(heavy ? ['small', 'mask', 'lite', 'heavy'] : ['small', 'mask', 'lite'], (f) => say(`Fetching the models: ${Math.round(f * 100)} %`))
    })
    if (device === 'gpu' && e.found?.device !== 'gpu') {
      row('', 'no usable graphics card', 'gpu', 0)
      continue
    }
    const on = device === 'cpu' ? 'processor' : `${e.found!.card}${e.found!.half ? '' : ', no half precision'}`
    row('', 'fetch the models', on, wait)
    for (const f of files) {
      const p = await read(f)
      const k = Math.min(3000 / Math.max(p.width, p.height), Math.sqrt(50e6 / (p.width * p.height)), 4)
      const to: [number, number] = [Math.round(p.width * Math.max(k, 1)), Math.round(p.height * Math.max(k, 1))]
      const name = `${f.name}, ${p.width} × ${p.height}`
      let big = p
      // the heavy one takes minutes on a large photo
      for (const with_ of heavy && p.width * p.height < 2e6 ? (['heavy', 'small'] as const) : (['small'] as const)) {
        for (const round of files.indexOf(f) ? [''] : [', first time', '']) {
          say(`${name}: enlarging (${with_})`)
          const [made, s] = await timed(() => e.enlarge(with_, p, to, (v) => say(`${name}: enlarging (${with_}), ${Math.round(v * 100)} %`)))
          row(name, `enlarge, ${with_}${round}`, on, s)
          big = made
        }
        show(big, `${with_}, ${on}`)
      }
      for (const with_ of ['mask', 'lite'] as const) for (const round of files.indexOf(f) ? [''] : [', first time', '']) {
        const what = with_ === 'mask' ? 'background, precise' : 'background, light'
        say(`${name}: ${what}`)
        const [m, s] = await timed(() => e.mask(with_, big))
        row(name, `${what}${round}`, on, s)
        if (!round) show({ width: 1024, height: 1024, data: Uint8Array.from({ length: 4 << 20 }, (_, i) => (i % 4 === 3 ? 255 : m[i >> 2]! * 255)) }, `${what}, ${on}`)
      }
    }
  }
}

$('go').onclick = async () => {
  $<HTMLButtonElement>('go').disabled = true
  $('rows').replaceChildren()
  $('pictures').replaceChildren()
  results.length = 0
  let error: string | null = null
  try {
    let files = [...($<HTMLInputElement>('files').files ?? [])]
    // for a test server that offers pictures and collects the results
    if (!files.length && q.has('pictures')) files = await Promise.all(q.get('pictures')!.split(',').map(async (u) => new File([await (await fetch(u)).blob()], u.split('/').pop()!)))
    if (!files.length) return void say('Choose one or more pictures first.')
    await test(files)
    say('Done.')
  } catch (e) {
    error = String((e as Error)?.message ?? e)
    say(`Stopped: ${error}`)
  } finally {
    $<HTMLButtonElement>('go').disabled = false
    if (q.has('results')) await fetch(q.get('results')!, { method: 'POST', body: JSON.stringify({ agent: navigator.userAgent, cores: navigator.hardwareConcurrency, isolated: crossOriginIsolated, error, results }) })
  }
}
Object.assign(window, { Engine, read })
