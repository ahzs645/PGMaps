/**
 * A file as an HTTP response for the app's own scheme: one byte range at most (WebAssembly,
 * PMTiles and GeoTIFFs read by range), HEAD, and 416 past the end. Node only, no Electron.
 */
import { createReadStream, type Stats } from 'node:fs'
import { Readable } from 'node:stream'

/** `{start, end}` for one `bytes=` range, `null` for no header, `false` for a range that cannot be served. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | false {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2]) || size === 0) return false
  let start: number, end: number
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : size - 1
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return false
    end = Math.min(end, size - 1)
  }
  return { start, end }
}

export function fileResponse(request: Request, file: string, info: Stats, headers: Headers): Response {
  const range = parseRange(request.headers.get('range'), info.size)
  headers.set('Accept-Ranges', 'bytes')
  if (range === false) {
    headers.set('Content-Range', `bytes */${info.size}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('Content-Length', String(range ? range.end - range.start + 1 : info.size))
  if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${info.size}`)
  const body =
    request.method === 'HEAD' || info.size === 0
      ? null
      : (Readable.toWeb(createReadStream(file, range ?? {})) as ReadableStream<Uint8Array>)
  return new Response(body, { status: range ? 206 : 200, headers })
}
