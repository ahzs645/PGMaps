/**
 * Independent NWS station products. The public Unidata keys use the last
 * three characters of the station ID, including AHG (Alaska) and JUA (PR).
 * NOAA WSR-88D ICD 2620001, symbology packets 16 and AF1F (product 56).
 */
import unbzip2Stream from '@openpgp/unbzip2-stream'

export const codes = { N0C: 161, N0X: 159, N0K: 163, N0H: 165, N0S: 56, N0B: 153, N0G: 154 } as const
export type Product = keyof typeof codes
export type StationRequest = { site: string; product: Product; at: number; reference?: Product }
export interface StationScan {
  product: Product
  url: string
  time: string
  tilt: number
  /** Byte offset of the beam covering each tenth of a degree or -1 for a gap. */
  rows: Int32Array
  first: number
  count: number
  data: Uint8Array
  /** Physical values or the product's own category thresholds. */
  values: Float32Array
}
export interface StationPair {
  scan: StationScan
  reference?: StationScan
  warning?: string
}
export type StationReply = StationPair | { error: string }

const bucket = 'https://unidata-nexrad-level3.s3.amazonaws.com/'
const limit = 2 * 1024 * 1024
const stamp = (at: number) => new Date(at).toISOString().slice(0, 19).replace(/[-T:]/g, '_')

/** Seek over the UTC date boundary with one bounded ListObjectsV2 request. */
export function listing({ site, product, at }: StationRequest) {
  if (!/^[KPT][A-Z0-9]{3}$/.test(site) || !Object.prototype.hasOwnProperty.call(codes, product) || !Number.isFinite(at))
    throw new Error('Choose a WSR-88D station and a valid UTC time.')
  const prefix = site.slice(1) + '_' + product + '_'
  const after = prefix + stamp(at - 3 * 3600_000 - 1000)
  const end = prefix + stamp(at)
  const url = bucket + '?list-type=2&max-keys=256&prefix=' + prefix + '&start-after=' + after
  return {
    url,
    select(xml: string) {
      const matches = [...xml.matchAll(/<Key>([A-Z0-9]{3}_N0[A-Z]_\d{4}(?:_\d{2}){5})<\/Key>/g)]
      const keys = matches
        .map((m) => m[1])
        .filter((key) => key.startsWith(prefix) && key > after)
        .sort()
      if (xml.includes('<IsTruncated>true') && keys[keys.length - 1] < end)
        throw new Error('Incomplete station listing.')
      const key = keys.filter((key) => key <= end).pop()
      if (!key) throw new Error(`No ${product} for ${site} in the preceding three hours. Try a more recent time.`)
      return key
    },
  }
}

async function download(url: string, maximum: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
  if (!response.ok || !response.body) throw new Error(`Level III request failed (HTTP ${response.status}).`)
  const reader = response.body.getReader()
  const bytes = new Uint8Array(maximum)
  let offset = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return bytes.subarray(0, offset)
    if (offset + value.length > maximum) {
      await reader.cancel()
      throw new Error('Level III response is too large.')
    }
    bytes.set(value, offset)
    offset += value.length
  }
}

function requireScan(valid: boolean) {
  if (!valid) throw new Error('Incomplete or mismatched Level III product.')
}

function valueTable(h: DataView, product: Product) {
  const values = new Float32Array(256).fill(NaN)
  if (product === 'N0S') {
    // Product 56 transmits a signed threshold label for each knot class,
    // not exact gate velocities. The end codes are no data and range folded.
    for (let i = 1; i <= 14; i++) {
      const flag = h.getUint8(60 + 2 * i)
      requireScan(flag <= 2)
      values[i] = h.getUint8(61 + 2 * i) * (flag === 1 ? -1 : 1)
    }
  } else if (product === 'N0H') {
    for (let i = 10; i <= 140; i += 10) values[i] = i
  } else if (product === 'N0B' || product === 'N0G') {
    const minimum = h.getInt16(60)
    const increment = h.getUint16(62)
    for (let i = 0; i < Math.min(254, h.getUint16(64)); i++) values[2 + i] = (minimum + i * increment) / 10
  } else {
    const scale = h.getFloat32(60)
    const offset = h.getFloat32(64)
    requireScan(Number.isFinite(scale) && scale > 0 && Number.isFinite(offset))
    for (let i = Math.max(2, h.getUint16(72)); i <= Math.min(255, h.getUint16(70)); i++)
      values[i] = (i - offset) / scale
  }
  return values
}

/** Decode one complete product, verifying station, requested type and volume
 * time before accepting it. Preserve every source gate for the range control.
 */
export async function decodeStation(bytes: Uint8Array, key: string, product: Product): Promise<StationScan> {
  const heading = new TextDecoder().decode(bytes.subarray(0, 64)).match(/^[^\n]+\n([A-Z0-9]{6})\r*\n/)
  if (!heading || heading[1] !== product + key.slice(0, 3)) throw new Error('Unexpected Level III station or product.')
  const msg = bytes.subarray(heading[0].length)
  const h = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  requireScan(
    msg.length >= 120 && h.getUint16(0) === codes[product] && h.getUint32(8) === msg.length && h.getInt16(18) === -1,
  )
  const at = (h.getUint16(40) - 1) * 86400_000 + h.getUint32(42) * 1000
  requireScan(key.slice(3) === '_' + product + '_' + stamp(at))
  const start = 2 * h.getUint32(108)
  requireScan(start >= 120 && start < msg.length)
  const packed = product === 'N0S'
  let block: Uint8Array = msg.subarray(start)
  if (!packed && h.getUint16(100) === 1) {
    const input = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(block)
        c.close()
      },
    })
    block = new Uint8Array(await new Response(unbzip2Stream(input, limit)).arrayBuffer())
    requireScan(block.length === h.getUint32(102))
  }
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  const u16 = (offset: number) => view.getUint16(offset)
  requireScan(block.length >= 30 && u16(0) === 65535 && u16(2) === 1 && u16(16) === (packed ? 0xaf1f : 16))
  const first = u16(18),
    count = u16(20),
    beams = u16(28)
  requireScan(beams > 0 && beams <= 720 && count > 0 && count <= 1840)
  const rows = new Int32Array(3600).fill(-1)
  const data = new Uint8Array(count * beams)
  let cursor = 30
  for (let beam = 0; beam < beams; beam++) {
    requireScan(cursor + 6 <= block.length)
    const end = cursor + 6 + u16(cursor) * (packed ? 2 : 1)
    const az = u16(cursor + 2),
      width = u16(cursor + 4)
    requireScan(end <= block.length && az <= 3600 && width > 0 && width <= 20)
    const base = beam * count
    for (let i = az; i < az + width; i++) rows[i % 3600] = base
    cursor += 6
    if (packed) {
      let gate = base
      for (; cursor < end; cursor++) {
        const b = block[cursor]
        data.fill(b & 15, gate, gate + (b >> 4))
        gate += b >> 4
      }
      requireScan(gate === base + count)
    } else {
      requireScan(end - cursor === count)
      data.set(block.subarray(cursor, end), base)
    }
    cursor = end + (end % 2)
  }
  return {
    product,
    time: new Date(at).toISOString(),
    tilt: h.getInt16(58) / 10,
    url: bucket + key,
    rows,
    first,
    count,
    data,
    values: valueTable(h, product),
  }
}

export async function loadStation(request: StationRequest): Promise<StationPair> {
  const index = listing(request)
  const key = index.select(new TextDecoder().decode(await download(index.url, 192 * 1024)))
  const read = async (product: Product) => {
    const name = key.slice(0, 4) + product + key.slice(7)
    return decodeStation(await download(bucket + name, limit), name, product)
  }
  const scan = await read(request.product)
  if (!request.reference) return { scan }
  try {
    // A second product must belong to the identical volume, never merely
    // the latest available scan or the nearest preceding time.
    const reference = await read(request.reference)
    requireScan(Math.abs(reference.tilt - scan.tilt) < 0.2)
    return { scan, reference }
  } catch {
    return { scan, warning: `No matching ${request.reference} could be loaded for this volume.` }
  }
}
