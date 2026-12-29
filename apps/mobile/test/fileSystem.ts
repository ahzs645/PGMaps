import {
  mkdtempSync,
  openSync,
  writeSync,
  closeSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  statSync,
  existsSync,
  rmSync,
  renameSync,
  cpSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

export const storage = mkdtempSync(join(tmpdir(), 'pgmaps-stage-'))
class Entry {
  path: string
  constructor(parent: Entry | string, name: string) {
    this.path = join(typeof parent === 'string' ? parent : parent.path, name)
  }
  get uri() {
    return this.path
  }
  async move(other: Entry) {
    renameSync(this.path, other.path)
  }
  async copy(other: Entry) {
    cpSync(this.path, other.path)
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
export class Directory extends Entry {
  create() {
    mkdirSync(this.path, { recursive: true })
  }
  list() {
    return readdirSync(this.path, { withFileTypes: true }).map((v) =>
      v.isDirectory() ? new Directory(this, v.name) : new File(this, v.name),
    )
  }
}
export class File extends Entry {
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
  create() {
    writeFileSync(this.path, '')
  }
  open() {
    const path = this.path
    return {
      offset: 0,
      async readBytes(length: number) {
        return this.readBytesSync(length)
      },
      readBytesSync(length: number) {
        const start = this.offset
        this.offset += length
        return new Uint8Array(readFileSync(path).subarray(start, this.offset))
      },
      // Writes at the handle's offset, as expo-file-system does: sequential writes append.
      async writeBytes(chunk: Uint8Array) {
        const fd = openSync(path, 'r+')
        try {
          writeSync(fd, chunk, 0, chunk.length, this.offset)
        } finally {
          closeSync(fd)
        }
        this.offset += chunk.length
      },
      close() {},
    }
  }
}
