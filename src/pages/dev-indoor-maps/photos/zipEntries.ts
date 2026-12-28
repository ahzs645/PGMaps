/**
 * The files in a ZIP archive, each read from the archive only when it is wanted: a walk's photos are gigabytes, more
 * than a page can hold at once.
 */
export interface ZipFile {
  /** Its path in the archive. */
  path: string
  size: number
  open: () => Promise<Blob>
}

const END = 0x06054b50
const ENTRY = 0x02014b50
const LOCAL = 0x04034b50
/** The end record, with the longest comment it may carry. */
const TAIL = 22 + 0xffff

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer())

async function opened(archive: Blob, at: number, packed: number, method: number): Promise<Blob> {
  // The names before the contents can be of another length here than in the directory.
  const head = await viewOf(archive.slice(at, at + 30))
  if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw Error('A file in it is damaged.')
  const start = at + 30 + head.getUint16(26, true) + head.getUint16(28, true)
  const data = archive.slice(start, start + packed)
  if (method === 0) return data
  if (method !== 8) throw Error('It is packed in a way this page cannot open.')
  return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
}

export async function zipEntries(archive: Blob): Promise<ZipFile[]> {
  const tail = await viewOf(archive.slice(Math.max(0, archive.size - TAIL)))
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== END) end--
  if (end < 0) throw Error('It is not a whole ZIP archive.')
  const count = tail.getUint16(end + 10, true)
  const [length, start] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)]
  // Past 4 GB an archive has a second kind of directory.
  if (start === 0xffffffff || count === 0xffff) throw Error('It is too large. Unpack it and add the photos themselves.')
  const list = await viewOf(archive.slice(start, start + length))
  const files: ZipFile[] = []
  const text = new TextDecoder()
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== ENTRY) throw Error('Its list of files is damaged.')
    const [flags, method] = [list.getUint16(at + 8, true), list.getUint16(at + 10, true)]
    const [packed, size, local] = [20, 24, 42].map((field) => list.getUint32(at + field, true))
    const named = list.getUint16(at + 28, true)
    const path = text.decode(new Uint8Array(list.buffer, at + 46, named))
    if (flags & 1) throw Error('It has a password.')
    if (!path.endsWith('/')) files.push({ path, size, open: () => opened(archive, local, packed, method) })
    at += 46 + named + list.getUint16(at + 30, true) + list.getUint16(at + 32, true)
  }
  return files
}
