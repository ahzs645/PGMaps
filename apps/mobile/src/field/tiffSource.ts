// geotiff.js requests strips and TIFF directories by byte range. Coalesce neighbouring
// reads and serialize file-handle seeks, including concurrent strips in one readRasters.
export const TIFF_CHUNK = 384 * 1024
export function tiffSource(size: number, read: (offset: number) => Promise<Uint8Array>, signal: AbortSignal) {
  const pages = new Map<number, Promise<Uint8Array>>()
  let queue = Promise.resolve()
  function page(start: number) {
    const existing = pages.get(start)
    if (existing) return existing
    const request = queue.then(async () => {
      signal.throwIfAborted()
      const bytes = await read(start)
      if (bytes.length !== Math.min(size - start, TIFF_CHUNK)) throw Error('Incomplete GeoTIFF.')
      return bytes
    })
    queue = request.then(
      () => {},
      () => {},
    )
    if (pages.size >= 6) pages.delete(pages.keys().next().value!)
    pages.set(start, request)
    return request
  }
  async function range({ offset, length }: { offset: number; length: number }) {
    signal.throwIfAborted()
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset >= size ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > 16 * 1024 * 1024
    )
      throw Error('Invalid or oversized GeoTIFF block.')
    const bytes = new Uint8Array(Math.min(length, size - offset))
    for (let i = 0; i < bytes.length; ) {
      const within = (offset + i) % TIFF_CHUNK
      const part = await page(offset + i - within)
      const n = Math.min(part.length - within, bytes.length - i)
      bytes.set(part.subarray(within, within + n), i)
      i += n
    }
    return bytes.buffer
  }
  return {
    fileSize: size,
    fetch: (ranges: { offset: number; length: number }[]) => Promise.all(ranges.map(range)),
    close() {
      pages.clear()
    },
  }
}
