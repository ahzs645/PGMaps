import type { CorePoints } from './pointIndex'

const maxRows = 2_000_000
const maxHeader = 4096
const scales = [1e8, 1e8, 100, 100, 1, 1, 1, 1, 1, 1, 1]
const stride = scales.length * 4
const invalid = 'Invalid original core point data'

function identity(core: CorePoints) {
  if (!core || ![core.source_sha256, core.run_id, core.chunk].every((v) => typeof v === 'string' && v.length > 0))
    throw Error(invalid)
  return core
}

// PGI1 is the viewer-only representation written by scripts/lidar/inventory_points.py.
// The first row is in the header because longitude in 1e-8 degrees exceeds int32.
export function decodePointColumns(buffer: ArrayBuffer): CorePoints {
  const view = new DataView(buffer)
  if (buffer.byteLength < 8 || view.getUint32(0) !== 0x50474931) throw Error('Unsupported core point encoding')
  const size = view.getUint32(4, true)
  if (size > maxHeader || size + 8 > buffer.byteLength) throw Error(invalid)
  const { n, first, source_sha256, run_id, chunk } = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 8, size)),
  )
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    n > maxRows ||
    buffer.byteLength !== 8 + size + (n - 1) * stride ||
    !Array.isArray(first) ||
    first.length !== scales.length ||
    !first.every(Number.isSafeInteger)
  )
    throw Error(invalid)
  const core = identity({ source_sha256, run_id, chunk, points: new Array<number[]>(n) })
  const diffs = new DataView(buffer, 8 + size)
  for (let i = 0; i < n; i++) {
    const row = new Array<number>(scales.length)
    for (let j = 0; j < scales.length; j++) {
      if (i) first[j] += diffs.getInt32((j * (n - 1) + i - 1) * 4, true)
      if (!Number.isSafeInteger(first[j])) throw Error(invalid)
      row[j] = first[j] / scales[j]
    }
    if (Math.abs(row[0]) > 180 || Math.abs(row[1]) > 90 || row[4] < 0 || row[4] >= 2 ** 32) throw Error(invalid)
    core.points[i] = row
  }
  return core
}

async function inflate(stream: ReadableStream<Uint8Array<ArrayBuffer>>, limit: number) {
  let bytes = 0
  const bounded = stream.pipeThrough(new DecompressionStream('gzip')).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength
        if (bytes > limit) throw Error(invalid)
        controller.enqueue(chunk)
      },
    }),
  )
  return new Response(bounded).arrayBuffer()
}

export async function readCore(response: Response, legacy: boolean): Promise<CorePoints> {
  if (!response.ok || !response.body) throw Error('Original core points unavailable (' + response.status + ')')
  if (!legacy) return decodePointColumns(await inflate(response.body, 8 + maxHeader + stride * maxRows))
  const packed = await response.json()
  if (packed.encoding !== 'gzip-base64') throw Error('Unsupported core point encoding')
  const binary = atob(packed.data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const raw = await inflate(new Blob([bytes]).stream(), maxRows * 160)
  const core = identity(JSON.parse(new TextDecoder().decode(raw)))
  if (
    !Array.isArray(core.points) ||
    core.points.length > maxRows ||
    !core.points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === scales.length &&
        p.every(Number.isFinite) &&
        p.slice(4).every(Number.isSafeInteger) &&
        p[4] >= 0 &&
        p[4] < 2 ** 32,
    )
  )
    throw Error(invalid)
  return core
}
