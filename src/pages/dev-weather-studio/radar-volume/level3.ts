/**
 * Independent NWS station products. The public Unidata keys use the last
 * three characters of the station ID, including AHG (Alaska) and JUA (PR).
 * The digital products are read by the toolkit's Level III reader, the one the weather page uses.
 * Only product 56 (NOAA WSR-88D ICD 2620001, run-length packet AF1F) is decoded here: the toolkit
 * does not read it.
 */
import { HYDROMETEOR_CLASSES, isRangeFolded, level3KeyTime, level3Value, readLevel3 } from '@pgmaps/geo-toolkit/radar'
import { LEVEL3_BUCKET, level3FileUrl, readBucketKeys } from '@/lib/weather/nexrad'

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

const limit = 2 * 1024 * 1024
const stamp = (at: number) => new Date(at).toISOString().slice(0, 19).replace(/[-T:]/g, '_')

/** Seek over the UTC date boundary with one bounded ListObjectsV2 request. */
export function listing({ site, product, at }: StationRequest) {
  if (!/^[KPT][A-Z0-9]{3}$/.test(site) || !Object.prototype.hasOwnProperty.call(codes, product) || !Number.isFinite(at))
    throw new Error('Choose a WSR-88D station and a valid UTC time.')
  const prefix = site.slice(1) + '_' + product + '_'
  const after = prefix + stamp(at - 3 * 3600_000 - 1000)
  const end = prefix + stamp(at)
  const url = LEVEL3_BUCKET + '/?list-type=2&max-keys=256&prefix=' + prefix + '&start-after=' + after
  return {
    url,
    select(xml: string) {
      const keys = readBucketKeys(xml)
        .filter((key) => key.startsWith(prefix) && key > after && level3KeyTime(key))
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

/** The beam covering each tenth of a degree, as a byte offset into the gates. */
function beamRows(beams: readonly { azimuth: number; width: number }[], count: number) {
  const rows = new Int32Array(3600).fill(-1)
  beams.forEach(({ azimuth, width }, beam) => {
    requireScan(azimuth >= 0 && azimuth <= 3600 && width > 0 && width <= 20)
    for (let i = azimuth; i < azimuth + width; i++) rows[i % 3600] = beam * count
  })
  return rows
}

type Decoded = Pick<StationScan, 'time' | 'tilt' | 'rows' | 'first' | 'count' | 'data' | 'values'>

function digital(bytes: Uint8Array): Decoded {
  const { scale, sweep, scanTime, elevationDegrees } = readLevel3(bytes)
  const { azimuths, widths, gates: count } = sweep
  requireScan(azimuths.length <= 720 && count <= 1840)
  const beams = Array.from(azimuths, (azimuth, i) => ({
    azimuth: Math.round(azimuth * 10),
    width: Math.round(widths[i] * 10),
  }))
  if (scale.type === 'float')
    requireScan(Number.isFinite(scale.scale) && scale.scale > 0 && Number.isFinite(scale.offset))
  const values = new Float32Array(256).fill(NaN)
  const readings =
    scale.type === 'category' ? HYDROMETEOR_CLASSES.map(({ code }) => code) : Array.from(values, (_, code) => code)
  for (const code of readings) if (!isRangeFolded(scale, code)) values[code] = level3Value(scale, code) ?? NaN
  return {
    time: scanTime,
    tilt: elevationDegrees,
    rows: beamRows(beams, count),
    first: Math.round(sweep.firstGateKm / sweep.gateKm),
    count,
    data: sweep.codes,
    values,
  }
}

/** Product 56, storm-relative velocity: 16 classes in nibble runs, one kilometre a gate. */
function stormRelative(msg: Uint8Array): Decoded {
  const h = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  const start = 2 * h.getUint32(108)
  requireScan(start >= 120 && start < msg.length)
  const block = msg.subarray(start)
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  const u16 = (offset: number) => view.getUint16(offset)
  requireScan(block.length >= 30 && u16(0) === 65535 && u16(2) === 1 && u16(16) === 0xaf1f)
  const first = u16(18),
    count = u16(20),
    radials = u16(28)
  requireScan(radials > 0 && radials <= 720 && count > 0 && count <= 1840)
  const beams: { azimuth: number; width: number }[] = []
  const data = new Uint8Array(count * radials)
  let cursor = 30
  for (let beam = 0; beam < radials; beam++) {
    requireScan(cursor + 6 <= block.length)
    const end = cursor + 6 + u16(cursor) * 2
    requireScan(end <= block.length)
    beams.push({ azimuth: u16(cursor + 2), width: u16(cursor + 4) })
    const base = beam * count
    let gate = base
    for (cursor += 6; cursor < end; cursor++) {
      const run = block[cursor]
      data.fill(run & 15, gate, gate + (run >> 4))
      gate += run >> 4
    }
    requireScan(gate === base + count)
  }
  const values = new Float32Array(256).fill(NaN)
  // The product transmits a signed threshold label for each knot class,
  // not exact gate velocities. The end codes are no data and range folded.
  for (let i = 1; i <= 14; i++) {
    const flag = h.getUint8(60 + 2 * i)
    requireScan(flag <= 2)
    values[i] = h.getUint8(61 + 2 * i) * (flag === 1 ? -1 : 1)
  }
  const at = (h.getUint16(40) - 1) * 86400_000 + h.getUint32(42) * 1000
  return {
    time: new Date(at).toISOString(),
    tilt: h.getInt16(58) / 10,
    rows: beamRows(beams, count),
    first,
    count,
    data,
    values,
  }
}

/** Decode one complete product, verifying station, requested type and volume
 * time before accepting it. Preserve every source gate for the range control.
 */
export function decodeStation(bytes: Uint8Array, key: string, product: Product): StationScan {
  const heading = new TextDecoder().decode(bytes.subarray(0, 64)).match(/^[^\n]+\n([A-Z0-9]{6})\r*\n/)
  if (!heading || heading[1] !== product + key.slice(0, 3)) throw new Error('Unexpected Level III station or product.')
  const msg = bytes.subarray(heading[0].length)
  const h = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  requireScan(
    msg.length >= 120 && h.getUint16(0) === codes[product] && h.getUint32(8) === msg.length && h.getInt16(18) === -1,
  )
  // The declared size of a compressed product, before anything is unpacked.
  const packed = product === 'N0S'
  requireScan(packed || h.getUint16(100) !== 1 || h.getUint32(102) <= limit)
  const scan = packed ? stormRelative(msg) : digital(bytes)
  requireScan(key.slice(3, 8) === '_' + product + '_' && Date.parse(scan.time) === Date.parse(level3KeyTime(key) ?? ''))
  return { product, url: level3FileUrl(key), ...scan, time: new Date(scan.time).toISOString() }
}

export async function loadStation(request: StationRequest): Promise<StationPair> {
  const index = listing(request)
  const key = index.select(new TextDecoder().decode(await download(index.url, 192 * 1024)))
  const read = async (product: Product) => {
    const name = key.slice(0, 4) + product + key.slice(7)
    return decodeStation(await download(level3FileUrl(name), limit), name, product)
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
