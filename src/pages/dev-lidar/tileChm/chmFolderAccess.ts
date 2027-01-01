/**
 * The folder a tile run reads and writes. In Chrome and Edge the person picks a folder once
 * (`showDirectoryPicker`), the run writes its models into `chm-1m/` inside it and a later visit picks
 * up where it stopped. Elsewhere a folder is chosen through a file input, which only reads: the
 * models are kept for this visit and downloaded from the page.
 */
import { CHM_OUTPUT_FOLDER, isPointCloudName } from '@/lib/lidar/tileChmFolder'

export interface ChmFolder {
  label: string
  files: File[]
  /** True when the models go back into the folder; false when they stay in this visit's memory. */
  writable: boolean
  read(name: string): Promise<Blob | null>
  write(name: string, data: Blob | Uint8Array | string): Promise<void>
  /** Files the run has written, by name, for the visit's downloads. */
  written(): string[]
}

/** The parts of the File System Access API used here; TypeScript's DOM library does not list them all. */
interface DirectoryHandle {
  name: string
  entries(): AsyncIterable<[string, { kind: 'file' | 'directory'; getFile?: () => Promise<File> }]>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle>
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    getFile(): Promise<File>
    createWritable(): Promise<{ write(data: Blob | BufferSource | string): Promise<void>; close(): Promise<void> }>
  }>
}
type Picker = (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<DirectoryHandle>

export const canWriteFolders = () =>
  typeof window !== 'undefined' &&
  typeof (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker === 'function'

const byName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true })
const asBlob = (data: Blob | Uint8Array | string) =>
  data instanceof Blob ? data : new Blob([data as BlobPart], { type: typeof data === 'string' ? 'text/plain' : '' })

/** Asks for a folder with write access; resolves null when the person cancels. */
export async function pickWritableFolder(): Promise<ChmFolder | null> {
  const picker = (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker
  let dir: DirectoryHandle
  try {
    dir = await picker({ mode: 'readwrite', id: 'pgmaps-lidar-chm' })
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') return null
    throw error
  }
  const files: File[] = []
  for await (const [name, handle] of dir.entries())
    if (handle.kind === 'file' && isPointCloudName(name) && handle.getFile) files.push(await handle.getFile())
  const out = await dir.getDirectoryHandle(CHM_OUTPUT_FOLDER, { create: true })
  const written = new Set<string>()
  return {
    label: dir.name,
    files: files.sort(byName),
    writable: true,
    async read(name) {
      try {
        return await (await out.getFileHandle(name)).getFile()
      } catch {
        return null
      }
    },
    async write(name, data) {
      const handle = await out.getFileHandle(name, { create: true })
      const stream = await handle.createWritable()
      await stream.write(asBlob(data))
      await stream.close()
      written.add(name)
    },
    written: () => [...written],
  }
}

/** A folder read through `<input webkitdirectory>` (or a set of files): nothing is written back. */
export function memoryFolder(picked: FileList | File[]): ChmFolder {
  const all = [...picked]
  const files = all
    .filter((f) => isPointCloudName(f.name) && !(f.webkitRelativePath ?? '').split('/').slice(1, -1).length)
    .sort(byName)
  const top = (all[0]?.webkitRelativePath ?? '').split('/')[0]
  const store = new Map<string, Blob>()
  return {
    label: top || `${files.length} files`,
    files,
    writable: false,
    read: async (name) => store.get(name) ?? null,
    write: async (name, data) => {
      store.set(name, asBlob(data))
    },
    written: () => [...store.keys()],
  }
}
