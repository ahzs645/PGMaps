/** What the scanner recorded for a core's returns, written by scripts/lidar/inventory_returns.py in the core's order. */
const columns = [
  ['intensity', Uint16Array],
  ['returns', Uint8Array],
  ['classification', Uint8Array],
  ['scanAngle', Int16Array],
  ['pointSource', Uint16Array],
  ['gpsTime', Float64Array],
] as const
const rowBytes = columns.reduce((sum, [, type]) => sum + type.BYTES_PER_ELEMENT, 0)
const maxRows = 2_000_000
const maxHeader = 4096
const invalid = 'Invalid recorded return fields'

export interface ReturnFields {
  intensity: Uint16Array<ArrayBuffer>
  returnNumber: Uint8Array<ArrayBuffer>
  numberOfReturns: Uint8Array<ArrayBuffer>
  classification: Uint8Array<ArrayBuffer>
  /** Degrees from straight down. */
  scanAngle: Float32Array<ArrayBuffer>
  pointSource: Uint16Array<ArrayBuffer>
  gpsTime: Float64Array<ArrayBuffer>
}

/** Rows hold differences, and the first byte of every row comes before the second. That is what gzip packs best. */
export function decodeReturnFields(
  buffer: ArrayBuffer,
  core: { source_sha256: string; run_id: string; chunk: string; points: { length: number } },
): ReturnFields {
  const view = new DataView(buffer)
  if (buffer.byteLength < 8 || view.getUint32(0) !== 0x50475231) throw Error(invalid)
  const start = 8 + view.getUint32(4, true)
  if (start > Math.min(buffer.byteLength, 8 + maxHeader)) throw Error(invalid)
  const { n, ...header } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, start - 8)))
  if (
    n !== core.points.length ||
    n > maxRows ||
    buffer.byteLength !== start + n * rowBytes ||
    (['source_sha256', 'run_id', 'chunk'] as const).some((key) => header[key] !== core[key])
  )
    throw Error(invalid)
  const from = new Uint8Array(buffer, start)
  const read: Record<string, ArrayBuffer> = {}
  let at = 0
  for (const [name, { BYTES_PER_ELEMENT: size }] of columns) {
    const bytes = new Uint8Array(n * size)
    // Add with the carry by hand: eight-byte integers are slow as BigInt.
    for (let i = 0; i < n; i++)
      for (let k = 0, carry = 0; k < size; k++) {
        const sum = from[at + k * n + i] + (i ? bytes[(i - 1) * size + k] : 0) + carry
        bytes[i * size + k] = sum
        carry = sum >> 8
      }
    read[name] = bytes.buffer
    at += n * size
  }
  const pulse = new Uint8Array(read.returns)
  return {
    intensity: new Uint16Array(read.intensity),
    returnNumber: pulse.map((v) => v & 15),
    numberOfReturns: pulse.map((v) => v >> 4),
    classification: new Uint8Array(read.classification),
    scanAngle: Float32Array.from(new Int16Array(read.scanAngle), (v) => v * 0.006),
    pointSource: new Uint16Array(read.pointSource),
    gpsTime: new Float64Array(read.gpsTime),
  }
}

export async function loadReturnFields(url: string, core: Parameters<typeof decodeReturnFields>[1]) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) })
  if (!response.ok || !response.body) throw Error('Recorded return fields unavailable (' + response.status + ')')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return decodeReturnFields(await new Response(stream).arrayBuffer(), core)
}
