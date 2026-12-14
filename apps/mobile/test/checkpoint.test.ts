import { afterEach, expect, it, vi } from 'vitest'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  statSync,
  existsSync,
  rmSync,
  renameSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { Download } from '../src/offline/transfer'

const storage = mkdtempSync(join(tmpdir(), 'pgmaps-stage-'))
class Entry {
  path: string
  constructor(parent: Entry | string, name: string) {
    this.path = join(typeof parent === 'string' ? parent : parent.path, name)
  }
  get exists() {
    return existsSync(this.path)
  }
  get name() {
    return basename(this.path)
  }
  get size() {
    return statSync(this.path).size
  }
  delete() {
    rmSync(this.path, { recursive: true })
  }
}
class Directory extends Entry {
  create() {
    mkdirSync(this.path, { recursive: true })
  }
  list() {
    return readdirSync(this.path, { withFileTypes: true }).map((v) =>
      v.isDirectory() ? new Directory(this, v.name) : new File(this, v.name),
    )
  }
}
class File extends Entry {
  textSync() {
    return readFileSync(this.path, 'utf8')
  }
  async text() {
    return this.textSync()
  }
  async bytes() {
    return new Uint8Array(readFileSync(this.path))
  }
  async write(body: string | Uint8Array) {
    writeFileSync(this.path, body)
  }
  async move(other: File) {
    renameSync(this.path, other.path)
  }
}
vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage } }))
afterEach(() => rmSync(storage, { recursive: true, force: true }))

it('resumes after restart, excludes unselected data and ignores unfinished tile writes', async () => {
  const id = 'da407e01-473b-47c8-aa7f-e370adeff74e'
  const request: Download = {
    selection: {
      mode: 'food',
      camera: { lng: -122.7, lat: 53.9, z: 12 },
      bounds: [-122.71, 53.89, -122.69, 53.91],
      places: [{ title: 'Unselected', detail: [], layer: 'Food' }],
    },
    includeData: false,
    zoom: 14,
    name: 'Test',
  }
  const { checkpoint } = await import('../src/offline/checkpoint')
  const first = await checkpoint(id, request)
  await first.save('a', 123, Uint8Array.of(26, 0))
  await first.save('a', 124, new Uint8Array())
  writeFileSync(join(storage, 'map-resume', id, 'writing.part'), Uint8Array.of(26))
  vi.resetModules()
  const {
    checkpoint: reopen,
    pendingDownloads,
    restoreDownload,
    discardCheckpoint,
  } = await import('../src/offline/checkpoint')
  expect(pendingDownloads()).toMatchObject([{ id, name: 'Test', done: 2 }])
  const restored = await restoreDownload(id)
  expect(restored.selection.places).toEqual([])
  const next = await reopen(id, restored)
  expect(await next.read('a', 123)).toEqual(Uint8Array.of(26, 0))
  expect(await next.read('a', 124)).toEqual(new Uint8Array())
  expect(await next.read('a', 125)).toBeUndefined()
  const changed = await reopen(id, restored)
  expect(await changed.read('b', 123)).toBeUndefined()
  expect(pendingDownloads()[0].done).toBe(0)
  await expect(restoreDownload('../')).rejects.toThrow(/identifier/)
  discardCheckpoint(id)
  expect(pendingDownloads()).toEqual([])
})
