/** Where everything is kept. Paths look like `pictures/ID/base.png`.
 *
 * The browser's own storage here; tests use memory, and a desktop or phone app could use a real folder. */
export interface Files {
  read(path: string): Promise<Blob | null>
  /** All of it or nothing: a file is never left half written. */
  write(path: string, data: Blob | string): Promise<void>
  /** A file, or a folder with everything in it. */
  remove(path: string): Promise<void>
  /** Names in a folder. */
  list(folder: string): Promise<string[]>
}

/** Something that is not possible; the text is shown to the user. */
export class Refused extends Error {}
export const FULL = 'There is no room left in the storage of this browser. Remove something you no longer need, or free some disk space.'

export const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
export const copyFile = async (files: Files, from: string, to: string) => {
  const b = await files.read(from)
  if (b) await files.write(to, b)
}

export class BrowserFiles implements Files {
  private root = navigator.storage.getDirectory()
  private folders = new Map<string, Promise<FileSystemDirectoryHandle>>()

  private folder(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
    if (!path) return this.root
    const known = this.folders.get(path)
    if (known) return known
    const cut = path.lastIndexOf('/')
    const found = this.folder(path.slice(0, Math.max(cut, 0)), create).then((d) => d.getDirectoryHandle(path.slice(cut + 1), { create }))
    this.folders.set(path, found)
    found.catch(() => this.folders.delete(path))
    return found
  }
  private split(path: string) {
    const cut = path.lastIndexOf('/')
    return [path.slice(0, Math.max(cut, 0)), path.slice(cut + 1)] as const
  }

  async read(path: string) {
    const [folder, name] = this.split(path)
    try {
      return await (await (await this.folder(folder, false)).getFileHandle(name)).getFile()
    } catch {
      this.folders.delete(folder)
      return null
    }
  }

  async write(path: string, data: Blob | string) {
    const [folder, name] = this.split(path)
    try {
      const handle = await (await this.folder(folder, true)).getFileHandle(name, { create: true })
      if ('createWritable' in handle) {
        const w = await handle.createWritable()
        try {
          await w.write(data)
          await w.close() // only now the old content is replaced
        } catch (e) {
          await w.abort().catch(() => {})
          throw e
        }
      } else {
        // older Safari
        const raw = await bytes(new Blob([data]))
        const f = await (handle as FileSystemFileHandle).createSyncAccessHandle()
        try {
          f.truncate(0)
          f.write(raw, { at: 0 })
          f.flush()
        } finally {
          f.close()
        }
      }
    } catch (e) {
      this.folders.delete(folder)
      if ((e as Error).name === 'QuotaExceededError') throw new Refused(FULL, { cause: e })
      throw new Refused(`This browser did not let me keep a file (${(e as Error).message}). Private windows often do not allow it.`, { cause: e })
    }
  }

  async remove(path: string) {
    const [folder, name] = this.split(path)
    for (const known of this.folders.keys()) if (known === path || known.startsWith(`${path}/`)) this.folders.delete(known)
    await this.folder(folder, false).then((d) => d.removeEntry(name, { recursive: true })).catch(() => {})
  }

  async list(folder: string) {
    try {
      const names: string[] = []
      for await (const n of (await this.folder(folder, false)).keys()) names.push(n)
      return names
    } catch {
      this.folders.delete(folder)
      return []
    }
  }
}

export class MemoryFiles implements Files {
  all = new Map<string, Blob>()
  async read(path: string) {
    return this.all.get(path) ?? null
  }
  async write(path: string, data: Blob | string) {
    this.all.set(path, new Blob([data]))
  }
  async remove(path: string) {
    for (const p of [...this.all.keys()]) if (p === path || p.startsWith(`${path}/`)) this.all.delete(p)
  }
  async list(folder: string) {
    return [...new Set([...this.all.keys()].filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1).split('/')[0]!))]
  }
}
