// Only workers have this, and TypeScript cannot describe a page and a worker in one project.
interface FileSystemSyncAccessHandle {
  read(to: AllowSharedBufferSource, options?: { at: number }): number
  write(from: AllowSharedBufferSource, options?: { at: number }): number
  truncate(size: number): void
  getSize(): number
  flush(): void
  close(): void
}
interface FileSystemFileHandle {
  createSyncAccessHandle(): Promise<FileSystemSyncAccessHandle>
}
