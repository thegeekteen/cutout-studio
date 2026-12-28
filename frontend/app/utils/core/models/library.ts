/** Fetches the model files once and keeps them in the browser's storage, in parts that are checked one by one. */

interface Listed {
  size: number
  parts: { file: string; size: number; sha256: string }[]
}
type List = Record<string, Listed>
export type Report = (got: number, all: number) => void

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('')

export class Library {
  private list: Promise<List> | null = null
  private folder: Promise<FileSystemDirectoryHandle | null>

  constructor(private base: string) {
    // no storage (a private window, perhaps): then everything stays in memory
    this.folder = navigator.storage.getDirectory().then((d) => d.getDirectoryHandle('models', { create: true })).catch(() => null)
  }

  private async read(): Promise<List> {
    const folder = await this.folder
    let text: string
    try {
      const r = await fetch(`${this.base}models.json`, { cache: 'no-cache' })
      if (!r.ok) throw new Error(`status ${r.status}`)
      text = await r.text()
      JSON.parse(text)
    } catch (e) {
      const saved = await folder?.getFileHandle('models.json').then((h) => h.getFile()).catch(() => null)
      if (!saved) throw new Error('Could not fetch the models. Check the internet connection and try again.', { cause: e })
      return JSON.parse(await saved.text())
    }
    const list: List = JSON.parse(text)
    if (folder) {
      const wanted = new Set(Object.values(list).flatMap((f) => f.parts.map((p) => p.file)))
      for await (const name of folder.keys()) if (!wanted.has(name) && name !== 'models.json') await folder.removeEntry(name).catch(() => {})
      await this.save('models.json', new TextEncoder().encode(text))
    }
    return list
  }

  private async save(name: string, data: Uint8Array<ArrayBuffer>): Promise<File | null> {
    try {
      const handle = await (await this.folder)!.getFileHandle(name, { create: true })
      const f = await handle.createSyncAccessHandle()
      try {
        f.truncate(0)
        f.write(data, { at: 0 })
        f.flush()
      } finally {
        f.close()
      }
      return await handle.getFile()
    } catch {
      return null // no room: it works from memory, and is fetched again next time
    }
  }

  private async part(p: Listed['parts'][number], got: (bytes: number) => void): Promise<Blob> {
    const there = await (await this.folder)?.getFileHandle(p.file).then((h) => h.getFile()).catch(() => null)
    if (there?.size === p.size) {
      got(p.size)
      return there
    }
    for (let attempt = 1; ; attempt++) {
      let mine = 0
      try {
        const r = await fetch(this.base + p.file)
        if (!r.ok || !r.body) throw new Error(`status ${r.status}`)
        const data = new Uint8Array(p.size)
        for (const reader = r.body.getReader(); ; ) {
          const { done, value } = await reader.read()
          if (done) break
          if (mine + value.length > p.size) throw new Error('too long')
          data.set(value, mine)
          mine += value.length
          got(value.length)
        }
        if (mine !== p.size || hex(await crypto.subtle.digest('SHA-256', data)) !== p.sha256) throw new Error('damaged')
        return (await this.save(p.file, data)) ?? new Blob([data])
      } catch (e) {
        got(-mine)
        if (attempt === 3) throw new Error('A model did not arrive in one piece. Check the internet connection and try again.', { cause: e })
        await new Promise((r) => setTimeout(r, attempt * 1500))
      }
    }
  }

  /** What was fetched before comes from storage, so this also continues an interrupted download. */
  async get(names: string[], report: Report = () => {}): Promise<Map<string, Blob>> {
    this.list ??= this.read()
    const list = await this.list.catch((e) => {
      this.list = null
      throw e
    })
    const files = names.map((n) => {
      if (!list[n]) throw new Error(`The model file ${n} is not on the server.`)
      return [n, list[n]] as const
    })
    const all = files.reduce((sum, [, f]) => sum + f.size, 0)
    let got = 0
    const more = (bytes: number) => report((got += bytes), all)
    const out = new Map<string, Blob>()
    for (const [name, f] of files) {
      const parts: Blob[] = new Array(f.parts.length)
      let next = 0
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (next < f.parts.length) {
          const i = next++
          parts[i] = await this.part(f.parts[i]!, more)
        }
      }))
      out.set(name, new Blob(parts))
    }
    return out
  }
}
